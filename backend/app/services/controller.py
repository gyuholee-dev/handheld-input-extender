# SPDX-License-Identifier: GPL-3.0-only
"""The daemon's one object: it holds the stored data and the switching state and puts the right profile into effect."""
from __future__ import annotations

import json
import logging
import threading
from typing import Any, Protocol

from app.logsetup import record
from app.schemas import PASSTHROUGH_ID, Profile, ProfileBody, Settings, passthrough, capturing, controlling
from app.services.freezer import Freezer
from app.services.inputplumber import BackendError
from app.services.store import Store, StoreError, write_json
from app.services.switching import Locked, Switching

log = logging.getLogger(__name__)


class Effect(Protocol):
    """Something that follows the profile in use: button remapping, touch and wheel, the overlay."""

    def apply(self, profile: Profile, settings: Settings) -> None: ...
    def healthy(self) -> bool: ...


class Controller:
    def __init__(self, store: Store, effects: list[Effect], game_mode: callable):
        self.store = store
        self.effects = effects
        self.is_game_mode = game_mode
        self.lock = threading.RLock()
        self.state_file = store.paths.runtime / "session.json"
        self.switching = self._restore()
        self.game_name = ""
        self.own_app = False                # this app itself is what the game mode screen shows (it is no game)
        self.game_mode = False
        self.app_windows = 0                # windows of the device's own app that are up (they are not the web screens)
        self.applied: str | None = None     # what is in effect now, as text, to apply only on a change
        self.error: str | None = None
        self.revision = 0                   # counts changes of the stored profiles, whose content the state does not carry
        self.reported = False               # whether the plugin has told about games at all
        self.held: str | None = None        # the layer whose button is held now
        self.held_lock = threading.Lock()   # its own: pressing a layer button must not wait for effects being applied
        self.listener = lambda state: None  # told after every change, with the new state
        self.capture = None                 # the screen that waits for a button: told each press; None ends it
        self.keyboard = False               # a real keyboard was used last, not the controller (services/keyboard.py)
        self.control = None                 # the device's own app, while it wants to be worked with the controller
        self.control_on_screen = False      # it says itself that its window is the screen (Steam did not start it, so no plugin can)
        self.opening = False                # the plugin is opening the app: it has the buttons before it is there to take them
        self.steam_ui_open = False          # Steam's menu, a dialog, its keyboard or its own screens are what is shown
        self.plugin_streams = 0             # the plugin's backend is there while it reads the state (/events?screen=plugin)
        self.plugin_ui = False              # its part in Steam's screens is loaded (it says so itself)
        self.freezer = Freezer()
        self.freezer.thaw_all()             # left so by a daemon that did not end by itself

    def _restore(self) -> Switching:
        """The base profile survives a restart of the daemon, not a reboot (the runtime folder is emptied then)."""
        try:
            base = json.loads(self.state_file.read_text(encoding="utf-8"))["base"]
        except (OSError, ValueError, KeyError):
            base = self.store.settings().default_profile
        return Switching(base=base if self.store.exists(base) else PASSTHROUGH_ID)

    # ---- putting into effect

    def plugin_missing(self) -> bool:
        """Game mode without the plugin, or with only half of it (an update of Steam or Decky): nothing is done then."""
        return self.game_mode and not (self.plugin_streams and self.plugin_ui)

    def effective(self) -> Profile:
        """The profile in effect: the one in use in game mode, nothing outside it and nothing while this app is on screen. While
        the app asks for the buttons they work it, except while something of Steam's is shown: outside game mode as
        long as it asks (it does while its window has the focus), in game mode while it is on screen. Without the plugin
        nothing at all in game mode, whoever asks."""
        if self.plugin_missing():
            return passthrough()
        if self.capture:
            return capturing()
        if self.opening:
            return controlling()      # the button that opens the app is still held: it must not reach the game while Steam's menu closes
        on_screen = self.own_app or bool(self.control and self.control_on_screen)
        # the app's own layer is over Steam's screens too, so they do not keep the controller from it: it goes away for Steam's menus
        over_all = bool(self.control and self.control_on_screen)
        if over_all or (self.control and not self.steam_ui_open and (not self.game_mode or on_screen)):
            return controlling()
        if not self.game_mode or on_screen:
            return passthrough()
        profile_id = self.switching.active(self.store.settings().game_profiles)
        try:
            return self.store.profile(profile_id).in_effect(self.held)
        except StoreError:
            return passthrough()

    def hold(self, layer_id: str, pressed: bool) -> bool:
        """The button of a layer was pressed or let go. True when the layer in use changed: the runner has to look again."""
        with self.held_lock:
            held = layer_id if pressed else (None if self.held == layer_id else self.held)
            changed, self.held = held != self.held, held
        if changed:
            log.info("layer %s", held or "base")
        return changed

    def start_capture(self, listener) -> bool:
        """Until end_capture the buttons reach only `listener`: it is told {"ready": bool} at once, then
        {"source": name, "pressed": bool}. False when another screen waits already."""
        with self.lock:
            if self.capture:
                return False
            self.capture = listener
            self.refresh()
            listener({"ready": self.error is None and not self.plugin_missing()})
        return True

    def end_capture(self, listener=None) -> None:
        """The buttons do what they did before. With a `listener`: only if it is still the one that waits."""
        with self.lock:
            waiting = self.capture
            if not waiting or (listener and listener != waiting):
                return
            self.capture = None
            waiting(None)
            self.refresh()

    def start_control(self, listener, on_screen: bool = False) -> None:
        """Until end_control the app is worked with the buttons: `listener` is told {"source": name, "pressed": bool}. A later
        call takes over (the app connects again)."""
        with self.lock:
            before, self.control = self.control, listener
            self.opening = False      # it is there: it takes the buttons itself
            self.control_on_screen = on_screen
            if before:
                before(None)
            self.refresh()

    def end_control(self, listener=None) -> None:
        with self.lock:
            wanting = self.control
            if not wanting or (listener and listener != wanting):
                return
            self.control = None
            wanting(None)
            self.refresh()

    def controlled(self, source: str, pressed: bool) -> None:
        listener = self.control      # not under the lock, as in captured
        if listener:
            listener({"source": source, "pressed": pressed})

    def report_app_opening(self, opening: bool) -> None:
        """The plugin starts the app (True), until it has connected (start_control) or the plugin says it did not come up (False)."""
        with self.lock:
            if opening != self.opening:
                self.opening = opening
                self.refresh()

    def report_steam_ui(self, open_: bool) -> None:
        with self.lock:
            if open_ != self.steam_ui_open:
                self.steam_ui_open = open_
                self.refresh()

    def plugin_connected(self) -> None:
        with self.lock:
            self.plugin_streams += 1
            self.refresh()

    def plugin_disconnected(self) -> None:
        with self.lock:
            self.plugin_streams -= 1
            if not self.plugin_streams:
                self.plugin_ui = False      # said again when it is back
                log.info("plugin gone")
            self.refresh()

    def report_plugin_ui(self, loaded: bool) -> None:
        with self.lock:
            if loaded != self.plugin_ui:
                self.plugin_ui = loaded
                log.info("plugin %s", "loaded in Steam" if loaded else "unloaded from Steam")
                self.refresh()

    def typing(self, keyboard: bool) -> None:
        with self.lock:
            if keyboard != self.keyboard:
                self.keyboard = keyboard
                self.publish()

    def captured(self, source: str, pressed: bool) -> None:
        listener = self.capture      # not under the lock: an effect being applied does not hold up a press
        if listener:
            listener({"source": source, "pressed": pressed})

    def refresh(self, force: bool = False) -> None:
        """Looks at the mode and the effects, and applies again when something changed."""
        with self.lock:
            was, self.game_mode = self.game_mode, bool(self.is_game_mode())
            if was != self.game_mode:
                log.info("game mode %s", "started" if self.game_mode else "ended")
                if not self.game_mode:
                    self.plugin_ui = False      # Steam's screens are gone with it: what comes next has to say it again
            self._freeze()
            profile, settings = self.effective(), self.store.settings()
            if self.plugin_missing():      # the built-in panel follows the settings, not the profile
                settings = settings.model_copy(update={"touch_panel": settings.touch_panel.model_copy(update={"enabled": False})})
            wanted = json.dumps([profile.model_dump(), settings.overlay.model_dump(), settings.haptics.model_dump(), settings.touch_panel.model_dump(),
                                 settings.app_control.model_dump()], sort_keys=True)
            if not force and wanted == self.applied and all(effect.healthy() for effect in self.effects):
                self.publish()      # the mode may have changed without changing what is in effect
                return
            errors = []
            for effect in self.effects:
                try:
                    effect.apply(profile, settings)
                except (BackendError, OSError) as error:
                    errors.append(str(error))
            message = "; ".join(errors) or None
            if message and message != self.error:
                log.error("applying %s failed: %s", profile.id, message)
            elif wanted != self.applied:
                log.info("profile in effect: %s (game mode: %s)", profile.id, self.game_mode)
            self.error = message
            self.applied = None if errors else wanted
            self.publish()

    def publish(self) -> None:
        with self.lock:
            self.listener(self.state())

    def _freeze(self) -> None:
        """The game is stopped while the app's layer is over it, if the user asked for that: from the moment the plugin says
        it opens the app, so that nothing lets the game go on between Steam's menu closing and the app being there."""
        layer = self.opening or (self.control and self.control_on_screen)
        over = layer and self.switching.game and not self.plugin_missing()
        if over and self.store.settings().freeze_game:
            self.freezer.freeze(self.switching.game)
        else:
            self.freezer.thaw()

    def stop(self) -> None:
        """Leaves the device as it was before: nothing mapped, nothing grabbed, no game stopped."""
        with self.lock:
            self.freezer.thaw()
            for effect in self.effects:
                try:
                    if hasattr(effect, "close"):      # letting go is enough: applying would take things up again
                        effect.close()
                    else:
                        effect.apply(passthrough(), self.store.settings())
                except (BackendError, OSError) as error:
                    log.error("restoring failed: %s", error)

    def _changed(self) -> None:
        self.held = None      # another profile has other layers
        write_json(self.state_file, {"base": self.switching.base})
        self.refresh()      # tells the clients too, also when nothing had to be applied again

    # ---- what the clients ask for

    def state(self) -> dict[str, Any]:
        with self.lock:
            settings = self.store.settings()
            game = self.switching.game
            return {
                "active_profile": self.switching.active(settings.game_profiles),
                "base_profile": self.switching.base,
                "game": {"app_id": game, "name": self.game_name} if game else None,
                "game_switch": bool(game) and game in settings.game_profiles,
                "locked": self.switching.locked(settings.game_profiles),
                "game_mode": self.game_mode,
                "plugin_missing": self.plugin_missing(),
                "game_frozen": self.freezer.app_id is not None,
                "app_on_screen": self.own_app,
                "app_layer_shown": bool(self.control and self.control_on_screen),
                "app_open": self.app_windows > 0,
                "keyboard": self.keyboard,
                "profiles": [{"id": profile.id, "name": profile.name} for profile in self.store.profiles()],
                "revision": self.revision,
                "settings": settings.model_dump(),
                "panel": next((effect.status() for effect in self.effects if hasattr(effect, "status")), "off"),
                "error": self.error,
            }

    def activate(self, profile_id: str, reassign: bool = False) -> None:
        with self.lock:
            self.store.profile(profile_id)
            settings = self.store.settings()
            assigned = dict(settings.game_profiles)
            try:
                self.switching.choose(profile_id, settings.game_profiles, reassign)
            except Locked as error:
                raise StoreError(str(error), 409) from error
            if settings.game_profiles != assigned:
                self.store.save_settings(settings)
                log.info("this game's own profile is now %s", profile_id)
            log.info("profile chosen: %s", profile_id)
            self._changed()

    def cycle(self, step: int) -> None:
        """The next or previous stored profile. The built-in one is skipped: nothing in it could lead back."""
        with self.lock:
            ids = [profile.id for profile in self.store.profiles() if not profile.builtin]
            if not ids:
                return
            active = self.switching.active(self.store.settings().game_profiles)
            index = (ids.index(active) + step) % len(ids) if active in ids else (0 if step > 0 else -1)
            try:
                self.activate(ids[index])
            except StoreError as error:
                log.info("profile not changed: %s", error)

    def app_opened(self) -> None:
        with self.lock:
            self.app_windows += 1
            record.info("app opened (%d)", self.app_windows)
            self.publish()

    def app_closed(self) -> None:
        with self.lock:
            self.app_windows -= 1
            record.info("app closed (%d)", self.app_windows)
            self.publish()

    def report_game(self, app_id: str | None, name: str, running: list[str], own: bool = False) -> None:
        with self.lock:
            if own:
                app_id, name = None, ""
            if not self.reported or app_id != self.switching.game or own != self.own_app:
                self.reported = True
                log.info("game on screen: %s %s", "this app" if own else app_id or "none", name)
            self.own_app = own
            self.switching.set_game(app_id, running, self.store.settings().game_profiles)
            self.game_name = name if app_id else ""
            self._changed()

    def set_game_switch(self, enabled: bool) -> None:
        with self.lock:
            settings = self.store.settings()
            try:
                self.switching.set_switch(enabled, settings.game_profiles)
            except Locked as error:
                raise StoreError(str(error), 409) from error
            self.store.save_settings(settings)
            log.info("this game %s its own profile", "uses" if enabled else "no longer uses")
            self._changed()

    def update_settings(self, patch: dict[str, Any]) -> Settings:
        with self.lock:
            data = self.store.settings().model_dump()
            for key, value in patch.items():
                if key in ("overlay", "haptics", "touch_panel", "app_control") and isinstance(value, dict):
                    data[key] = {**data[key], **value}
                else:
                    data[key] = value
            settings = Settings.model_validate(data)
            if not self.store.exists(settings.default_profile):
                raise StoreError("unknown profile", 404)
            self.store.save_settings(settings)
            log.info("settings changed: %s", json.dumps(patch, ensure_ascii=False))
            self.refresh()
            return settings

    def create_profile(self, body: ProfileBody) -> Profile:
        with self.lock:
            profile = self.store.create(body)
            log.info("profile created: %s (%s)", profile.name, profile.id)
            self.revision += 1
            self.publish()
            return profile

    def save_profile(self, profile_id: str, body: ProfileBody) -> Profile:
        with self.lock:
            profile = self.store.save(profile_id, body)
            log.info("profile saved: %s (%s)", profile.name, profile.id)
            self.revision += 1
            self.refresh()
            return profile

    def delete_profile(self, profile_id: str) -> None:
        with self.lock:
            self.store.delete(profile_id)
            log.info("profile deleted: %s", profile_id)
            self.revision += 1
            self.switching.forget(profile_id, self.store.settings().default_profile)
            self._changed()
