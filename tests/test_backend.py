"""Backend regression tests for the public-host safeguards.

Run with: python -m unittest discover -s tests -v
"""

from __future__ import annotations

import io
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import threading
import unittest
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_DATA_DIR = Path(tempfile.mkdtemp(prefix="scholarscroll-tests-"))
os.environ["SCHOLARSCROLL_DATA_DIR"] = str(_DATA_DIR)
os.environ["SCHOLARSCROLL_OWNER_EMAIL"] = "owner@scholarscroll.local"
os.environ["SCHOLARSCROLL_OWNER_PASSWORD"] = "TestOwnerPassword#2026"
os.environ["SCHOLARSCROLL_SEED_DEMO"] = "0"
os.environ.pop("SCHOLARSCROLL_OTP_ECHO", None)
os.environ.pop("SCHOLARSCROLL_LIBRARIAN_INVITE_CODE", None)

sys.path.insert(0, str(ROOT / "server"))

import app  # noqa: E402
import wsgi  # noqa: E402

OWNER = ("owner@scholarscroll.local", "TestOwnerPassword#2026")


def call(method: str, path: str, body: dict | None = None, token: str | None = None):
    raw = b"" if body is None else json.dumps(body).encode("utf-8")
    environ = {
        "REQUEST_METHOD": method,
        "PATH_INFO": path,
        "QUERY_STRING": "",
        "SERVER_NAME": "testserver",
        "SERVER_PORT": "80",
        "REMOTE_ADDR": "127.0.0.1",
        "wsgi.url_scheme": "http",
        "wsgi.input": io.BytesIO(raw),
        "CONTENT_LENGTH": str(len(raw)),
        "CONTENT_TYPE": "application/json",
    }
    if token:
        environ["HTTP_AUTHORIZATION"] = f"Bearer {token}"
    captured: dict = {}

    def start_response(status, headers, exc_info=None):
        captured["status"] = int(status.split()[0])
        captured["headers"] = dict(headers)
        return lambda data: None

    payload = b"".join(wsgi.application(environ, start_response))
    try:
        parsed = json.loads(payload.decode("utf-8") or "{}")
    except (UnicodeDecodeError, json.JSONDecodeError):
        parsed = payload
    return captured["status"], parsed, captured.get("headers", {})


def register(name: str, email: str, role: str = "student", **extra):
    body = {
        "name": name,
        "email": email,
        "password": "reader-pass-2026",
        "role": role,
        "securityQuestion": "What is your favourite book?",
        "securityAnswer": "dune",
        "deviceId": f"device-{email}",
        "deviceLabel": "Test browser",
    }
    body.update(extra)
    return call("POST", "/api/auth/register", body)


def login(email: str, password: str):
    return call(
        "POST",
        "/api/auth/login",
        {"email": email, "password": password, "deviceId": f"login-{email}", "deviceLabel": "Test browser"},
    )


class PublicHostSafeguards(unittest.TestCase):
    def test_health_is_public(self):
        status, payload, headers = call("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(payload["ok"])
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), "*")

    def test_owner_vault_and_student_guard(self):
        status, payload, _ = login(*OWNER)
        self.assertEqual(status, 200)
        self.assertEqual(payload["user"]["role"], "admin")
        self.assertTrue(payload["user"]["owner"])
        owner_token = payload["token"]

        status, payload, _ = register("Guard Student", "guard@example.com")
        self.assertEqual(status, 201)
        self.assertEqual(payload["user"]["role"], "student")
        self.assertFalse(payload["user"]["owner"])
        student_token = payload["token"]

        status, payload, _ = call("GET", "/api/owner/overview", token=student_token)
        self.assertEqual(status, 403)
        self.assertEqual(payload["code"], "owner_required")

        status, payload, _ = call("GET", "/api/owner/overview", token=owner_token)
        self.assertEqual(status, 200)
        self.assertGreaterEqual(payload["counts"]["users"], 2)

    def test_public_host_refuses_self_signup_as_librarian(self):
        status, payload, _ = register("Anonymous Librarian", "librarian@example.com", role="admin")
        self.assertEqual(status, 403)
        self.assertEqual(payload["code"], "librarian_signup_disabled")

    def test_invite_code_allows_librarian_signup(self):
        app.LIBRARIAN_INVITE_CODE = "STAFF-INVITE-2026"
        try:
            status, payload, _ = register(
                "Invited Librarian", "invited@example.com", role="admin", inviteCode="wrong-code"
            )
            self.assertEqual(status, 403)
            self.assertEqual(payload["code"], "invite_invalid")
            status, payload, _ = register(
                "Invited Librarian", "invited@example.com", role="admin", inviteCode="STAFF-INVITE-2026"
            )
            self.assertEqual(status, 201)
            self.assertEqual(payload["user"]["role"], "admin")
            self.assertFalse(payload["user"]["owner"])
        finally:
            app.LIBRARIAN_INVITE_CODE = ""

    def test_recovery_otp_is_not_returned_on_public_host(self):
        status, _, _ = register("Otp Reader", "otp@example.com")
        self.assertEqual(status, 201)

        status, payload, _ = call("POST", "/api/auth/recovery/otp", {"email": "otp@example.com"})
        self.assertEqual(status, 503)
        self.assertEqual(payload["code"], "otp_unavailable")
        self.assertNotIn("otp", payload)

        # The local demo (SEED_DEMO / SCHOLARSCROLL_OTP_ECHO) keeps showing the
        # code in the response so the offline browser flow still works.
        app.OTP_ECHO = True
        try:
            status, payload, _ = call("POST", "/api/auth/recovery/otp", {"email": "otp@example.com"})
            self.assertEqual(status, 200)
            self.assertRegex(str(payload.get("otp")), r"^\d{6}$")
            code = payload["otp"]
            status, payload, _ = call(
                "POST", "/api/auth/recovery/otp/verify", {"email": "otp@example.com", "otp": code}
            )
            self.assertEqual(status, 200)
            self.assertEqual(payload["user"]["email"], "otp@example.com")
        finally:
            app.OTP_ECHO = False

    def test_login_is_throttled_after_repeated_failures(self):
        email = "throttle-target@example.com"
        for _ in range(app.LOGIN_MAX_FAILURES):
            status, payload, _ = login(email, "not-the-password")
            self.assertEqual(status, 401)
            self.assertEqual(payload["code"], "credentials_invalid")
        status, payload, _ = login(email, "not-the-password")
        self.assertEqual(status, 429)
        self.assertEqual(payload["code"], "login_throttled")

    def test_daily_database_backup_is_consistent_and_rotated(self):
        app.BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        for stale in ("scholarscroll-2000-01-01.sqlite3", "scholarscroll-2000-01-02.sqlite3"):
            (app.BACKUP_DIR / stale).write_bytes(b"old")
        previous_keep = app.BACKUP_KEEP
        app.BACKUP_KEEP = 2
        try:
            target = app.backup_database(force=True)
            self.assertIsNotNone(target)
            self.assertTrue(target.exists())
            self.assertGreater(target.stat().st_size, 0)

            connection = sqlite3.connect(target)
            try:
                emails = [row[0] for row in connection.execute("SELECT email FROM users")]
            finally:
                connection.close()
            self.assertIn(OWNER[0], emails)

            snapshots = sorted(app.BACKUP_DIR.glob("scholarscroll-*.sqlite3"))
            self.assertEqual(len(snapshots), 2)
            self.assertFalse((app.BACKUP_DIR / "scholarscroll-2000-01-01.sqlite3").exists())
        finally:
            app.BACKUP_KEEP = previous_keep


class _MockEmailApiHandler(BaseHTTPRequestHandler):
    def do_POST(self):  # noqa: N802 - http.server naming
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length)
        try:
            body = json.loads(raw.decode("utf-8") or "{}")
        except (UnicodeDecodeError, json.JSONDecodeError):
            body = raw.decode("utf-8", "replace")
        self.server.captured.append({
            "path": self.path,
            "headers": {key.lower(): value for key, value in self.headers.items()},
            "json": body,
        })
        reply = b'{"id":"mock-message"}' if self.server.status_code < 300 else b'{"error":"mock failure"}'
        self.send_response(self.server.status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(reply)))
        self.end_headers()
        self.wfile.write(reply)

    def log_message(self, *args):  # keep test output quiet
        pass


@contextmanager
def mock_email_api(status_code: int = 200):
    server = ThreadingHTTPServer(("127.0.0.1", 0), _MockEmailApiHandler)
    server.captured = []
    server.status_code = status_code
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


class EmailApiDelivery(unittest.TestCase):
    def save_email_config(self):
        return (
            app.EMAIL_API_PROVIDER, app.EMAIL_API_KEY, app.EMAIL_API_URL,
            app.EMAIL_FROM, app.EMAIL_API_PROXY, app.OTP_ECHO,
        )

    def restore_email_config(self, saved):
        (
            app.EMAIL_API_PROVIDER, app.EMAIL_API_KEY, app.EMAIL_API_URL,
            app.EMAIL_FROM, app.EMAIL_API_PROXY, app.OTP_ECHO,
        ) = saved

    def configure(self, server, provider="resend", key="re_test_key"):
        app.EMAIL_API_PROVIDER = provider
        app.EMAIL_API_KEY = key
        app.EMAIL_API_URL = f"http://127.0.0.1:{server.server_address[1]}/send"
        app.EMAIL_FROM = "ScholarScroll <library@example.com>"
        app.EMAIL_API_PROXY = ""
        app.OTP_ECHO = False

    def test_https_email_api_delivers_otp_without_echoing_code(self):
        saved = self.save_email_config()
        with mock_email_api(200) as server:
            try:
                self.configure(server)
                status, _, _ = register("Api Otp", "api-otp@example.com")
                self.assertEqual(status, 201)
                status, payload, _ = call("POST", "/api/auth/recovery/otp", {"email": "api-otp@example.com"})
                self.assertEqual(status, 200, payload)
                self.assertEqual(payload["delivery"], "sent")
                self.assertNotIn("otp", payload)
                self.assertEqual(len(server.captured), 1)
                request = server.captured[0]
                self.assertEqual(request["headers"]["authorization"], "Bearer re_test_key")
                self.assertEqual(request["json"]["to"], ["api-otp@example.com"])
                self.assertEqual(request["json"]["from"], "ScholarScroll <library@example.com>")
                self.assertEqual(request["json"]["subject"], "Your ScholarScroll password recovery code")
                match = re.search(r"\b(\d{6})\b", request["json"]["text"])
                self.assertIsNotNone(match)
                status, payload, _ = call(
                    "POST", "/api/auth/recovery/otp/verify",
                    {"email": "api-otp@example.com", "otp": match.group(1)},
                )
                self.assertEqual(status, 200, payload)
                self.assertEqual(payload["password"], "reader-pass-2026")
            finally:
                self.restore_email_config(saved)

    def test_https_email_api_failure_returns_502_without_leaking_code(self):
        saved = self.save_email_config()
        with mock_email_api(500) as server:
            try:
                self.configure(server)
                status, _, _ = register("Api Fail", "api-fail@example.com")
                self.assertEqual(status, 201)
                status, payload, _ = call("POST", "/api/auth/recovery/otp", {"email": "api-fail@example.com"})
                self.assertEqual(status, 502, payload)
                self.assertEqual(payload["code"], "otp_delivery_failed")
                self.assertNotIn("otp", payload)
                self.assertEqual(len(server.captured), 1)
                # A failed delivery must not consume the send quota or force
                # the reader into a cooldown before they can retry.
                status, payload, _ = call("POST", "/api/auth/recovery/otp", {"email": "api-fail@example.com"})
                self.assertEqual(status, 502, payload)
                self.assertEqual(payload["code"], "otp_delivery_failed")
                self.assertEqual(len(server.captured), 2)
            finally:
                self.restore_email_config(saved)

    def test_provider_payload_shapes(self):
        cases = [
            ("brevo", "api-key", "xkeysib-test", "sender", "textContent"),
            ("mailtrap", "api-token", "mailtrap-test", "from", "text"),
        ]
        for provider, header_name, key, from_field, body_field in cases:
            with self.subTest(provider=provider), mock_email_api(200) as server:
                saved = self.save_email_config()
                try:
                    self.configure(server, provider=provider, key=key)
                    result = app.send_reminder_email("reader@example.com", "Subject", "Body")
                    self.assertEqual(result, "sent")
                    request = server.captured[0]
                    self.assertEqual(request["headers"][header_name], key)
                    self.assertNotIn("authorization", request["headers"])
                    self.assertEqual(request["json"][from_field]["email"], "library@example.com")
                    self.assertEqual(request["json"]["to"], [{"email": "reader@example.com"}])
                    self.assertEqual(request["json"][body_field], "Body")
                finally:
                    self.restore_email_config(saved)

    def test_delivery_falls_back_to_simulated_without_provider(self):
        saved = self.save_email_config()
        saved_smtp = app.SMTP_HOST
        try:
            app.EMAIL_API_PROVIDER = ""
            app.EMAIL_API_KEY = ""
            app.EMAIL_API_URL = ""
            app.EMAIL_API_PROXY = ""
            app.SMTP_HOST = ""
            self.assertEqual(app.email_delivery_mode(), "simulated")
            self.assertEqual(app.send_reminder_email("reader@example.com", "Subject", "Body"), "simulated")
        finally:
            app.SMTP_HOST = saved_smtp
            self.restore_email_config(saved)


def tearDownModule():
    shutil.rmtree(_DATA_DIR, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
