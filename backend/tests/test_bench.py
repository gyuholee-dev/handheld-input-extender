# SPDX-License-Identifier: GPL-3.0-only
import sys

from app import config

sys.path.insert(0, str(config.REPOSITORY_ROOT / "tools" / "bench"))
import bench  # noqa: E402


def test_percentile_and_summary():
    values = [float(i) for i in range(1, 101)]
    assert bench.percentile(values, 0.5) == 51.0 and bench.percentile(values, 0.99) == 100.0 and bench.percentile([], 0.5) == 0.0
    assert bench.summary([1.0, 3.0])["avg"] == 2.0 and bench.summary([])["max"] == 0.0


def test_frametimes_are_read_after_the_header():
    text = "os,cpu,gpu\nLinux,Ryzen,AMD\nfps,frametime,cpu_load\n60.0,16.6,40\n59.0,17.0,41\n58"
    assert bench.mangohud_frametimes(text) == [16.6, 17.0]       # the last row is not complete yet
    assert bench.mangohud_frametimes("nothing here") == []


def test_frame_rate_is_frames_over_time_not_an_average_of_rates():
    times = [10.0] * 300 + [50.0] * 40            # 3 s at 100 fps, then 2 s at 20 fps
    stats = bench.game_stats(times, skip_seconds=0)
    assert stats["frames"] == 340 and stats["fps"] == 68.0          # 340 frames in 5 s; the mean of 100 and 20 would be 60 and of the samples 90
    assert stats["fps_1pct_low"] == 20.0 and stats["fps_per_second"]["min"] == 20.0
    assert bench.per_second_fps(times) == [100.0, 100.0, 100.0, 20.0, 20.0]
    assert bench.per_second_fps(times + [10.0]) == [100.0, 100.0, 100.0, 20.0, 20.0]       # a second that is not whole is left out
    assert bench.game_stats([], 2.0) == {}


def test_the_start_of_a_phase_is_skipped():
    times = [20.0] * 100 + [10.0] * 300           # 2 s at 50 fps, then 3 s at 100 fps
    assert bench.game_stats(times, skip_seconds=2.0)["fps"] == 100.0
