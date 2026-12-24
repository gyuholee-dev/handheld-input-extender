# SPDX-License-Identifier: GPL-3.0-only
from types import SimpleNamespace

from app import config
from app.devicedef import find_device
from app.services.keyboard import KeyboardWatch, keyboards_and_mice

DEVICE = find_device(config.REPOSITORY_ROOT / "devices", "83N0")


def node(root, number, bus, vendor, keys="fffffffffffffffe", where="pci0000:00/usb"):
    real = root / "devices" / where / f"event{number}"
    (real / "device" / "capabilities").mkdir(parents=True)
    (real / "device" / "id").mkdir()
    (real / "device" / "capabilities" / "key").write_text(keys + "\n")
    (real / "device" / "id" / "bustype").write_text(bus)
    (real / "device" / "id" / "vendor").write_text(vendor)
    (root / "class").mkdir(exist_ok=True)
    (root / "class" / f"event{number}").symlink_to(real)


def test_only_real_keyboards_of_others_are_found(tmp_path):
    node(tmp_path, 1, "0011", "0001")                                   # the built-in one, for the volume keys
    node(tmp_path, 2, "0003", "046d")
    node(tmp_path, 3, "0003", "17ef")                                   # the body controller's
    node(tmp_path, 4, "0003", "1234", where="virtual/input")            # InputPlumber's
    node(tmp_path, 5, "0005", "046d", where="virtual/misc/uhid/x")      # Bluetooth
    node(tmp_path, 6, "0003", "046d", keys="10000000000000 0")          # buttons only
    node(tmp_path, 7, "0003", "046d", keys="ffff0000 0 0 0 0")          # a mouse
    node(tmp_path, 8, "0003", "17ef", keys="1f0000 0 0 0 0")            # the body controller's
    assert keyboards_and_mice(DEVICE, tmp_path / "class") == ["event2", "event5", "event7"]


class Reader:
    def __init__(self, device, handle, grab, lost=lambda: None):
        self.device, self.handle, self.alive, self.closed = device, handle, True, False
        self.lost = lost

    def close(self):
        self.closed = True


def test_a_key_says_keyboard_and_a_controller_button_says_controller():
    told = []
    watch = KeyboardWatch(DEVICE, scan=lambda: ["event2"], opened=lambda path: path, hidraw=lambda spec: "pad", grabber=Reader)
    watch.told = told.append
    watch.apply()
    assert watch.healthy()
    key = watch.readers["event2"].handle
    key(SimpleNamespace(type=1, value=0))      # let go
    assert told == [] and watch.pad is None
    key(SimpleNamespace(type=1, value=1))
    key(SimpleNamespace(type=1, value=1))
    assert told == [True]
    report = bytearray(64)
    watch.pad.handle(bytes(report))
    assert told == [True]
    report[19] = 1
    pad = watch.pad
    pad.handle(bytes(report))
    assert told == [True, False] and watch.pad is None
    watch.close()
