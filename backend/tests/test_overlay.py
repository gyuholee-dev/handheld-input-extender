# SPDX-License-Identifier: GPL-3.0-only
from app.overlay.model import FADE_SECONDS, FADE_STEPS, Box, OverlayModel
from app.overlay.render import draw_box, premultiplied_bgra
from app.schemas import Output, Profile, Region, Settings, passthrough
from app.services.overlay_feed import Feed, OverlayEffect

REGION = {"id": "a", "x": 0, "y": 0, "w": 0.5, "h": 0.5, "label": "A"}


def state(mode="always", pressed=(), touching=False):
    return {"regions": [REGION], "mode": mode, "hide_delay_ms": 1000, "pressed": list(pressed), "touching": touching}


def test_pressed_region_glows_then_fades():
    model = OverlayModel()
    model.update(state(), 0)
    assert model.boxes(0)[0].glow == 0 and model.next_change(0) is None
    model.update(state(pressed=["a"], touching=True), 1)
    assert model.boxes(1)[0].glow == FADE_STEPS
    model.update(state(), 2)
    assert 0 < model.boxes(2.05)[0].glow < FADE_STEPS and model.next_change(2.05)
    assert model.boxes(2 + FADE_SECONDS)[0].glow == 0


def test_touch_mode_shows_only_the_regions_being_pressed():
    model = OverlayModel()
    both = {"regions": [REGION, {**REGION, "id": "b", "x": 0.5}], "mode": "touch", "hide_delay_ms": 1000, "touching": False}
    model.update({**both, "pressed": []}, 0)
    assert model.boxes(0) == []
    model.update({**both, "pressed": ["a"], "touching": True}, 1)
    assert [box.id for box in model.boxes(1)] == ["a"]                    # the one under the finger, not b
    model.update({**both, "pressed": []}, 2)
    assert [box.id for box in model.boxes(2.9)] == ["a"] and model.boxes(3.1) == []
    assert model.next_change(2.5) is not None


def test_a_page_region_is_not_drawn():
    model = OverlayModel()
    model.update({"regions": [{**REGION, "id": "page", "kind": "page"}, REGION], "mode": "always", "pressed": ["page"]}, 0)
    assert [box.id for box in model.boxes(0)] == ["a"]


def test_picture_is_premultiplied():
    image = draw_box(Box("a", 0, 0, 1, 1, "메뉴", 0), 200, 120, "#ff0000", 0.5, True)
    data = premultiplied_bgra(image)
    assert len(data) == 200 * 120 * 4
    blue, green, red, alpha = data[(30 * 200 + 20) * 4:(30 * 200 + 20) * 4 + 4]
    assert (blue, green) == (0, 0) and alpha == 128 and 126 <= red <= 128


class Process:
    def __init__(self):
        self.code = None

    def poll(self):
        return self.code

    def terminate(self):
        self.code = 0

    def wait(self, timeout=None):
        return self.code


def test_overlay_runs_only_with_something_to_show():
    made, now = [], [100.0]
    feed = Feed()
    effect = OverlayEffect(feed, lambda: made.append(Process()) or made[-1], lambda: now[0])
    profile = Profile(id="p", name="p", regions=[Region(id="a", x=0, y=0, w=0.5, h=0.5, output=Output(type="keyboard", key="KeyEsc"))])
    effect.apply(passthrough(), Settings())
    assert not made
    effect.apply(profile, Settings())
    assert len(made) == 1 and feed.state["regions"][0]["label"] == "Esc"
    version = feed.version
    effect.touch(["a"], True)
    assert feed.wait(version, 0)[1]["pressed"] == ["a"] and feed.wait(feed.version, 0)[1] is None
    made[0].code = 1                      # it crashed
    assert effect.healthy()               # not at once
    now[0] += 10
    assert not effect.healthy()
    effect.apply(profile, Settings())
    assert len(made) == 2
    effect.apply(profile, Settings(overlay={"enabled": False}))      # the switch off: nothing is drawn, the process stays
    assert made[1].code is None and len(made) == 2 and feed.state["regions"] == []
    for enabled in (True, False, True, False, True):                 # switching it again and again starts and stops nothing
        effect.apply(profile, Settings(overlay={"enabled": enabled}))
    assert len(made) == 2 and made[1].code is None and feed.state["regions"][0]["label"] == "Esc"
    effect.apply(passthrough(), Settings())                           # no regions in the profile: the process ends
    assert made[1].code == 0


def test_the_view_follows_the_app_functions():
    from app.schemas import Output, Profile, Region, Settings
    from app.services.overlay_feed import Feed, OverlayEffect

    class Process:
        pid = 1

        def poll(self):
            return None

    feed = Feed()
    overlay = OverlayEffect(feed, start=Process)
    regions = [Region(id="t", x=0, y=0, w=0.2, h=0.2, output=Output(type="app", key="TOUCH_TOGGLE")),
               Region(id="a", x=0.5, y=0, w=0.2, h=0.2, output=Output(type="gamepad", key="A"))]
    overlay.apply(Profile(id="p", name="p", regions=regions), Settings())
    shown = lambda: [r["id"] for r in feed.state["regions"]]
    assert shown() == ["t", "a"] and feed.state["regions"][0]["label"] == "터치 켜기·끄기"
    overlay.set_view(False, True)
    assert shown() == []
    overlay.set_view(True, True)
    assert shown() == ["t"]                      # the way back is always shown
    overlay.set_view(False, False)
    assert shown() == ["t", "a"]


def test_the_overlay_is_not_drawn_while_another_screen_shows_the_game(tmp_path):
    from app.services.screens import display_lit

    class Process:
        pid = 1
        code = None

        def poll(self):
            return self.code

        def terminate(self):
            self.code = 0

        def wait(self, timeout=None):
            return self.code

    lit = [True]
    made = []
    effect = OverlayEffect(Feed(), lambda: made.append(Process()) or made[-1], lit=lambda: lit[0])
    profile = Profile(id="p", name="p", regions=[Region(id="a", x=0, y=0, w=0.5, h=0.5, output=Output(type="keyboard", key="KeyEsc"))])
    effect.apply(profile, Settings())
    assert len(made) == 1 and effect.healthy()
    lit[0] = False                                  # a monitor is plugged in and the game moves there
    assert not effect.healthy()                     # the daemon is told to look again
    effect.apply(profile, Settings())
    assert made[0].code == 0 and effect.healthy() and not effect.wanted
    lit[0] = True
    assert not effect.healthy()
    effect.apply(profile, Settings())
    assert len(made) == 2

    (tmp_path / "card1-eDP-1").mkdir()
    (tmp_path / "card1-DP-1").mkdir()
    for name, text in (("card1-eDP-1", "enabled"), ("card1-DP-1", "disabled")):
        (tmp_path / name / "enabled").write_text(text + "\n")
    assert display_lit("eDP-1", tmp_path) and not display_lit("DP-1", tmp_path)
    (tmp_path / "card1-eDP-1" / "enabled").write_text("disabled\n")
    assert not display_lit("eDP-1", tmp_path)
    assert display_lit("eDP-9", tmp_path) and display_lit(None, tmp_path)         # not known: drawn


def test_an_unchanged_view_applies_nothing_and_closing_ends_the_process():
    made = []
    feed = Feed()
    effect = OverlayEffect(feed, lambda: made.append(Process()) or made[-1], lambda: 100.0)
    profile = Profile(id="p", name="p", regions=[Region(id="a", x=0, y=0, w=0.5, h=0.5, output=Output(type="keyboard", key="KeyEsc"))])
    effect.apply(profile, Settings())
    version = feed.version
    effect.set_view(False, False)
    assert feed.version == version
    effect.close()
    effect.set_view(True, True)                       # nothing is left to draw again
    assert made[0].code == 0 and len(made) == 1
