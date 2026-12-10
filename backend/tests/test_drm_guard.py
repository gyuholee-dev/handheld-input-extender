# SPDX-License-Identifier: GPL-3.0-only
"""The gamescope guard library: a write to a reserved object id is dropped, any other goes to libdrm."""
import ctypes
import ctypes.util
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

NATIVE = Path(__file__).resolve().parents[2] / "native"
LIBDRM = ctypes.util.find_library("drm")

pytestmark = pytest.mark.skipif(not (shutil.which("cc") and LIBDRM), reason="needs a C compiler and libdrm")

CHILD = """
import ctypes, sys
# gamescope reaches the function through the global scope, where the preloaded library comes first; a handle of libdrm alone would not
ctypes.CDLL(sys.argv[1], mode=ctypes.RTLD_GLOBAL)
drm = ctypes.CDLL(None)
drm.drmModeAtomicAlloc.restype = ctypes.c_void_p
drm.drmModeAtomicGetCursor.argtypes = [ctypes.c_void_p]
drm.drmModeAtomicAddProperty.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_uint64]
req = drm.drmModeAtomicAlloc()
results = [drm.drmModeAtomicAddProperty(req, int(i), 1, 5) for i in sys.argv[2:]]
print(drm.drmModeAtomicGetCursor(req), *results)
"""


@pytest.fixture(scope="module")
def guard(tmp_path_factory) -> Path:
    out = tmp_path_factory.mktemp("guard")      # built from a copy: native/ is the installed app's own, in use on the device
    for source in ("Makefile", "hix_drm_guard.c"):
        shutil.copy(NATIVE / source, out)
    subprocess.run(["make", "-C", str(out), "libhix-drm-guard.so"], check=True, capture_output=True)
    return out / "libhix-drm-guard.so"


def run(guard: Path, reserved: Path, ids: list[int]) -> tuple[int, list[int]]:
    env = {"LD_PRELOAD": str(guard), "HIX_DRM_RESERVED": str(reserved)}
    done = subprocess.run([sys.executable, "-c", CHILD, LIBDRM, *map(str, ids)], env=env, capture_output=True, text=True, check=True)
    cursor, *results = map(int, done.stdout.split())
    return cursor, results


def test_a_write_to_a_reserved_object_is_dropped(guard, tmp_path):
    reserved = tmp_path / "reserved"
    reserved.write_text("77,88,99\n")
    cursor, results = run(guard, reserved, [77, 10, 99, 11])
    assert cursor == 2                      # only 10 and 11 got into the request
    assert results[0] == 0 and results[2] == 0 and results[1] > 0 and results[3] > 0


def test_nothing_is_dropped_without_a_file_or_with_an_empty_one(guard, tmp_path):
    assert run(guard, tmp_path / "none", [77, 10])[0] == 2
    empty = tmp_path / "empty"
    empty.write_text("\n")
    assert run(guard, empty, [77, 10])[0] == 2


FOLLOWING = """
import os, time
path = os.environ['HIX_DRM_RESERVED']
def add():
    return drm.drmModeAtomicAddProperty(req, 77, 1, 5)
def wait_until(dropped):      # the library hears of a change on a thread of its own
    deadline = time.monotonic() + 5
    while (add() == 0) != dropped:
        assert time.monotonic() < deadline, 'the change of the file was not seen'
        time.sleep(0.01)
assert add() > 0                     # no file yet
with open(path + '.tmp', 'w') as file:
    file.write('77\\n')
os.rename(path + '.tmp', path)       # as hix-panel writes it
wait_until(True)
open(path, 'w').close()
wait_until(False)
with open(path, 'w') as file:
    file.write('77\\n')
wait_until(True)
os.unlink(path)
wait_until(False)
"""


def test_changes_of_the_file_are_followed(guard, tmp_path):
    # the daemon's panel program writes and removes the file while gamescope runs
    child = CHILD.split("results = [")[0] + FOLLOWING
    env = {"LD_PRELOAD": str(guard), "HIX_DRM_RESERVED": str(tmp_path / "reserved")}
    done = subprocess.run([sys.executable, "-c", child, LIBDRM], env=env, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
