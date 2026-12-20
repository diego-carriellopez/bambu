"""bambu app: dashboard and part workshop for the A1, served on the tailnet at :8443/bambu/.

    .venv/bin/python app/server.py --port 8798

Routes (all relative, so it works under any mount path):
    GET  /                     the app (web/)
    GET  api/state             printer profile, parts with their last build, recent builds
    POST api/build             {"name": ..., "params": {...}} -> build record, or 400 with "error"
    GET  files/<name>.<stl|3mf> the last build of a part
"""
import argparse
import json
import mimetypes
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import pipeline  # noqa: E402
import printer  # noqa: E402

WEB = Path(__file__).resolve().parent / "web"
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("model/stl", ".stl")
mimetypes.add_type("model/3mf", ".3mf")


def state():
    parts = []
    for n in pipeline.part_names():
        try:
            parts.append(pipeline.describe(n))
        except Exception as e:  # a part file with a syntax error must not take the dashboard down
            parts.append({"name": n, "title": n, "doc": "", "params": {}, "last_build": None, "error": str(e)})
    return {
        "printer": {
            "name": printer.NAME,
            "build_volume": list(printer.BUILD_VOLUME),
            "nozzle": printer.NOZZLE,
            "layer": printer.LAYER,
            "min_wall": printer.MIN_WALL,
            "clearance": printer.CLEARANCE,
            "materials": list(printer.MATERIALS),
        },
        "parts": parts,
        "history": pipeline.history(),
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "bambu/0.1"

    def log_message(self, fmt, *args):
        pass

    def _send(self, code, body, ctype, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, code=200):
        self._send(code, json.dumps(obj).encode(), "application/json")

    def do_GET(self):
        path = urlparse(self.path).path.lstrip("/")
        # tailscale serve strips the mount path; accept it anyway for direct testing
        if path.startswith("bambu/"):
            path = path[len("bambu/"):]
        if path == "api/state":
            return self._json(state())
        if path.startswith("files/"):
            f = (pipeline.OUT / path[len("files/"):]).resolve()
            if f.parent != pipeline.OUT.resolve() or f.suffix not in (".stl", ".3mf") or not f.is_file():
                return self._json({"error": "not found"}, 404)
            return self._send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0],
                              {"Content-Disposition": f'attachment; filename="{f.name}"'})
        f = (WEB / (path or "index.html")).resolve()
        if not f.is_relative_to(WEB) or not f.is_file():
            return self._json({"error": "not found"}, 404)
        self._send(200, f.read_bytes(), mimetypes.guess_type(f.name)[0] or "application/octet-stream")

    def do_POST(self):
        path = urlparse(self.path).path.lstrip("/").removeprefix("bambu/")
        if path != "api/build":
            return self._json({"error": "not found"}, 404)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            req = json.loads(self.rfile.read(min(n, 65536)) or b"{}")
            rec = pipeline.build(str(req.get("name", "")), req.get("params") or {})
        except (pipeline.BuildError, json.JSONDecodeError) as e:
            return self._json({"error": str(e)}, 400)
        self._json(rec)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8798)
    a = ap.parse_args()
    ThreadingHTTPServer((a.host, a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
