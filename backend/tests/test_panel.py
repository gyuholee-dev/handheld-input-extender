# SPDX-License-Identifier: GPL-3.0-only
import io
import os
import threading
import time

from app.schemas import Settings, passthrough
from app.services.panel import Panel, PanelEffect, Renderer
from app.services.screens import GUARD, NOTICE, Screens, external_active, guard_loaded


def until(condition, seconds=2.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end and not condition():
        time.sleep(0.01)
    return condition()


class FakeRender:
    """Stands for the desktop app that draws the page: a process whose output is a pipe the test writes the frames to."""

    def __init__(self):
        self.calls = []
        self.writers = []

    def __call__(self, binary, url, frames, size):
        self.calls.append((url, size))
        read, write = os.pipe()
        writer = os.fdopen(write, "w")
        self.writers.append(writer)

        class Process:
            stdout = os.fdopen(read)
            stdin = io.StringIO()

            def wait(self, timeout=None):
                writer.close()          # the process ends: its output ends
                return 0

            def kill(self):
                pass

        return Process()


class Fake:
    """A fake hix-panel: records the starts, and lives until it is stopped."""

    def __init__(self):
        self.started = []
        self.alive = True

    def start(self, binary, gamescope, connector):
        self.started.append((gamescope, connector))
        fake = self

        class Process:
            pid = 100 + len(self.started)
            stdin = stdout = None

            def poll(self):
                return None if fake.alive else 0

            def wait(self, timeout=None):
                fake.alive = False

            def terminate(self):
                fake.alive = False

        self.alive = True
        return Panel(Process(), gamescope)


def screens(tmp_path, **states):
    for name, enabled in states.items():
        node = tmp_path / f"card1-{name.replace('_', '-')}"
        node.mkdir()
        stale = enabled == "stale"        # what a pulled cable leaves: the output is still "enabled" but no longer connected
        (node / "enabled").write_text(("enabled" if stale else enabled) + "\n")
        (node / "status").write_text(("disconnected" if stale else "connected") + "\n")
    return tmp_path


def effect(tmp_path, fake, game=(500, 1000), guard=True, clock=lambda: 1000.0, run=lambda work: work(), **states):
    binary = tmp_path / "hix-panel"
    binary.write_text("")
    desktop = tmp_path / "desktop"
    desktop.write_text("")
    (tmp_path / "drm").mkdir()
    seen = Screens("eDP-1", screens(tmp_path / "drm", **states), lambda: game, lambda pid: guard, runtime=tmp_path / "run")
    seen.look()
    return PanelEffect(seen, binary, fake.start, clock, desktop=desktop, frames=tmp_path / "frames", render=FakeRender(),
                       url=lambda: "http://127.0.0.1:9476/#panel", run=run)


def apply(e, on=True):
    e.apply(passthrough(), Settings(touch_panel={"enabled": on}))


def test_external_screen_is_recognized(tmp_path):
    screens(tmp_path, eDP_1="disabled", DP_2="enabled", Writeback_1="disabled")
    assert external_active("eDP-1", tmp_path)
    assert not external_active("DP-2", tmp_path)       # then the panel is the other one: DP-2 is "internal", eDP-1 is off


def test_a_pulled_cable_is_not_an_external_screen(tmp_path):
    screens(tmp_path, eDP_1="enabled", DP_1="stale")
    assert not external_active("eDP-1", tmp_path)


def test_off_by_default(tmp_path):
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="disabled", DP_2="enabled")
    assert Settings().touch_panel.enabled is False
    apply(e, on=False)
    assert fake.started == [] and e.healthy() and e.status() == "off"


def test_lights_the_panel_while_a_monitor_shows_the_game(tmp_path):
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="disabled", DP_2="enabled")
    apply(e)
    assert fake.started == [(500, "eDP-1")] and e.status() == "on" and e.healthy()


def test_gives_the_panel_back_when_the_cable_leaves_a_stale_output(tmp_path):
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="disabled", DP_2="enabled")
    apply(e)
    assert e.status() == "on"
    (e.screens.drm / "card1-DP-2" / "status").write_text("disconnected\n")        # "enabled" stays, as after a sleep or a pulled cable
    e.screens.look()
    apply(e)
    assert not fake.alive and e.status() != "on"


def test_not_without_a_monitor_or_game_mode_or_the_guard(tmp_path):
    fake = Fake()
    apply(effect(tmp_path, fake, eDP_1="enabled", DP_2="disabled"))
    assert fake.started == []
    other = tmp_path / "other"
    other.mkdir()
    apply(effect(other, fake, game=None, eDP_1="disabled", DP_2="enabled"))
    assert fake.started == []
    third = tmp_path / "third"
    third.mkdir()
    e = effect(third, fake, guard=False, eDP_1="disabled", DP_2="enabled")
    apply(e)
    assert fake.started == [] and e.healthy()


def test_switching_off_gives_the_panel_back(tmp_path):
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="disabled", DP_2="enabled")
    apply(e)
    assert e.healthy()
    apply(e, on=False)
    assert not fake.alive and e.panel is None and e.status() == "off"


def test_unplugging_the_monitor_makes_it_unhealthy_until_the_panel_is_gone(tmp_path):
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="disabled", DP_2="enabled")
    apply(e)
    (tmp_path / "drm" / "card1-DP-2" / "enabled").write_text("disabled\n")
    e.screens.look()
    assert not e.healthy()
    apply(e)
    assert e.panel is None and e.healthy()


def test_a_new_gamescope_gets_a_new_panel_and_a_failed_start_waits(tmp_path):
    fake = Fake()
    now = [1000.0]
    game = [(500, 1000)]
    binary = tmp_path / "hix-panel"
    binary.write_text("")
    (tmp_path / "drm").mkdir()
    seen = Screens("eDP-1", screens(tmp_path / "drm", eDP_1="disabled", DP_2="enabled"), lambda: game[0], lambda pid: True, runtime=tmp_path / "run")
    seen.look()
    e = PanelEffect(seen, binary, fake.start, lambda: now[0], desktop=binary, frames=tmp_path / "frames", render=FakeRender(),
                    url=lambda: "http://127.0.0.1:9476/#panel", run=lambda work: work())
    apply(e)
    game[0] = (600, 1000)
    seen.look()
    assert not e.healthy()
    now[0] += 6
    apply(e)
    assert [pid for pid, _ in fake.started] == [500, 600]
    fake.alive = False                              # it ended by itself (a hotplug): what is left of it is cleared at once ...
    assert not e.healthy()
    apply(e)
    assert e.panel is None and e.healthy()          # ... and it is not started again at once
    now[0] += 6
    assert not e.healthy()
    apply(e)
    assert len(fake.started) == 3


def test_guard_is_looked_for_in_the_maps_of_gamescope(tmp_path):
    (tmp_path / "7").mkdir()
    (tmp_path / "7" / "maps").write_text(f"7f00 r-xp 0 00:25 1 /opt/x/native/{GUARD}\n")
    assert guard_loaded(7, tmp_path) and not guard_loaded(8, tmp_path)


def test_a_real_process_is_started_and_stopped(tmp_path):
    from app.services.panel import start_panel
    script = tmp_path / "hix-panel"
    script.write_text("#!/bin/sh\necho 'ready 1x1'\ncat > /dev/null\n")
    script.chmod(0o755)
    panel = start_panel(script, 1, "eDP-1")
    assert panel and panel.alive()
    panel.stop()
    assert not panel.alive()
    broken = tmp_path / "broken"
    broken.write_text("#!/bin/sh\necho 'error no DRM master'\n")
    broken.chmod(0o755)
    assert start_panel(broken, 1, "eDP-1") is None


def test_game_picture_is_looked_up_in_the_library_cache(tmp_path):
    from app.services.picture import game_picture
    folder = tmp_path / ".local/share/Steam/appcache/librarycache/123/abcdef"
    folder.mkdir(parents=True)
    (folder / "header.jpg").write_bytes(b"x")
    assert game_picture(tmp_path, "123").name == "header.jpg"
    (folder / "library_hero.jpg").write_bytes(b"x")
    assert game_picture(tmp_path, "123").name == "library_hero.jpg"        # the better one first
    assert game_picture(tmp_path, "999") is None and game_picture(tmp_path, None) is None and game_picture(tmp_path, "../x") is None


def test_the_page_is_drawn_while_the_panel_is_lit_and_given_up_with_it(tmp_path):
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="disabled", DP_2="enabled")
    apply(e)
    assert e.render.calls == [("http://127.0.0.1:9476/#panel", (1920, 1200))] and e.panel.renderer is not None
    renderer = e.panel.renderer
    apply(e, on=False)
    assert e.panel is None and renderer.stopped and not fake.alive


def test_no_panel_without_the_desktop_app_or_the_web_page(tmp_path):
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="disabled", DP_2="enabled")
    e.url = lambda: None                                     # web access is switched off: there is no page
    apply(e)
    assert fake.started == []
    e.url = lambda: "http://127.0.0.1:9476/#panel"
    e.desktop.unlink()
    apply(e)
    assert fake.started == [] and e.candidate() is None


def test_what_changes_while_the_panel_is_busy_is_put_together(tmp_path):
    gate, shown = threading.Event(), []

    def show(file, area):
        shown.append((file.name, area))
        gate.wait(2)
        return True

    render = FakeRender()
    renderer = Renderer(render(None, "", tmp_path, (1, 1)), tmp_path, show, lambda: None)
    renderer.start()
    render.writers[0].write("F 0 0 100 100\n")
    render.writers[0].flush()
    assert until(lambda: shown == [("frame.raw", (0, 0, 100, 100))])
    render.writers[0].write("F 10 20 30 40\nF 50 5 10 10\n")      # two more while the panel is busy with the first
    render.writers[0].flush()
    time.sleep(0.1)
    gate.set()
    assert until(lambda: shown[1:] == [("frame.raw", (10, 5, 50, 55))])
    render.writers[0].close()
    renderer.stop()
    assert len(shown) == 2


def test_a_renderer_that_ends_lets_go_of_the_panel(tmp_path):
    ended = []
    render = FakeRender()
    renderer = Renderer(render(None, "", tmp_path, (1, 1)), tmp_path, lambda file, area: True, lambda: ended.append(True))
    renderer.start()
    render.writers[0].close()                                # the process is gone
    assert until(lambda: ended == [True])


def test_waits_until_gamescope_lets_go_of_the_panel(tmp_path):
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="enabled", DP_2="enabled")       # the start of game mode: both still lit by the desktop
    apply(e)
    assert fake.started == [] and e.healthy() and e.status() == "waiting"
    assert not e.screens.state.lit                                    # no overlay either: the game is not on this panel
    (e.screens.drm / "card1-eDP-1" / "enabled").write_text("disabled\n")
    assert e.healthy()                                                # nothing asks by itself ...
    e.screens.look()                                                  # ... gamescope's mode set is what makes it look
    assert not e.healthy()
    apply(e)
    assert fake.started == [(500, "eDP-1")] and e.status() == "on"


def test_starting_is_not_waited_for(tmp_path):
    fake, queued, changed = Fake(), [], []
    e = effect(tmp_path, fake, run=queued.append, eDP_1="disabled", DP_2="enabled")
    e.on_change = lambda: changed.append(True)
    apply(e)
    assert fake.started == [] and len(queued) == 1 and e.healthy()    # handed to the thread; nothing more until it is done
    apply(e)
    assert len(queued) == 1
    queued[0]()
    assert fake.started == [(500, "eDP-1")] and changed == [True] and e.healthy()


def test_asks_nothing_while_applying(tmp_path):
    asked = []
    fake = Fake()
    e = effect(tmp_path, fake, eDP_1="disabled", DP_2="enabled")
    e.screens.find_game = lambda: asked.append("proc")
    e.screens.guard = lambda pid: asked.append("maps")
    apply(e)
    e.candidate()
    e.healthy()
    assert asked == []


def test_screens_know_whether_mode_sets_are_told(tmp_path):
    seen = Screens("eDP-1", screens(tmp_path, eDP_1="disabled"), lambda: (500, 1000), lambda pid: True, runtime=tmp_path / "run")
    assert not seen.look().notices
    (tmp_path / "run" / "1000").mkdir(parents=True)
    (tmp_path / "run" / "1000" / NOTICE).write_text("")
    assert seen.look().notices


def test_fingers_are_told_to_the_page_without_waiting_and_moves_are_not_piled_up(tmp_path):
    import io

    class Process:
        def __init__(self):
            self.stdin = io.StringIO()

    renderer = Renderer(Process(), tmp_path, lambda file, area: True, lambda: None)
    renderer.touch([(0, 0.1, 0.1)])
    renderer.touch([(0, 0.2, 0.2)])      # the same finger, moved
    renderer.touch([(0, 0.2, 0.2), (1, 0.5, 0.5)])
    renderer.touch([])
    assert renderer.touches == [[(0, 0.2, 0.2)], [(0, 0.2, 0.2), (1, 0.5, 0.5)], []]


def test_the_page_is_not_drawn_while_the_backlight_gives_no_light(tmp_path):
    node = tmp_path / "backlight" / "amdgpu_bl1"
    node.mkdir(parents=True)
    level = node / "actual_brightness"
    level.write_text("0\n")
    e = effect(tmp_path, Fake(), eDP_1="disabled", DP_2="enabled")
    e.backlights = node.parent
    apply(e)
    assert e.panel.renderer.dark                     # lit while the screen was dark
    level.write_text("2639\n")
    e.backlight_changed()
    assert not e.panel.renderer.dark
    level.write_text("0\n")
    e.backlight_changed()
    assert e.panel.renderer.dark
    apply(e, on=False)
    e.backlight_changed()                            # no panel: nothing to tell
