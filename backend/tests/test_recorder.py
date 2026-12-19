# SPDX-License-Identifier: GPL-3.0-only
import io
import logging
import zipfile

from app import logsetup
from app.services import logexport, recorder


def event(kind: int, code: int, value: int) -> bytes:
    return recorder.EVENT.pack(0, 0, kind, code, value)


def test_only_changes_of_the_buttons_are_written():
    decode = recorder.changes("body", lambda data: data[0], lambda data: data[1:3])
    assert decode(b"\x04\x00\x00\x07") == []                 # nothing held at the start
    assert decode(b"\x04\x00\x40\x09") == ["body 0040"]
    assert decode(b"\x04\x00\x40\x0a") == []                 # another byte moved
    assert decode(b"\x04\x00\x00\x0a") == ["body 0000"]


def test_only_input_reports_of_the_virtual_controller_count():
    decode = recorder.steam()
    report = bytearray(64)
    report[0], report[2], report[9] = 1, 9, 0x20
    assert decode(bytes(report)) == ["steam 0020000000000000"]
    report[2] = 0xae
    assert decode(bytes(report)) == []


def test_key_events():
    data = event(1, 30, 1) + event(0, 0, 0) + event(1, 30, 2) + event(1, 30, 0)
    assert recorder.keys(data) == ["keys 30 press", "keys 30 release"]


def test_the_record_is_off_unless_set_up_and_is_exported(tmp_path):
    assert not logsetup.record.isEnabledFor(logging.INFO)
    stop = logsetup.setup_record(tmp_path)
    logsetup.inputs.note(True, "gamepad", "A")
    stop()
    logsetup.inputs.take()
    assert not logsetup.record.isEnabledFor(logging.INFO)
    assert "daemon press gamepad A" in (tmp_path / logsetup.RECORD_NAME).read_text()
    data = logexport.collect(tmp_path, tmp_path, 0, run=lambda *_: "", state=lambda: "{}")
    names = zipfile.ZipFile(io.BytesIO(data)).namelist()
    assert f"app/{logsetup.RECORD_NAME}" in names and "state/inputplumber.json" in names
