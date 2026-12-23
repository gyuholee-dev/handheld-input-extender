# SPDX-License-Identifier: GPL-3.0-only
import signal

from app.services.freezer import Freezer


def process(proc, pid, parent, *words):
    folder = proc / str(pid)
    folder.mkdir()
    (folder / "stat").write_text(f"{pid} (a (b) c) S {parent} 0 0")
    (folder / "cmdline").write_bytes(b"\0".join(word.encode() for word in words) + b"\0")


def test_the_game_under_its_reaper_is_stopped_and_goes_on(tmp_path):
    process(tmp_path, 10, 1, "/x/reaper", "SteamLaunch", "AppId=5", "--", "game")
    process(tmp_path, 11, 10, "wine")
    process(tmp_path, 12, 11, "game.exe")
    process(tmp_path, 20, 1, "/x/reaper", "SteamLaunch", "AppId=50")
    process(tmp_path, 21, 20, "other.exe")
    sent = []
    freezer = Freezer(tmp_path, lambda pid, number: sent.append((pid, number)))

    freezer.freeze("5")
    freezer.freeze("5")
    assert sent == [(11, signal.SIGSTOP), (12, signal.SIGSTOP)]
    sent.clear()
    freezer.thaw()
    freezer.thaw()
    assert sent == [(11, signal.SIGCONT), (12, signal.SIGCONT)]
    sent.clear()
    freezer.thaw_all()
    assert sorted(pid for pid, _ in sent) == [11, 12, 21]
