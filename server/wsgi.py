"""WSGI entry point for hosts that run WSGI applications.

The bundled server uses ``ThreadingHTTPServer`` for local development. This
module adapts the same request router to WSGI so a free shared host such as
PythonAnywhere can serve the JSON API without a custom TCP port.

Point the host's WSGI file at ``wsgi.application`` and keep the owner
credentials in the host's environment, not in this repository.
"""

from __future__ import annotations

import io
import os
import sys
from email.message import Message
from http import HTTPStatus
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

# A shared host should start with only the owner account. The published demo
# passwords are useful locally but must not unlock a public deployment.
os.environ.setdefault("SCHOLARSCROLL_SEED_DEMO", "0")
os.environ.setdefault("SCHOLARSCROLL_DATA_DIR", str(HERE / "data"))

if not os.environ.get("SCHOLARSCROLL_OWNER_PASSWORD"):
    raise RuntimeError(
        "Set SCHOLARSCROLL_OWNER_PASSWORD before serving the ScholarScroll WSGI app."
    )

import app  # noqa: E402  (environment must be configured first)

# ``main()`` normally creates the schema; a WSGI host never calls it.
app.init_db()


class _WSGIHandler(app.ApiHandler):
    """Reuse the API router with a WSGI request/response instead of a socket."""

    def __init__(self, environ: dict) -> None:
        # BaseHTTPRequestHandler.__init__ is deliberately not called: it would
        # try to read a socket. Only the attributes the router uses are set.
        self.command = str(environ.get("REQUEST_METHOD") or "GET").upper()
        path = str(environ.get("PATH_INFO") or "/")
        query = str(environ.get("QUERY_STRING") or "")
        self.path = f"{path}?{query}" if query else path

        self.headers = Message()
        for key, value in environ.items():
            if key.startswith("HTTP_"):
                self.headers[key[5:].replace("_", "-")] = str(value)
            elif key in ("CONTENT_TYPE", "CONTENT_LENGTH"):
                self.headers[key.replace("_", "-").title()] = str(value)

        self.rfile = environ["wsgi.input"]
        self.wfile = io.BytesIO()
        self.client_address = (str(environ.get("REMOTE_ADDR") or "0.0.0.0"), 0)
        self._status = 200
        self._headers: list[tuple[str, str]] = []

    # -- BaseHTTPRequestHandler response surface -------------------------
    def send_response(self, code: int, message: str | None = None) -> None:
        self._status = int(code)

    def send_header(self, key: str, value: str) -> None:
        self._headers.append((str(key), str(value)))

    def end_headers(self) -> None:
        return None

    def log_message(self, fmt: str, *args) -> None:  # noqa: A003 - stdlib shape
        return None

    def log_date_time_string(self) -> str:
        return ""

    # -- WSGI response ----------------------------------------------------
    def response(self) -> tuple[str, list[tuple[str, str]], bytes]:
        try:
            phrase = HTTPStatus(self._status).phrase
        except ValueError:
            phrase = "Unknown"
        return f"{self._status} {phrase}", self._headers, self.wfile.getvalue()


def application(environ, start_response):
    handler = _WSGIHandler(environ)
    try:
        if handler.command == "OPTIONS":
            handler.do_OPTIONS()
        elif handler.command in ("GET", "POST", "DELETE", "HEAD"):
            handler.route(handler.command)
        else:
            handler.send_json(
                405,
                {"error": "Method not allowed.", "code": "method_not_allowed"},
            )
    except Exception as error:  # pragma: no cover - defensive
        handler.send_json(500, {"error": f"Server error: {error}", "code": "server_error"})
    status, headers, body = handler.response()
    start_response(status, headers)
    return [body]
