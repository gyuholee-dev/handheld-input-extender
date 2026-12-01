# SPDX-License-Identifier: GPL-3.0-only
import asyncio
import threading

from app import config
from app.devicedef import find_device
from app.services.inputplumber import InputPlumber
from app.services.runner import Runner
from app.services.watch import IP_NAME, IP_PATH, inputplumber_event

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")


def test_signals_are_understood():
    composite = IP_PATH + "/CompositeDevice0"
    assert inputplumber_event("NameOwnerChanged", "/org/freedesktop/DBus", [IP_NAME, "", ":1.2"]) == ("restarted", None)
    assert inputplumber_event("InterfacesAdded", IP_PATH, [composite, {}]) == ("devices", None)
    assert inputplumber_event("PropertiesChanged", composite, ["x", {"ProfileName": "Default"}, []]) == ("profile", "Default")
    assert inputplumber_event("PropertiesChanged", composite, ["x", {"InterceptMode": 0}, []]) is None
    assert inputplumber_event("NameOwnerChanged", "/", ["org.other", "", ""]) is None
    assert inputplumber_event("InterfacesAdded", IP_PATH, [IP_PATH + "/devices/source/event30", {}]) is None
    button = IP_PATH + "/devices/target/dbus0"
    assert inputplumber_event("InputEvent", button, ["hix_wheel_up", 1.0]) == ("input", ("hix_wheel_up", True))
    assert inputplumber_event("InputEvent", button, ["hix_wheel_up", 0.0]) == ("input", ("hix_wheel_up", False))


def test_only_events_make_our_profile_lost(tmp_path):
    calls = []
    backend = InputPlumber(DEVICE, tmp_path, load=calls.append)
    assert not backend.heard("restarted", None) and backend.healthy()    # nothing of ours is loaded
    backend.expected = "HIX p-1"
    assert not backend.heard("profile", "HIX p-1") and backend.healthy()
    assert backend.heard("profile", "Default") and not backend.healthy()
    assert not calls                                                       # nothing was asked


class Controller:
    def __init__(self, outcomes):
        self.outcomes, self.calls, self.error = outcomes, 0, None

    def refresh(self):
        self.error = self.outcomes[min(self.calls, len(self.outcomes) - 1)]
        self.calls += 1


def test_refreshes_on_events_only_and_retries_failures():
    async def scenario():
        controller = Controller(["boom", "boom", None])
        runner = Runner(controller, retries=(0.01, 0.01, 0.01))
        runner.trigger()
        await asyncio.sleep(0.2)
        assert controller.calls == 3                    # the first, then two retries until it worked
        await asyncio.sleep(0.2)
        assert controller.calls == 3                    # quiet while nothing happens
        threading.Thread(target=runner.trigger).start()
        await asyncio.sleep(0.1)
        assert controller.calls == 4
        runner.close()

    asyncio.run(scenario())


def test_events_do_not_shorten_the_pause_after_a_failure():
    async def scenario():
        controller = Controller(["boom"])
        runner = Runner(controller, retries=(0.2, 0.2))

        def storm(count=0):        # events like those a failing attempt causes itself
            runner.dirty.set()
            if count < 100:
                runner.loop.call_later(0.005, storm, count + 1)

        storm()
        await asyncio.sleep(0.5)
        assert controller.calls <= 4      # the first and one per pause, not one per event
        runner.close()

    asyncio.run(scenario())
