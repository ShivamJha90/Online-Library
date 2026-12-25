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
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_DATA_DIR = Path(tempfile.mkdtemp(prefix="scholarscroll-tests-"))
os.environ["SCHOLARSCROLL_DATA_DIR"] = str(_DATA_DIR)
os.environ["SCHOLARSCROLL_OWNER_EMAIL"] = "owner@scholarscroll"
os.environ["SCHOLARSCROLL_OWNER_PASSWORD"] = "TestOwnerPassword#2026"
os.environ["SCHOLARSCROLL_SEED_DEMO"] = "0"
os.environ.pop("SCHOLARSCROLL_OTP_ECHO", None)
os.environ.pop("SCHOLARSCROLL_LIBRARIAN_INVITE_CODE", None)

sys.path.insert(0, str(ROOT / "server"))

import app  # noqa: E402
import wsgi  # noqa: E402

OWNER = ("owner@scholarscroll", "TestOwnerPassword#2026")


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
            self.assertEqual(status, 400)
            self.assertEqual(payload["code"], "library_type_invalid")
            status, payload, _ = register(
                "Invited Librarian", "invited@example.com", role="admin", inviteCode="STAFF-INVITE-2026",
                libraryType="College library", libraryName="North Campus Library", libraryCode="north-01",
                libraryContact="desk@example.com", libraryLocation="North Block",
            )
            self.assertEqual(status, 201)
            self.assertEqual(payload["user"]["role"], "admin")
            self.assertFalse(payload["user"]["owner"])
            self.assertEqual(payload["user"]["libraryType"], "college")
            self.assertEqual(payload["user"]["libraryName"], "North Campus Library")
            self.assertEqual(payload["user"]["libraryCode"], "NORTH-01")
            self.assertEqual(payload["user"]["libraryContact"], "desk@example.com")
            self.assertEqual(payload["user"]["libraryLocation"], "North Block")
        finally:
            app.LIBRARIAN_INVITE_CODE = ""

    def test_librarian_library_profile_validation_and_update(self):
        app.LIBRARIAN_INVITE_CODE = "STAFF-INVITE-2026"
        try:
            valid = {
                "libraryType": "school",
                "libraryName": "Riverside School Library",
                "libraryCode": "river-02",
                "libraryContact": "+91 99999 00000",
                "libraryLocation": "East Wing",
            }
            status, payload, _ = register(
                "Profile Librarian", "profile-librarian@example.com", role="admin",
                inviteCode="STAFF-INVITE-2026", **valid,
            )
            self.assertEqual(status, 201, payload)
            self.assertEqual(payload["user"]["libraryType"], "school")
            self.assertEqual(payload["user"]["libraryCode"], "RIVER-02")
            token = payload["token"]

            update = {
                "libraryType": "public",
                "libraryName": "Central City Library",
                "libraryCode": "city-03",
                "libraryContact": "help@citylibrary.example",
                "libraryLocation": "Central Square",
            }
            status, payload, _ = call("POST", "/api/me/library", update, token=token)
            self.assertEqual(status, 200, payload)
            self.assertEqual(payload["user"]["libraryType"], "public")
            self.assertEqual(payload["user"]["libraryName"], "Central City Library")
            self.assertEqual(payload["user"]["libraryCode"], "CITY-03")
            self.assertEqual(payload["user"]["libraryContact"], "help@citylibrary.example")
            self.assertEqual(payload["user"]["libraryLocation"], "Central Square")

            status, payload, _ = call("GET", "/api/me", token=token)
            self.assertEqual(status, 200, payload)
            self.assertEqual(payload["user"]["libraryType"], "public")
            self.assertEqual(payload["user"]["libraryName"], "Central City Library")
            self.assertEqual(payload["user"]["libraryCode"], "CITY-03")

            invalid_updates = [
                ("library_type_invalid", {**update, "libraryType": "museum"}),
                ("library_name_invalid", {**update, "libraryName": ""}),
                ("library_code_invalid", {**update, "libraryCode": "!"}),
                ("library_contact_invalid", {**update, "libraryContact": "not-an-email@"}),
            ]
            for expected_code, body in invalid_updates:
                status, payload, _ = call("POST", "/api/me/library", body, token=token)
                self.assertEqual(status, 400, (expected_code, payload))
                self.assertEqual(payload["code"], expected_code)

            status, payload, _ = register("Profile Student", "profile-student@example.com")
            self.assertEqual(status, 201, payload)
            student_token = payload["token"]
            status, payload, _ = call("POST", "/api/me/library", update, token=student_token)
            self.assertEqual(status, 403, payload)
            self.assertEqual(payload["code"], "admin_required")
        finally:
            app.LIBRARIAN_INVITE_CODE = ""

    def test_owner_library_visibility_and_silent_review(self):
        status, owner_payload, _ = login(*OWNER)
        self.assertEqual(status, 200, owner_payload)
        owner_token = owner_payload["token"]
        owner_id = owner_payload["user"]["id"]
        self.assertTrue(owner_payload["user"]["libraryType"])
        self.assertTrue(owner_payload["user"]["libraryName"])
        self.assertTrue(owner_payload["user"]["libraryCode"])

        app.LIBRARIAN_INVITE_CODE = "STAFF-INVITE-2026"
        try:
            status, librarian_payload, _ = register(
                "Visible Librarian", "visible-librarian@example.com", role="admin",
                inviteCode="STAFF-INVITE-2026", libraryType="private",
                libraryName="Archive Room", libraryCode="archive-04",
                libraryContact="archive@example.com", libraryLocation="Basement",
            )
            self.assertEqual(status, 201, librarian_payload)
            librarian_id = librarian_payload["user"]["id"]
        finally:
            app.LIBRARIAN_INVITE_CODE = ""

        status, overview, _ = call("GET", "/api/owner/overview", token=owner_token)
        self.assertEqual(status, 200, overview)
        self.assertGreaterEqual(overview["counts"]["librarians"], 2)
        self.assertGreaterEqual(overview["counts"]["libraryProfiles"], 2)
        library = next(item for item in overview["libraries"] if item["userId"] == librarian_id)
        self.assertEqual(library["libraryType"], "private")
        self.assertEqual(library["libraryName"], "Archive Room")
        self.assertEqual(library["libraryCode"], "ARCHIVE-04")
        self.assertEqual(library["libraryContact"], "archive@example.com")
        self.assertEqual(library["libraryLocation"], "Basement")
        self.assertTrue(library["profileComplete"])

        status, users_payload, _ = call("GET", "/api/owner/users", token=owner_token)
        self.assertEqual(status, 200, users_payload)
        listed = next(item for item in users_payload["users"] if item["id"] == librarian_id)
        self.assertEqual(listed["libraryType"], "private")
        self.assertEqual(listed["libraryName"], "Archive Room")

        status, record_payload, _ = call("GET", f"/api/owner/users/{librarian_id}", token=owner_token)
        self.assertEqual(status, 200, record_payload)
        self.assertEqual(record_payload["record"]["user"]["libraryCode"], "ARCHIVE-04")

        status, export_payload, _ = call("GET", "/api/owner/export", token=owner_token)
        self.assertEqual(status, 200, export_payload)
        self.assertTrue(any(item["userId"] == librarian_id for item in export_payload["libraries"]))

        before = overview["counts"]
        blocked_writes = [
            ("/api/premium/purchase", {"planId": "monthly"}),
            ("/api/vouchers/issue", {"certificateId": "certificate-owner-review"}),
            ("/api/academic/join", {"libraryCode": "SC-ACAD"}),
            ("/api/academic/loans", {"bookKey": "owner-review-printable", "format": "digital"}),
        ]
        for path, body in blocked_writes:
            status, payload, _ = call("POST", path, body, token=owner_token)
            self.assertEqual(status, 403, (path, payload))
            self.assertEqual(payload["code"], "owner_review_read_only")

        status, payload, _ = call(
            "POST", "/api/me/data", {"data": {"readingActivity": {"trace": {"pages": [1]}}}},
            token=owner_token,
        )
        self.assertEqual(status, 200, payload)
        self.assertTrue(payload.get("reviewOnly"))
        status, stored, _ = call("GET", "/api/me/data", token=owner_token)
        self.assertEqual(status, 200, stored)
        self.assertIsNone(stored.get("data"))

        status, published, _ = call(
            "POST", "/api/academic/books",
            {
                "book": {
                    "key": "owner-review-printable",
                    "title": "Owner Review Printable",
                    "author": "Test Author",
                    "format": "digital",
                    "digitalUrl": "assets/library/owner-review.pdf",
                    "libraryCode": "SC-ACAD",
                }
            },
            token=owner_token,
        )
        self.assertEqual(status, 201, published)
        try:
            status, guest_state, _ = call("GET", "/api/academic/state")
            self.assertEqual(status, 200, guest_state)
            guest_book = next(item for item in guest_state["books"] if item["key"] == "owner-review-printable")
            self.assertEqual(guest_book.get("digitalUrl", ""), "")

            status, owner_state, _ = call("GET", "/api/academic/state", token=owner_token)
            self.assertEqual(status, 200, owner_state)
            owner_book = next(item for item in owner_state["books"] if item["key"] == "owner-review-printable")
            self.assertEqual(owner_book["digitalUrl"], "assets/library/owner-review.pdf")

            status, after, _ = call("GET", "/api/owner/overview", token=owner_token)
            self.assertEqual(status, 200, after)
            for key in ("orders", "vouchers", "academicMembers", "academicLoans", "readerSnapshots"):
                self.assertEqual(after["counts"][key], before[key], key)
            status, stored_after, _ = call("GET", "/api/me/data", token=owner_token)
            self.assertIsNone(stored_after.get("data"))
            connection = app.connect()
            try:
                self.assertEqual(
                    connection.execute("SELECT COUNT(*) AS total FROM academic_loans WHERE user_id = ?", (owner_id,)).fetchone()["total"],
                    0,
                )
                self.assertEqual(
                    connection.execute("SELECT COUNT(*) AS total FROM academic_members WHERE user_id = ?", (owner_id,)).fetchone()["total"],
                    0,
                )
            finally:
                connection.close()
        finally:
            call("DELETE", "/api/academic/books/owner-review-printable", token=owner_token)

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


class PremiumPlans(unittest.TestCase):
    def register_student(self, name: str, email: str) -> str:
        status, payload, _ = register(name, email)
        self.assertEqual(status, 201, payload)
        return payload["token"]

    def quote(self, token: str, plan_id: str, book_key: str | None = None, voucher: str | None = None):
        body = {"planId": plan_id}
        if book_key is not None:
            body["bookKey"] = book_key
        if voucher is not None:
            body["voucherCode"] = voucher
        return call("POST", "/api/premium/quote", body, token=token)

    def purchase(self, token: str, plan_id: str, book_key: str | None = None, voucher: str | None = None):
        body = {"planId": plan_id}
        if book_key is not None:
            body["bookKey"] = book_key
        if voucher is not None:
            body["voucherCode"] = voucher
        return call("POST", "/api/premium/purchase", body, token=token)

    def days_from_now(self, value: str) -> float:
        expires = app.parse_iso(value)
        self.assertIsNotNone(expires)
        return (expires - app.utc_now()).total_seconds() / 86400

    def test_plan_catalogue_and_quote_prices(self):
        self.assertEqual(set(app.PLANS), {"single", "monthly", "yearly"})
        self.assertEqual(
            [(plan["price"], plan["scope"], plan["durationDays"]) for plan in app.PLANS.values()],
            [(50, "book", 14), (150, "all", 30), (1000, "all", 365)],
        )
        token = self.register_student("Plan Quote", "plan-quote@example.com")

        status, payload, _ = self.quote(token, "single")
        self.assertEqual(status, 400)
        self.assertEqual(payload["code"], "book_missing")

        status, payload, _ = self.quote(token, "single", "premium-meditations")
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["listPrice"], 50)
        self.assertEqual(payload["total"], 50)
        self.assertEqual(payload["plan"]["id"], "single")
        self.assertEqual(payload["plan"]["durationDays"], 14)
        self.assertEqual(payload["plan"]["scope"], "book")

        status, payload, _ = self.quote(token, "monthly")
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["listPrice"], 150)
        self.assertEqual(payload["total"], 150)
        self.assertEqual(payload["plan"]["durationDays"], 30)
        self.assertEqual(payload["plan"]["scope"], "all")

        status, payload, _ = self.quote(token, "yearly")
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["listPrice"], 1000)
        self.assertEqual(payload["total"], 1000)
        self.assertEqual(payload["plan"]["durationDays"], 365)
        self.assertEqual(payload["plan"]["scope"], "all")

        status, payload, _ = self.quote(token, "lifetime")
        self.assertEqual(status, 400)
        self.assertEqual(payload["code"], "plan_invalid")

    def test_single_book_pass_lasts_two_weeks_and_blocks_same_book_until_expiry(self):
        token = self.register_student("Book Pass", "book-pass@example.com")
        status, payload, _ = self.purchase(token, "single", "premium-meditations")
        self.assertEqual(status, 201, payload)
        self.assertEqual(payload["order"]["planId"], "single")
        self.assertEqual(payload["order"]["amount"], 50)
        record = payload["entitlements"]["books"]["premium-meditations"]
        self.assertFalse(record["lifetime"])
        self.assertAlmostEqual(self.days_from_now(record["expiresAt"]), 14, delta=0.1)
        self.assertNotIn("premium-walden", payload["entitlements"]["books"])

        status, payload, _ = self.quote(token, "single", "premium-meditations")
        self.assertEqual(status, 409, payload)
        self.assertEqual(payload["code"], "book_pass_active")

        status, payload, _ = self.purchase(token, "single", "premium-meditations")
        self.assertEqual(status, 409, payload)
        self.assertEqual(payload["code"], "book_pass_active")

        # A different title still needs its own pass; the active pass belongs
        # only to the title it was bought for.
        status, payload, _ = self.purchase(token, "single", "premium-walden")
        self.assertEqual(status, 201, payload)
        self.assertAlmostEqual(
            self.days_from_now(payload["entitlements"]["books"]["premium-walden"]["expiresAt"]),
            14,
            delta=0.1,
        )

    def test_complete_premium_month_and_year_block_any_other_plan(self):
        token = self.register_student("Complete Active", "complete-active@example.com")
        status, payload, _ = self.purchase(token, "monthly")
        self.assertEqual(status, 201, payload)
        self.assertEqual(payload["order"]["planId"], "monthly")
        self.assertEqual(payload["order"]["amount"], 150)
        self.assertFalse(payload["entitlements"]["lifetimeAll"])
        self.assertAlmostEqual(self.days_from_now(payload["entitlements"]["monthlyUntil"]), 30, delta=0.1)

        for plan_id, book_key in (
            ("monthly", None),
            ("yearly", None),
            ("single", "premium-meditations"),
        ):
            status, payload, _ = self.quote(token, plan_id, book_key)
            self.assertEqual(status, 409, (plan_id, payload))
            self.assertEqual(payload["code"], "access_active")
            status, payload, _ = self.purchase(token, plan_id, book_key)
            self.assertEqual(status, 409, (plan_id, payload))
            self.assertEqual(payload["code"], "access_active")

    def test_expired_entitlements_are_ignored_and_renew_from_now(self):
        token = self.register_student("Renew Pass", "renew-pass@example.com")
        status, payload, _ = self.purchase(token, "monthly")
        self.assertEqual(status, 201, payload)
        user_id = payload["user"]["id"]
        status, payload, _ = self.purchase(token, "single", "premium-walden")
        self.assertEqual(status, 409, payload)

        past = app.iso(app.utc_now() - timedelta(days=1))
        conn = app.connect()
        try:
            conn.execute("UPDATE entitlements SET monthly_until = ? WHERE user_id = ?", (past, user_id))
            conn.commit()
        finally:
            conn.close()

        status, payload, _ = call("GET", "/api/premium/entitlements", token=token)
        self.assertEqual(status, 200, payload)
        self.assertFalse(payload["entitlements"]["lifetimeAll"])

        status, payload, _ = self.purchase(token, "single", "premium-walden")
        self.assertEqual(status, 201, payload)
        record = payload["entitlements"]["books"]["premium-walden"]
        self.assertAlmostEqual(self.days_from_now(record["expiresAt"]), 14, delta=0.1)

        conn = app.connect()
        try:
            conn.execute(
                "UPDATE book_entitlements SET expires_at = ? WHERE user_id = ? AND book_key = ?",
                (past, user_id, "premium-walden"),
            )
            conn.commit()
        finally:
            conn.close()

        status, payload, _ = call("GET", "/api/premium/entitlements", token=token)
        self.assertEqual(status, 200, payload)
        self.assertNotIn("premium-walden", payload["entitlements"]["books"])

        status, payload, _ = self.purchase(token, "monthly")
        self.assertEqual(status, 201, payload)
        self.assertAlmostEqual(self.days_from_now(payload["entitlements"]["monthlyUntil"]), 30, delta=0.1)

        status, payload, _ = self.purchase(token, "single", "premium-walden")
        self.assertEqual(status, 409, payload)
        self.assertEqual(payload["code"], "access_active")

    def test_legacy_lifetime_access_is_preserved_and_blocks_repurchase(self):
        status, payload, _ = register("Legacy All", "legacy-all@example.com")
        self.assertEqual(status, 201, payload)
        token = payload["token"]
        user_id = payload["user"]["id"]
        conn = app.connect()
        try:
            conn.execute("UPDATE entitlements SET lifetime_all = 1 WHERE user_id = ?", (user_id,))
            conn.commit()
        finally:
            conn.close()

        status, payload, _ = call("GET", "/api/premium/entitlements", token=token)
        self.assertEqual(status, 200, payload)
        self.assertTrue(payload["entitlements"]["lifetimeAll"])
        status, payload, _ = self.quote(token, "monthly")
        self.assertEqual(status, 409)
        self.assertEqual(payload["code"], "already_owned")
        status, payload, _ = self.purchase(token, "single", "premium-meditations")
        self.assertEqual(status, 409)
        self.assertEqual(payload["code"], "already_owned")

        status, payload, _ = register("Legacy Book", "legacy-book@example.com")
        self.assertEqual(status, 201, payload)
        legacy_token = payload["token"]
        legacy_id = payload["user"]["id"]
        conn = app.connect()
        try:
            conn.execute(
                "INSERT INTO book_entitlements (user_id, book_key, purchased_at, price_paid, expires_at) "
                "VALUES (?, ?, ?, ?, NULL)",
                (legacy_id, "premium-walden", app.iso(), 150),
            )
            conn.commit()
        finally:
            conn.close()
        status, payload, _ = call("GET", "/api/premium/entitlements", token=legacy_token)
        self.assertEqual(status, 200, payload)
        self.assertTrue(payload["entitlements"]["books"]["premium-walden"]["lifetime"])
        status, payload, _ = self.quote(legacy_token, "single", "premium-walden")
        self.assertEqual(status, 409)
        self.assertEqual(payload["code"], "already_owned")
        status, payload, _ = self.quote(legacy_token, "monthly")
        self.assertEqual(status, 200, payload)

    def test_voucher_applies_to_new_plan_prices_once(self):
        token = self.register_student("Voucher Plan", "voucher-plan@example.com")
        status, payload, _ = call(
            "POST", "/api/vouchers/issue", {"certificateId": "certificate-plan-pricing-test"}, token=token
        )
        self.assertEqual(status, 201, payload)
        voucher = payload["voucher"]
        code = voucher["code"]
        percent = voucher["discountPercent"]

        status, payload, _ = self.quote(token, "monthly", voucher=code)
        self.assertEqual(status, 200, payload)
        expected_total = max(0, round(150 * (100 - percent) / 100))
        self.assertEqual(payload["listPrice"], 150)
        self.assertEqual(payload["percent"], percent)
        self.assertEqual(payload["total"], expected_total)

        status, payload, _ = self.purchase(token, "monthly", voucher=code)
        self.assertEqual(status, 201, payload)
        self.assertEqual(payload["order"]["amount"], expected_total)
        self.assertEqual(payload["order"]["voucherCode"], code)
        user_id = payload["user"]["id"]
        redeemed = next(item for item in payload["vouchers"] if item["code"] == code)
        self.assertIsNotNone(redeemed["redeemedAt"])
        self.assertEqual(redeemed["planId"], "monthly")

        # Complete Premium is still active, so another plan is blocked before
        # the spent voucher would even be considered.
        status, payload, _ = self.purchase(token, "single", "premium-meditations", voucher=code)
        self.assertEqual(status, 409)
        self.assertEqual(payload["code"], "access_active")

        # Once the plan expires the same spent voucher cannot be used again.
        conn = app.connect()
        try:
            conn.execute(
                "UPDATE entitlements SET monthly_until = ? WHERE user_id = ?",
                (app.iso(app.utc_now() - timedelta(days=1)), user_id),
            )
            conn.commit()
        finally:
            conn.close()
        status, payload, _ = self.purchase(token, "single", "premium-meditations", voucher=code)
        self.assertEqual(status, 400)
        self.assertEqual(payload["code"], "voucher_used")

    def test_voucher_percent_card_is_5_to_30_and_legacy_rows_normalize(self):
        self.assertEqual(app.VOUCHER_PERCENTS, [5, 10, 15, 20, 25, 30])
        token = self.register_student("Voucher Card", "voucher-card@example.com")
        status, payload, _ = call(
            "POST", "/api/vouchers/issue", {"certificateId": "certificate-card-test"}, token=token
        )
        self.assertEqual(status, 201, payload)
        voucher = payload["voucher"]
        self.assertIn(voucher["discountPercent"], app.VOUCHER_PERCENTS)

        conn = app.connect()
        try:
            conn.execute(
                "UPDATE vouchers SET discount_percent = 40 WHERE code = ?", (voucher["code"],)
            )
            conn.commit()
        finally:
            conn.close()

        app.init_db()
        conn = app.connect()
        try:
            row = conn.execute(
                "SELECT discount_percent FROM vouchers WHERE code = ?", (voucher["code"],)
            ).fetchone()
        finally:
            conn.close()
        expected = app.normalize_voucher_percent(40, "certificate-card-test")
        self.assertIn(expected, app.VOUCHER_PERCENTS)
        self.assertEqual(row["discount_percent"], expected)

        status, payload, _ = call(
            "POST", "/api/vouchers/validate", {"code": voucher["code"]}, token=token
        )
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["discountPercent"], expected)
        status, payload, _ = self.quote(token, "yearly", voucher=voucher["code"])
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["percent"], expected)
        self.assertEqual(payload["total"], round(1000 * (100 - expected) / 100))

        # Even a 5% voucher (lowest card value) is honoured for a single pass.
        conn = app.connect()
        try:
            conn.execute(
                "UPDATE vouchers SET discount_percent = 5 WHERE code = ?", (voucher["code"],)
            )
            conn.commit()
        finally:
            conn.close()
        status, payload, _ = self.quote(token, "single", "premium-meditations", voucher=voucher["code"])
        self.assertEqual(status, 200, payload)
        self.assertEqual(payload["percent"], 5)
        self.assertEqual(payload["total"], 48)

    def test_multiple_vouchers_are_rejected_on_every_voucher_endpoint(self):
        token = self.register_student("Voucher Stack", "voucher-stack@example.com")
        codes = []
        for index in range(2):
            status, payload, _ = call(
                "POST",
                "/api/vouchers/issue",
                {"certificateId": f"certificate-stack-{index}"},
                token=token,
            )
            self.assertEqual(status, 201, payload)
            codes.append(payload["voucher"]["code"])

        bodies = [
            {"planId": "monthly", "voucherCode": codes},
            {"planId": "monthly", "voucherCode": ",".join(codes)},
            {"planId": "monthly", "voucherCode": " ".join(codes)},
            {"planId": "monthly", "voucherCode": codes[0], "voucherCodes": [codes[1]]},
            {"planId": "monthly", "voucherCodes": [codes[0], codes[1]]},
            {"planId": "monthly", "vouchers": codes},
        ]
        for body in bodies:
            status, payload, _ = call("POST", "/api/premium/quote", body, token=token)
            self.assertEqual(status, 400, (body, payload))
            self.assertEqual(payload["code"], "voucher_multiple", body)
            status, payload, _ = call("POST", "/api/premium/purchase", body, token=token)
            self.assertEqual(status, 400, (body, payload))
            self.assertEqual(payload["code"], "voucher_multiple", body)

        for body in (
            {"code": codes},
            {"code": ",".join(codes)},
            {"code": codes[0], "voucherCode": codes[1]},
        ):
            status, payload, _ = call("POST", "/api/vouchers/validate", body, token=token)
            self.assertEqual(status, 400, (body, payload))
            self.assertEqual(payload["code"], "voucher_multiple", body)

        # Nothing was redeemed by the rejected attempts.
        status, payload, _ = call("GET", "/api/vouchers", token=token)
        self.assertEqual(status, 200, payload)
        self.assertTrue(all(item["redeemedAt"] is None for item in payload["vouchers"]))

    def test_voucher_lockout_on_yearly_plan_until_expiry_then_new_voucher(self):
        token = self.register_student("Yearly Lock", "yearly-lock@example.com")
        vouchers = []
        for index in range(2):
            status, payload, _ = call(
                "POST",
                "/api/vouchers/issue",
                {"certificateId": f"certificate-yearly-lock-{index}"},
                token=token,
            )
            self.assertEqual(status, 201, payload)
            vouchers.append(payload["voucher"])

        first, second = vouchers
        status, quote, _ = self.quote(token, "yearly", voucher=first["code"])
        self.assertEqual(status, 200, quote)
        status, payload, _ = self.purchase(token, "yearly", voucher=first["code"])
        self.assertEqual(status, 201, payload)
        self.assertEqual(payload["order"]["amount"], quote["total"])
        self.assertAlmostEqual(self.days_from_now(payload["entitlements"]["monthlyUntil"]), 365, delta=0.1)
        user_id = payload["user"]["id"]

        # During the yearly validity window, no plan or voucher can be stacked.
        for plan_id, book_key in (("yearly", None), ("monthly", None), ("single", "premium-walden")):
            for voucher in (None, second["code"]):
                status, payload, _ = self.quote(token, plan_id, book_key, voucher=voucher)
                self.assertEqual(status, 409, (plan_id, voucher, payload))
                self.assertEqual(payload["code"], "access_active")
                status, payload, _ = self.purchase(token, plan_id, book_key, voucher=voucher)
                self.assertEqual(status, 409, (plan_id, voucher, payload))
                self.assertEqual(payload["code"], "access_active")

        # The second voucher was not consumed by the blocked attempts.
        status, payload, _ = call("POST", "/api/vouchers/validate", {"code": second["code"]}, token=token)
        self.assertEqual(status, 200, payload)

        past = app.iso(app.utc_now() - timedelta(days=1))
        conn = app.connect()
        try:
            conn.execute("UPDATE entitlements SET monthly_until = ? WHERE user_id = ?", (past, user_id))
            conn.commit()
        finally:
            conn.close()

        status, quote, _ = self.quote(token, "yearly", voucher=second["code"])
        self.assertEqual(status, 200, quote)
        self.assertEqual(quote["percent"], second["discountPercent"])
        status, payload, _ = self.purchase(token, "yearly", voucher=second["code"])
        self.assertEqual(status, 201, payload)
        self.assertEqual(payload["order"]["voucherCode"], second["code"])
        self.assertAlmostEqual(self.days_from_now(payload["entitlements"]["monthlyUntil"]), 365, delta=0.1)

    def test_voucher_lockout_on_single_book_pass_until_expiry(self):
        token = self.register_student("Single Lock", "single-lock@example.com")
        vouchers = []
        for index in range(2):
            status, payload, _ = call(
                "POST",
                "/api/vouchers/issue",
                {"certificateId": f"certificate-single-lock-{index}"},
                token=token,
            )
            self.assertEqual(status, 201, payload)
            vouchers.append(payload["voucher"])

        first, second = vouchers
        status, payload, _ = self.purchase(
            token, "single", "premium-meditations", voucher=first["code"]
        )
        self.assertEqual(status, 201, payload)
        user_id = payload["user"]["id"]

        for voucher in (None, second["code"]):
            status, payload, _ = self.quote(
                token, "single", "premium-meditations", voucher=voucher
            )
            self.assertEqual(status, 409, payload)
            self.assertEqual(payload["code"], "book_pass_active")
            status, payload, _ = self.purchase(
                token, "single", "premium-meditations", voucher=voucher
            )
            self.assertEqual(status, 409, payload)
            self.assertEqual(payload["code"], "book_pass_active")

        past = app.iso(app.utc_now() - timedelta(days=1))
        conn = app.connect()
        try:
            conn.execute(
                "UPDATE book_entitlements SET expires_at = ? WHERE user_id = ? AND book_key = ?",
                (past, user_id, "premium-meditations"),
            )
            conn.commit()
        finally:
            conn.close()

        status, quote, _ = self.quote(
            token, "single", "premium-meditations", voucher=second["code"]
        )
        self.assertEqual(status, 200, quote)
        self.assertEqual(quote["percent"], second["discountPercent"])
        status, payload, _ = self.purchase(
            token, "single", "premium-meditations", voucher=second["code"]
        )
        self.assertEqual(status, 201, payload)
        self.assertEqual(payload["order"]["voucherCode"], second["code"])
        self.assertAlmostEqual(
            self.days_from_now(payload["entitlements"]["books"]["premium-meditations"]["expiresAt"]),
            14,
            delta=0.1,
        )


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
