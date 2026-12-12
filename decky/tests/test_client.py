# SPDX-License-Identifier: GPL-3.0-only
import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "py_modules"))

from hix.client import Client  # noqa: E402


class Daemon(BaseHTTPRequestHandler):
    seen: list = []

    def answer(self):
        length = int(self.headers.get("content-length") or 0)
        body = json.loads(self.rfile.read(length)) if length else None
        Daemon.seen.append((self.command, self.path, body, self.headers["authorization"]))
        refused = self.path == "/api/state/activate"
        self.send_response(409 if refused else 200)
        self.end_headers()
        self.wfile.write(json.dumps({"path": self.path}).encode())

    do_GET = do_POST = do_PUT = do_PATCH = answer

    def log_message(self, *args):
        pass


class ClientTest(unittest.TestCase):
    def setUp(self):
        Daemon.seen = []
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Daemon)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.folder = TemporaryDirectory()
        token = Path(self.folder.name) / "token"
        token.write_text("secret\n")
        self.client = Client(f"http://127.0.0.1:{self.server.server_port}/api", str(token))

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.folder.cleanup()

    def test_requests_carry_the_token(self):
        self.assertEqual(self.client.report_game("10", "Game", ["10"]), {"path": "/api/state/game"})
        self.assertEqual(Daemon.seen[0], ("PUT", "/api/state/game", {"app_id": "10", "name": "Game", "running": ["10"], "own": False}, "Bearer secret"))

    def test_a_refused_change_answers_the_state(self):
        self.assertEqual(self.client.activate("p-1"), {"path": "/api/state"})

    def test_settings_answer_the_state(self):
        self.assertEqual(self.client.update_settings({"haptics": {"enabled": False}}), {"path": "/api/state"})

    def test_follow_says_when_the_daemon_is_gone_and_stops(self):
        heard, stop = [], threading.Event()

        def tell(state):
            heard.append(state)
            stop.set()

        Client("http://127.0.0.1:1/api", self.client.token_file).follow(tell, stop, retry_seconds=0.01)
        self.assertEqual(heard, [None])

    def test_no_daemon_is_none(self):
        self.assertIsNone(Client("http://127.0.0.1:1/api", self.client.token_file).state())
        self.assertIsNone(Client(self.client.url, "/nowhere/token").state())


if __name__ == "__main__":
    unittest.main()
