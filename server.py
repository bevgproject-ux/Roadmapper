from argparse import ArgumentParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from mimetypes import guess_type
from pathlib import Path
from secrets import token_urlsafe
from shutil import which
from subprocess import DEVNULL, TimeoutExpired, run
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
ASSETS = {
    "/assets/": (DIST / "assets", {".js", ".css"}),
    "/design/": (ROOT / "design", {".css", ".svg", ".otf", ".png"}),
}


PDF_PAGES = {}
PDF_SLOT = BoundedSemaphore(1)
CHROME = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


def make_pdf(port, sheet):
    chrome = str(CHROME) if CHROME.is_file() else which("google-chrome") or which("chromium")
    if not chrome:
        raise FileNotFoundError("Chrome")
    # Только локальный Chrome получает временную ссылку на выбранный лист.
    path = "/pdf-preview/" + token_urlsafe(32)
    PDF_PAGES[path] = (
        b'<!doctype html><html lang="ru"><head><meta charset="utf-8">'
        b'<link rel="stylesheet" href="/design/style.css"></head>'
        b'<body><div id="print-root">' + sheet + b'</div></body></html>'
    )
    try:
        with TemporaryDirectory(prefix="roadmap-") as directory:
            output = Path(directory) / "map.pdf"
            result = run([
                chrome, "--headless", "--no-first-run", "--disable-background-networking",
                "--no-pdf-header-footer", "--disable-extensions",
                f"--user-data-dir={directory}/profile", f"--print-to-pdf={output}",
                f"http://127.0.0.1:{port}{path}",
            ], stdout=DEVNULL, stderr=DEVNULL, timeout=45)
            if result.returncode or not output.is_file():
                raise OSError("PDF generation failed")
            data = output.read_bytes()
            if not data.startswith(b"%PDF-"):
                raise OSError("Invalid PDF")
            return data
    finally:
        PDF_PAGES.pop(path, None)


class RoadmapperHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        page = PDF_PAGES.get(self.path)
        if page is None:
            return self.serve_file()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; style-src 'self' 'unsafe-inline'; "
                         "img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)

    def do_POST(self):
        if self.path != "/api/export-pdf":
            return self.send_error(404)
        port = self.server.server_port
        origins = {f"http://{host}:{port}" for host in ("localhost", "127.0.0.1")}
        if self.headers.get("Origin") not in origins or self.headers.get("X-Roadmap-Export") != "1":
            return self.send_error(403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.send_error(400)
        if not 0 < length <= 16 * 1024 * 1024:
            return self.send_error(413)
        sheet = self.rfile.read(length)
        if not sheet.startswith(b'<div class="print-sheet"') or b"<meta" in sheet.lower():
            return self.send_error(400)
        try:
            with PDF_SLOT:
                data = make_pdf(port, sheet)
        except FileNotFoundError:
            return self.send_error(503)
        except (OSError, TimeoutExpired):
            return self.send_error(500)
        self.send_response(200)
        self.send_header("Content-Type", "application/pdf")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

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
