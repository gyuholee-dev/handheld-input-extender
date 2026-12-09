# SPDX-License-Identifier: GPL-3.0-only
import json
import struct
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import watch  # noqa: E402


def test_messages_are_read_from_server_frames():
    text = json.dumps({"id": 1}).encode()
    data = bytes([0x81, len(text)]) + text
    assert list(watch.messages(data[:5])) == []
    assert [json.loads(m)["id"] for m in watch.messages(data + data[:3])] == [1]


def test_client_frame_is_masked_and_sized():
    out = watch.frame(b"x" * 200)
    assert out[0] == 0x81 and out[1] == 0x80 | 126 and struct.unpack(">H", out[2:4])[0] == 200 and len(out) == 4 + 4 + 200


def test_probe_is_false_when_nothing_listens():
    assert watch.probe(port=9, timeout=0.5) is False


def test_probe_is_false_when_the_page_does_not_answer():
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            port = self.server.server_address[1]
            body = json.dumps([{"title": "SharedJSContext", "webSocketDebuggerUrl": f"ws://127.0.0.1:{port}/devtools/page/x"}]).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    assert watch.probe(port=server.server_address[1], timeout=0.6) is False
    server.shutdown()


def test_a_stuck_ui_is_noticed_once_and_its_return_too(tmp_path):
    said, taken = [], []
    answers = iter([True, False, False, False, True])
    watch.snapshot = lambda folder, name, script: taken.append(name)
    watch.SNAPSHOT_AFTER = (0,)
    watch.watch(tmp_path, tmp_path / "x.sh", say=said.append, probe=lambda: next(answers), sleep=lambda s: None, rounds=5)
    import time
    time.sleep(0.2)
    assert said[0] == "UI is stuck" and said[1].startswith("UI answers again") and len(taken) == 1
