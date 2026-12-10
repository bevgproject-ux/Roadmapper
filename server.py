from argparse import ArgumentParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from mimetypes import guess_type
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
ASSETS = {
    "/assets/": (DIST / "assets", {".js", ".css"}),
    "/design/": (ROOT / "design", {".css", ".svg", ".otf", ".png"}),
}


class RoadmapperHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.serve_file()

    def do_HEAD(self):
        self.serve_file(head_only=True)

    def serve_file(self, head_only=False):
        try:
            path = unquote(urlsplit(self.path).path, errors="strict")
            file = self.find_file(path)
            data = file.read_bytes()
        except (OSError, ValueError):
            self.send_error(404)
            return

        content_type = guess_type(file.name)[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not head_only:
            self.wfile.write(data)

    @staticmethod
    def find_file(path):
        if path in {"/", "/index.html"}:
            return DIST / "index.html"
        for prefix, (directory, extensions) in ASSETS.items():
            if path.startswith(prefix):
                directory = directory.resolve()
                file = (directory / path[len(prefix):]).resolve()
                if directory in file.parents and file.suffix in extensions:
                    return file
        raise FileNotFoundError(path)


if __name__ == "__main__":
    if not (DIST / "index.html").is_file():
        raise SystemExit("Сначала выполни npm run build.")
    parser = ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    port = parser.parse_args().port
    with ThreadingHTTPServer(("127.0.0.1", port), RoadmapperHandler) as server:
        print(f"Roadmapper: http://localhost:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
