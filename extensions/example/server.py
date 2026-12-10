# SPDX-License-Identifier: MIT
"""The smallest extension of Input Extender: a page, and one thing the page and this program tell each other."""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PAGE = Path(__file__).with_name("index.html")
taps = 0


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/":
            return self.send_error(404)
        self.reply("text/html; charset=utf-8", PAGE.read_bytes())

    def do_POST(self):
        global taps
        if self.path != "/tap":
            return self.send_error(404)
        taps += 1
        self.reply("application/json", json.dumps({"taps": taps, "app": os.environ.get("HIX_APP_ID", "")}).encode())

    def reply(self, kind, body):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)      # the system picks a free port
print(f"ready http://127.0.0.1:{server.server_port}/", flush=True)
server.serve_forever()
