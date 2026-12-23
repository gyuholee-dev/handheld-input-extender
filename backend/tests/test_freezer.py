# SPDX-License-Identifier: GPL-3.0-only
import os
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
    freezer = Freezer(tmp_path, lambda pid, number: sent.append((pid, number)), tmp_path)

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


def test_a_streamed_game_is_its_streaming_client(tmp_path):
    proc, run = tmp_path / "proc", tmp_path / "run"
    proc.mkdir()
    run.mkdir()
    process(proc, 30, 1, "sh", "-c", "--", "'/x/streaming_client' --appid 5")
    process(proc, 31, 30, "/x/streaming_client.real", "--gameid", "5", "--appid", "5")
    process(proc, 40, 1, "/x/streaming_client", "--appid", "50")
    sent = []
    freezer = Freezer(proc, lambda pid, number: sent.append((pid, number)), run)

    freezer.thaw_all()
    assert sent == []      # not held from here: whoever stopped it keeps it so
    freezer.freeze("5")
    assert sent == [(31, signal.SIGSTOP)] and (run / "hix-freeze").read_text() == str(os.getpid())
    sent.clear()
    freezer.thaw()
    assert sent == [(31, signal.SIGCONT)] and not (run / "hix-freeze").exists()


def test_a_streaming_client_the_other_plugin_holds_stays_stopped(tmp_path):
    proc, run = tmp_path / "proc", tmp_path / "run"
    proc.mkdir()
    run.mkdir()
    process(proc, 31, 1, "/x/streaming_client.real", "--appid", "5")
    process(proc, 90, 1, "streamhdr")
    sent = []
    freezer = Freezer(proc, lambda pid, number: sent.append((pid, number)), run)

    (run / "stream-freeze").write_text("90")
    freezer.freeze("5")
    sent.clear()
    freezer.thaw()
    assert sent == [] and not (run / "hix-freeze").exists()

    (run / "stream-freeze").write_text("91")      # left behind: no such process
    freezer.freeze("5")
    sent.clear()
    freezer.thaw_all()      # a daemon that starts again lets go of what it held
    assert sent == [(31, signal.SIGCONT)]
