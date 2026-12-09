# SPDX-License-Identifier: GPL-3.0-only
from app.schemas import Settings, passthrough
from app.services.panel import GUARD, Panel, PanelEffect, external_active, guard_loaded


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

        panel = Panel(Process(), gamescope)
        panel.stop = lambda: setattr(fake, "alive", False)
        self.alive = True
        return panel


def screens(tmp_path, **states):
    for name, enabled in states.items():
        node = tmp_path / f"card1-{name.replace('_', '-')}"
        node.mkdir()
        (node / "enabled").write_text(enabled + "\n")
    return tmp_path


def effect(tmp_path, fake, game=(500, 1000), guard=True, clock=lambda: 1000.0, **states):
    binary = tmp_path / "hix-panel"
    binary.write_text("")
    drm = screens(tmp_path / "drm", **states) if (tmp_path / "drm").mkdir() is None else None
    return PanelEffect("eDP-1", binary, drm, lambda: game, fake.start, lambda pid: guard, clock)


def apply(e, on=True):
    e.apply(passthrough(), Settings(touch_panel={"enabled": on}))


def test_external_screen_is_recognized(tmp_path):
    screens(tmp_path, eDP_1="disabled", DP_2="enabled", Writeback_1="disabled")
    assert external_active("eDP-1", tmp_path)
    assert not external_active("DP-2", tmp_path)       # then the panel is the other one: DP-2 is "internal", eDP-1 is off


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
    drm = screens(tmp_path / "drm", eDP_1="disabled", DP_2="enabled")
    e = PanelEffect("eDP-1", binary, drm, lambda: game[0], fake.start, lambda pid: True, lambda: now[0])
    apply(e)
    game[0] = (600, 1000)
    assert not e.healthy()
    now[0] += 6
    apply(e)
    assert [pid for pid, _ in fake.started] == [500, 600]
    fake.alive = False                              # it ended by itself (a hotplug): healthy only for a while
    assert e.healthy()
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
    from app.services.panel_draw import game_picture
    folder = tmp_path / ".local/share/Steam/appcache/librarycache/123/abcdef"
    folder.mkdir(parents=True)
    (folder / "header.jpg").write_bytes(b"x")
    assert game_picture(tmp_path, "123").name == "header.jpg"
    (folder / "library_hero.jpg").write_bytes(b"x")
    assert game_picture(tmp_path, "123").name == "library_hero.jpg"        # the better one first
    assert game_picture(tmp_path, "999") is None and game_picture(tmp_path, None) is None and game_picture(tmp_path, "../x") is None


def test_the_screen_is_a_picture_with_the_regions_on_it(tmp_path):
    from PIL import Image
    from app.overlay.model import Box
    from app.services.panel_draw import EMPTY, render
    picture = tmp_path / "hero.jpg"
    Image.new("RGB", (310, 62), (200, 0, 0)).save(picture)
    data = render(192, 120, [Box("a", 0.0, 0.0, 0.5, 0.5, "A", 0)], {"color": "#00ff00", "opacity": 1.0, "labels": False}, picture)
    assert len(data) == 192 * 120 * 4
    pixel = lambda x, y: tuple(data[(y * 192 + x) * 4:(y * 192 + x) * 4 + 3][::-1])      # BGRX -> RGB
    assert pixel(150, 100)[0] > 50 and pixel(150, 100)[1] == 0          # the dimmed red of the picture
    assert pixel(40, 30)[1] > 200                                      # the green region
    empty = render(8, 8, [], {}, None)
    assert tuple(empty[:3][::-1]) == EMPTY


def test_the_painter_draws_again_only_when_something_changed(tmp_path):
    from app.services.overlay_feed import Feed
    from app.services.panel_draw import Painter
    feed, shown = Feed(), []
    painter = Painter(feed, lambda file: shown.append(file.read_bytes()[:4]) or True, (16, 10), tmp_path / "frame", tmp_path)
    region = {"id": "a", "kind": "button", "x": 0, "y": 0, "w": 0.5, "h": 0.5, "label": ""}
    feed.change(regions=[region], pressed=[], mode="always", hide_delay_ms=300)
    painter.model.update(feed.state, 0.0)
    assert painter.paint(0.0) and len(shown) == 1
    assert painter.paint(0.0) and len(shown) == 1                      # nothing changed: nothing is sent
    painter.model.update({**feed.state, "pressed": ["a"]}, 1.0)
    assert painter.paint(1.0) and len(shown) == 2
