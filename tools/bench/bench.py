#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Benchmark of the way the built-in panel is drawn: CPU (software) or GPU rendering of a busy page by Electron, offscreen, and
the frames put on the panel by hix-panel. Run it as root on the device (the development daemon stopped) while a game runs on the
external monitor, a local one or a streamed one:

    sudo python3 bench.py --seconds 60 --out result.json

It runs one baseline phase (nothing drawn, the game alone), then each mode of --modes (cpu,gpu by default) followed by a recovery:
the built-in panel and the renderer are shut down and it waits until the game is back at the baseline before the next phase.

What is measured, per phase:
  game      the frames the game (or the streaming client) hands to the compositor, from the log of the performance overlay of game
            mode (mangoapp: every frame is logged while the benchmark runs). The frame rate is the frames over the time they took,
            with the frame time distribution and the slowest seconds, so that a drop from 100 to 60 can not hide in an average.
  screen    frames painted per second (Chromium), frames put on the panel per second (hix-panel), frames dropped on the way
  latency   a marker is coloured in the page every half second: the time until a frame with the marker was painted, and until it
            was on the panel (page flip done)
  system    CPU use in all and of the renderer, hix-panel and this script; GPU busy %, GPU clock and the power of the chip
"""
from __future__ import annotations

import argparse
import json
import os
import pwd
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

CLK_TCK = os.sysconf("SC_CLK_TCK")
GPU = Path("/sys/class/drm/card1/device")
HWMON = Path("/sys/class/hwmon")


def percentile(values: list[float], fraction: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(fraction * len(ordered)))]


def summary(values: list[float]) -> dict:
    return {"avg": round(sum(values) / len(values), 2) if values else 0.0, "p50": round(percentile(values, 0.5), 2),
            "p95": round(percentile(values, 0.95), 2), "p99": round(percentile(values, 0.99), 2), "max": round(max(values), 2) if values else 0.0}


def mangohud_frametimes(text: str) -> list[float]:
    """The frame time in ms of every complete data row in what MangoHud's CSV log holds so far."""
    times, column = [], None
    for line in text.splitlines():
        cells = line.split(",")
        if cells and cells[0] == "fps":
            column = cells.index("frametime") if "frametime" in cells else None
        elif column is not None and len(cells) > column:
            try:
                times.append(float(cells[column]))
            except ValueError:
                continue
    return times


def per_second_fps(frametimes: list[float]) -> list[float]:
    """Frames in each whole second of the time the frames took (a partial second at the end is left out)."""
    counts, clock = [], 0.0
    for time_ms in frametimes:
        clock += time_ms
        index = int((clock - 1e-6) // 1000)         # a frame that ends on the second belongs to the second it ended
        while len(counts) <= index:
            counts.append(0)
        counts[index] += 1
    return [float(c) for c in counts[:int((clock + 1e-6) // 1000)]]


def game_stats(frametimes: list[float], skip_seconds: float = 2.0) -> dict:
    """The frame rate as frames over the time they took, the frame time distribution and the slowest seconds."""
    skipped, clock = 0, 0.0
    for time_ms in frametimes:
        if clock >= skip_seconds * 1000:
            break
        clock += time_ms
        skipped += 1
    times = frametimes[skipped:]
    if not times:
        return {}
    seconds = per_second_fps(times)
    return {"frames": len(times), "fps": round(len(times) / (sum(times) / 1000), 1),
            "fps_1pct_low": round(1000 / percentile(times, 0.99), 1), "frametime_ms": summary(times),
            "fps_per_second": {"min": min(seconds, default=0.0), "p5": percentile(seconds, 0.05), "values": seconds}}


def cpu_times() -> tuple[int, int]:
    fields = [int(x) for x in Path("/proc/stat").read_text().splitlines()[0].split()[1:]]
    idle = fields[3] + fields[4]
    return sum(fields) - idle, sum(fields)


def process_ticks(match) -> int:
    ticks = 0
    for entry in Path("/proc").iterdir():
        if entry.name.isdigit():
            try:
                if match(entry):
                    after = (entry / "stat").read_text().rsplit(")", 1)[1].split()
                    ticks += int(after[11]) + int(after[12])
            except (OSError, IndexError, ValueError):
                continue
    return ticks


def read_number(path: Path, default: float = 0.0) -> float:
    try:
        return float(path.read_text().split()[0])
    except (OSError, ValueError, IndexError):
        return default


def gpu_power_watts() -> float:
    for hwmon in HWMON.glob("hwmon*"):
        if (hwmon / "name").read_text().strip() == "amdgpu":
            return read_number(hwmon / "power1_average") / 1e6
    return 0.0


def gpu_clock_mhz() -> float:
    try:
        for line in (GPU / "pp_dpm_sclk").read_text().splitlines():
            if line.rstrip().endswith("*"):
                return float(line.split()[1].lower().replace("mhz", ""))
    except (OSError, ValueError):
        pass
    return 0.0


class MangoappLog:
    """The performance overlay of game mode (mangoapp) logs the frames of whatever game is on the screen, a game that is
    streamed from another machine too: its config file gets the lines for the log while the benchmark runs."""

    KEYS = ("output_folder=", "log_interval=", "autostart_log=")

    def __init__(self, user: str, folder: str):
        self.path = Path(f"/run/user/{pwd.getpwnam(user).pw_uid}/gamescope-stats/mangohud.config")
        self.folder = folder
        self.original = ""

    def __enter__(self):
        Path(self.folder).mkdir(parents=True, exist_ok=True)
        os.chmod(self.folder, 0o1777)
        text = self.path.read_text()
        self.original = "".join(line for line in text.splitlines(True) if not line.startswith(self.KEYS))     # a run that was killed leaves them
        self.path.write_text(self.original.rstrip("\n") + f"\noutput_folder={self.folder}\nlog_interval=0\nautostart_log=1\n")
        return self

    def __exit__(self, *exc):
        self.path.write_text(self.original)


class GameLog:
    """The frame times of the newest log in the folder, read as the log grows."""

    def __init__(self, folder: str):
        self.folder = Path(folder)
        self.file: Path | None = None
        self.offset = 0
        self.text = ""
        self.frames: list[float] = []
        self.skip: int | None = None

    def drain(self) -> int:
        """Reads what is new and returns how many frames of this run there are (what the log held before is not counted)."""
        files = sorted((p for p in self.folder.glob("*.csv") if "summary" not in p.name), key=lambda p: p.stat().st_mtime)
        if files and files[-1] != self.file:
            self.file, self.offset, self.text, self.frames, self.skip = files[-1], 0, "", [], None
        if self.file is not None:
            with open(self.file, "r", errors="replace") as handle:
                handle.seek(self.offset)
                self.text += handle.read()
                self.offset = handle.tell()
            self.frames = mangohud_frametimes(self.text)
            if self.skip is None:
                self.skip = len(self.frames)
        return len(self.frames) - (self.skip or 0)

    def since(self, mark: int) -> list[float]:
        return self.frames[(self.skip or 0) + mark:]


class Bench:
    """One phase: a mode (cpu, gpu, or none: nothing is drawn) for some seconds."""

    def __init__(self, args, mode: str, seconds: int, log: GameLog):
        self.args = args
        self.mode = mode
        self.seconds = seconds
        self.log = log
        self.lock = threading.Lock()
        self.fresh = threading.Condition(self.lock)
        self.latest = None            # the newest frame the renderer made and the panel has not had yet
        self.painted = self.flipped = self.dropped = 0
        self.dirty = 0
        self.marks: dict[int, int] = {}      # marker number -> when the page was told
        self.paint_seen: set[int] = set()
        self.flip_seen: set[int] = set()
        self.paint_latency: list[float] = []
        self.flip_latency: list[float] = []
        self.flip_time: list[float] = []
        self.rows: list[dict] = []
        self.ready = threading.Event()
        self.stop = threading.Event()

    # ---- processes
    def start_panel(self) -> None:
        pid = subprocess.run(["pgrep", "-f", "^gamescope --generate"], capture_output=True, text=True).stdout.split()[0]
        self.panel = subprocess.Popen([self.args.panel, "run", pid, self.args.connector], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        line = self.panel.stdout.readline().strip()
        if not line.startswith("ready"):
            sys.exit(f"hix-panel: {line or 'no answer'}")

    def start_renderer(self) -> None:
        user = pwd.getpwnam(self.args.user)
        Path(self.args.frames).mkdir(parents=True, exist_ok=True)
        os.chown(self.args.frames, user.pw_uid, user.pw_gid)
        env = {"PATH": "/usr/bin:/bin", "HOME": user.pw_dir, "DISPLAY": ":0", "XDG_RUNTIME_DIR": f"/run/user/{user.pw_uid}"}
        command = [f"{self.args.runtime}/handheld-input-extender", "--no-sandbox", "--ozone-platform=x11", f"--mode={self.mode}", f"--shapes={self.args.shapes}",
                   f"--fps={self.args.fps}", f"--dir={self.args.frames}"]
        self.renderer = subprocess.Popen(command, cwd=self.args.runtime, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                                         stderr=subprocess.DEVNULL, user=user.pw_uid, group=user.pw_gid)
        threading.Thread(target=self.read_renderer, daemon=True).start()
        if not self.ready.wait(20):
            sys.exit("the renderer did not come up")

    # ---- threads
    def read_renderer(self) -> None:
        for line in self.renderer.stdout:
            parts = line.split()
            if parts[:1] == ["READY"]:
                self.ready.set()
            elif parts[:1] == ["F"] and len(parts) >= 6:
                frame = {"slot": int(parts[2]), "at": int(parts[3]), "marker": int(parts[4])}
                with self.fresh:
                    self.painted += 1
                    self.dirty += int(parts[5])
                    if self.latest is not None:
                        self.dropped += 1
                    self.latest = frame
                    self.fresh.notify()
                    marker = frame["marker"]
                    if marker > 0 and marker in self.marks and marker not in self.paint_seen:
                        self.paint_seen.add(marker)
                        self.paint_latency.append((frame["at"] - self.marks[marker]) / 1e6)

    def send_marks(self) -> None:
        number = 0
        while not self.stop.wait(self.args.mark_interval):
            number = number % 60000 + 1
            self.marks[number] = time.monotonic_ns()
            try:
                self.renderer.stdin.write(f"mark {number}\n")
                self.renderer.stdin.flush()
            except (OSError, ValueError):
                return

    def sample(self) -> None:
        busy0, total0 = cpu_times()
        mine = lambda entry: entry.name == str(os.getpid())
        renderer = lambda entry: self.args.runtime in (entry / "cmdline").read_text()
        panel = lambda entry: (entry / "comm").read_text().strip() == "hix-panel"
        watched = {"renderer": renderer, "panel": panel, "bench": mine}
        ticks0 = {name: process_ticks(match) for name, match in watched.items()}
        painted0 = flipped0 = dropped0 = 0
        last = time.monotonic()
        while not self.stop.wait(1.0):
            now = time.monotonic()
            elapsed = now - last
            last = now
            busy, total = cpu_times()
            row = {"cpu": round(100 * (busy - busy0) / max(total - total0, 1), 1)}
            busy0, total0 = busy, total
            for name, match in watched.items():
                ticks = process_ticks(match)
                row[f"cpu_{name}"] = round(100 * (ticks - ticks0[name]) / CLK_TCK / elapsed, 1)
                ticks0[name] = ticks
            with self.lock:
                row.update(painted=self.painted - painted0, flipped=self.flipped - flipped0, dropped=self.dropped - dropped0)
                painted0, flipped0, dropped0 = self.painted, self.flipped, self.dropped
            row.update(gpu=read_number(GPU / "gpu_busy_percent"), gpu_mhz=gpu_clock_mhz(), power_w=round(gpu_power_watts(), 1))
            self.rows.append(row)

    # ---- the run
    def run(self) -> dict:
        mark = self.log.drain()
        if self.mode != "none":
            if not self.args.no_panel:
                self.start_panel()
            self.start_renderer()
            threading.Thread(target=self.send_marks, daemon=True).start()
        sampler = threading.Thread(target=self.sample, daemon=True)
        sampler.start()
        end = time.monotonic() + self.seconds
        try:
            while time.monotonic() < end:
                if self.mode == "none":
                    time.sleep(0.2)
                    continue
                with self.fresh:
                    self.fresh.wait_for(lambda: self.latest is not None, 0.5)
                    frame, self.latest = self.latest, None
                if frame is None:
                    continue
                if self.args.no_panel:
                    done = time.monotonic_ns()
                else:
                    start = time.monotonic_ns()
                    self.panel.stdin.write(f"raw {self.args.frames}/frame{frame['slot']}.raw\n")
                    self.panel.stdin.flush()
                    while True:
                        answer = self.panel.stdout.readline().strip()
                        if answer in ("ok", ""):
                            break
                    done = time.monotonic_ns()
                    self.flip_time.append((done - start) / 1e6)
                with self.lock:
                    self.flipped += 1
                    marker = frame["marker"]
                    if marker > 0 and marker in self.marks and marker not in self.flip_seen:
                        self.flip_seen.add(marker)
                        self.flip_latency.append((done - self.marks[marker]) / 1e6)
        finally:
            self.stop.set()
            self.log.drain()
            self.frames = self.log.since(mark)
            self.finish()
        return self.result()

    def finish(self) -> None:
        for name in ("renderer", "panel"):
            process = getattr(self, name, None)
            if process is None:
                continue
            try:
                process.stdin.write("quit\n" if name == "renderer" else "")
                process.stdin.close()
            except OSError:
                pass
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()

    def result(self) -> dict:
        rows = self.rows[2:] or self.rows       # the first seconds are the start
        column = lambda name: [r[name] for r in rows if name in r]
        result = {"mode": self.mode, "shapes": self.args.shapes, "seconds": self.seconds,
                  "painted_per_s": summary(column("painted")), "flipped_per_s": summary(column("flipped")), "dropped_total": self.dropped,
                  "dirty_pixels_per_frame": round(self.dirty / max(self.painted, 1)),
                  "flip_ms": summary(self.flip_time), "latency_to_paint_ms": summary(self.paint_latency), "latency_to_panel_ms": summary(self.flip_latency),
                  "cpu_total": summary(column("cpu")), "cpu_renderer": summary(column("cpu_renderer")), "cpu_panel": summary(column("cpu_panel")),
                  "cpu_bench": summary(column("cpu_bench")), "gpu_busy": summary(column("gpu")), "gpu_mhz": summary(column("gpu_mhz")),
                  "power_w": summary(column("power_w"))}
        result["game"] = game_stats(self.frames)
        result["per_second"] = self.rows
        return result


def recent_fps(log: GameLog, seconds: float) -> float:
    """The frame rate over the newest frames that took the given time."""
    taken, clock = 0, 0.0
    for time_ms in reversed(log.frames):
        if clock >= seconds * 1000:
            break
        clock += time_ms
        taken += 1
    return taken / (clock / 1000) if clock else 0.0


def recover(log: GameLog, baseline: dict, args) -> dict:
    """With nothing drawn, waits until the game is back at its baseline: the frame rate of the last few seconds is no lower than
    what the swing of the baseline seconds allows (twice their spread, and at least 5 %)."""
    seconds = baseline["fps_per_second"]["values"]
    mean = sum(seconds) / len(seconds)
    spread = (sum((v - mean) ** 2 for v in seconds) / len(seconds)) ** 0.5
    floor = mean - max(2 * spread, 0.05 * mean)
    start = time.monotonic()
    while True:
        time.sleep(1.0)
        log.drain()
        waited, now = time.monotonic() - start, recent_fps(log, 5.0)
        print(f"  recovering: {now:.1f} fps (need {floor:.1f}), {waited:.0f} s", flush=True)
        if waited >= args.recover_min and now >= floor:
            return {"recovered": True, "seconds": round(waited, 1), "fps": round(now, 1), "needed": round(floor, 1)}
        if waited >= args.recover_timeout:
            return {"recovered": False, "seconds": round(waited, 1), "fps": round(now, 1), "needed": round(floor, 1)}


def report(name: str, result: dict) -> str:
    game, latency = result["game"], result["latency_to_panel_ms"]
    return (f"{name:>9}: game {game.get('fps', 0):6.1f} fps  1% low {game.get('fps_1pct_low', 0):6.1f}  slowest second {game.get('fps_per_second', {}).get('min', 0):5.0f}"
            f" | screen {result['flipped_per_s']['avg']:5.1f} fps, panel latency p50 {latency['p50']:5.1f} ms"
            f" | cpu {result['cpu_total']['avg']:5.1f}% renderer {result['cpu_renderer']['avg']:6.1f}% | gpu {result['gpu_busy']['avg']:5.1f}% {result['power_w']['avg']:5.1f} W")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--modes", default="cpu,gpu", help="the modes to run after the baseline, in this order")
    parser.add_argument("--seconds", type=int, default=60, help="the length of each phase")
    parser.add_argument("--shapes", type=int, default=400)
    parser.add_argument("--fps", type=int, default=60, help="the frame rate limit of the renderer")
    parser.add_argument("--connector", default="eDP-1")
    parser.add_argument("--panel", default="/opt/handheld-input-extender-dev/native/hix-panel")
    parser.add_argument("--runtime", default="/opt/hix-bench", help="the Electron with bench/app as its app.asar")
    parser.add_argument("--frames", default="/run/hixbench")
    parser.add_argument("--user", default="gyuholee", help="who the renderer runs as: the owner of game mode")
    parser.add_argument("--mark-interval", type=float, default=0.5)
    parser.add_argument("--log-dir", default="/tmp/hixbench-game", help="where the log of the performance overlay goes")
    parser.add_argument("--recover-min", type=int, default=8, help="seconds to wait at least between two phases")
    parser.add_argument("--recover-timeout", type=int, default=90, help="seconds after which a game that did not recover stops the run")
    parser.add_argument("--no-panel", action="store_true", help="the renderer only: frames are not put on the panel")
    parser.add_argument("--out", default="")
    args = parser.parse_args()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))       # so that the config of the overlay is put back
    log = GameLog(args.log_dir)
    results: dict[str, dict] = {}
    with MangoappLog(args.user, args.log_dir):
        time.sleep(3)         # the log file is made when the overlay has seen the new config
        print("baseline", flush=True)
        results["baseline"] = Bench(args, "none", args.seconds, log).run()
        baseline = results["baseline"]["game"]
        if not baseline:
            sys.exit("no frames of a game were logged: is a game on the screen of the external monitor?")
        print(report("baseline", results["baseline"]), flush=True)
        for mode in args.modes.split(","):
            print(mode, flush=True)
            results[mode] = Bench(args, mode, args.seconds, log).run()
            print(report(mode, results[mode]), flush=True)
            results[f"{mode}_recovery"] = recover(log, baseline, args)
            print(f"  {mode} recovery: {results[f'{mode}_recovery']}", flush=True)
            if not results[f"{mode}_recovery"]["recovered"]:
                print("the game did not come back to its baseline: the run stops", file=sys.stderr)
                break
    output = {name: {k: v for k, v in r.items() if k != "per_second"} for name, r in results.items()}
    print(json.dumps(output, indent=1, ensure_ascii=False))
    if args.out:
        Path(args.out).write_text(json.dumps(results, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
