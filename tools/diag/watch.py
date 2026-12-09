# SPDX-License-Identifier: GPL-3.0-only
"""Watches Steam's UI and keeps the evidence for when it stops. Run as root on the device: `python3 watch.py [folder]`.

- every few seconds a small piece of JavaScript is run in Steam's UI over its debug port (8080); when it is not answered in time
  twice in a row, the UI is stuck: incident.sh takes everything at that moment, and again a little later (a stuck UI is killed by
  Steam after about two minutes, so the first snapshots are the ones that show where it stands)
- the journal without what floods it is written to files of an hour each, and the files of the last two days are kept
"""
from __future__ import annotations

import base64
import json
import os
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

PORT = 8080
PROBE_SECONDS = 3.0
ANSWER_SECONDS = 4.0
SNAPSHOT_AFTER = (0, 15, 45)
KEEP_HOURS = 48
NOISE = ("SetManualGpuClock", "crash_reporting", "[UFW BLOCK]")


class Session:
    """A debug WebSocket of one page, by hand (no library is needed). Raises OSError when it does not answer in time."""

    def __init__(self, path: str, port: int = PORT, timeout: float = ANSWER_SECONDS):
        self.sock = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                           f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise OSError("closed")
            head += chunk
        if b" 101 " not in head.split(b"\r\n", 1)[0] + b" ":
            raise OSError("not upgraded")
        self.buffer = head.split(b"\r\n\r\n", 1)[1]
        self.number = 0

    def send(self, method: str, **params) -> int:
        self.number += 1
        self.sock.sendall(frame(json.dumps({"id": self.number, "method": method, "params": params}).encode()))
        return self.number

    def messages(self, timeout: float):
        """Every message that arrives within the time."""
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            texts, self.buffer = split(self.buffer)
            for text in texts:
                yield json.loads(text)
            self.sock.settimeout(max(0.1, deadline - time.monotonic()))
            try:
                chunk = self.sock.recv(1 << 20)
            except OSError:
                return
            if not chunk:
                return
            self.buffer += chunk

    def close(self) -> None:
        self.sock.close()


def pages(port: int = PORT, timeout: float = ANSWER_SECONDS) -> list[dict]:
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=timeout) as answer:
        return json.load(answer)


def probe(port: int = PORT, timeout: float = ANSWER_SECONDS) -> bool:
    """True when the UI runs JavaScript and says so within the time."""
    try:
        page = next(p for p in pages(port, timeout) if "SharedJSContext" in p.get("title", "") + p.get("url", ""))
        session = Session(page["webSocketDebuggerUrl"].split(f":{port}", 1)[1], port, timeout)
        try:
            wanted = session.send("Runtime.evaluate", expression="1+1")
            return any(m.get("id") == wanted for m in session.messages(timeout))
        finally:
            session.close()
    except (OSError, StopIteration, ValueError, KeyError):
        return False


def where_it_is(page: dict, port: int = PORT, seconds: float = 8.0) -> dict:
    """Stops the JavaScript of a page where it runs and reads the calls it is in: a loop shows as the same functions again and again."""
    try:
        session = Session(page["webSocketDebuggerUrl"].split(f":{port}", 1)[1], port, seconds)
    except (OSError, KeyError) as error:
        return {"page": page.get("title"), "error": f"no connection: {error}"}
    try:
        session.send("Debugger.enable")
        session.send("Debugger.pause")
        for message in session.messages(seconds):
            if message.get("method") == "Debugger.paused":
                frames = [{"function": f.get("functionName"), "url": f.get("url"), "line": f["location"].get("lineNumber"),
                           "column": f["location"].get("columnNumber")} for f in message["params"].get("callFrames", [])[:60]]
                session.send("Debugger.resume")
                return {"page": page.get("title"), "paused": True, "frames": frames}
        return {"page": page.get("title"), "paused": False}
    finally:
        session.close()


def frame(payload: bytes) -> bytes:
    mask = os.urandom(4)
    size = len(payload)
    head = bytes([0x81]) + (bytes([0x80 | size]) if size < 126 else bytes([0x80 | 126]) + struct.pack(">H", size))
    return head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload))


def split(buffer: bytes) -> tuple[list[str], bytes]:
    """The complete text messages at the start of what was received, and what is left (frames of the server are not masked)."""
    texts = []
    while len(buffer) >= 2:
        size, start = buffer[1] & 0x7F, 2
        if size == 126:
            if len(buffer) < 4:
                break
            size, start = struct.unpack(">H", buffer[2:4])[0], 4
        elif size == 127:
            if len(buffer) < 10:
                break
            size, start = struct.unpack(">Q", buffer[2:10])[0], 10
        if len(buffer) < start + size:
            break
        if buffer[0] & 0x0F == 1:
            texts.append(buffer[start:start + size].decode(errors="replace"))
        buffer = buffer[start + size:]
    return texts, buffer


def messages(buffer: bytes):
    return iter(split(buffer)[0])


def snapshot(folder: Path, name: str, script: Path) -> None:
    target = folder / name
    subprocess.run(["bash", str(script), str(target)], timeout=240, check=False)
    try:
        found = [where_it_is(page) for page in pages() if page.get("type") == "page"]
    except OSError as error:
        found = [{"error": f"the debug port does not answer: {error}"}]
    (target / "js-where.json").write_text(json.dumps(found, indent=1, ensure_ascii=False))


def watch(folder: Path, script: Path, say=print, probe=probe, clock=time.monotonic, sleep=time.sleep, rounds: int | None = None) -> None:
    misses, stuck_since = 0, None
    while rounds is None or rounds > 0:
        rounds = rounds if rounds is None else rounds - 1
        started = clock()
        misses = 0 if probe() else misses + 1
        if misses >= 2 and stuck_since is None:
            stuck_since = clock()
            say("UI is stuck")
            stamp = time.strftime("%Y%m%d-%H%M%S")
            for after in SNAPSHOT_AFTER:
                threading.Timer(after, snapshot, (folder, f"{stamp}-t{after:02d}", script)).start()
        elif misses == 0 and stuck_since is not None:
            say(f"UI answers again after {clock() - stuck_since:.0f} s")
            stuck_since = None
        sleep(max(0.0, PROBE_SECONDS - (clock() - started)))


def record(folder: Path) -> None:
    """The journal in files of an hour; what floods it is left out."""
    process = subprocess.Popen(["journalctl", "-f", "-n", "0", "--no-pager", "-o", "short-precise"], stdout=subprocess.PIPE, text=True,
                               errors="replace")
    current, handle = None, None
    for line in process.stdout:
        if any(noise in line for noise in NOISE):
            continue
        hour = time.strftime("%Y%m%d-%H")
        if hour != current:
            if handle:
                handle.close()
            current, handle = hour, open(folder / f"journal-{hour}.log", "a", buffering=1)
            for old in folder.glob("journal-*.log"):
                if time.time() - old.stat().st_mtime > KEEP_HOURS * 3600:
                    old.unlink()
        handle.write(line)


def main() -> None:
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else "/var/log/hix-diag")
    folder.mkdir(parents=True, exist_ok=True)
    script = Path(__file__).with_name("incident.sh")
    threading.Thread(target=record, args=(folder,), daemon=True).start()
    print(f"watching Steam's UI; evidence goes to {folder}", flush=True)
    watch(folder, script, say=lambda text: print(time.strftime("%T"), text, flush=True))


if __name__ == "__main__":
    main()
