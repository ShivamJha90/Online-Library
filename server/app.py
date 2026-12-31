#!/usr/bin/env python3
"""
ScholarScroll local backend
===========================

A zero-dependency HTTP API for ScholarScroll, built with Python's standard
library and SQLite. It provides:

* server-side accounts with PBKDF2 password hashing and bearer sessions
* the two-device limit, enforced on the server (the oldest device is evicted)
* paid premium plans, orders and entitlements
* single-use, email-bound certificate discount vouchers
* a cached Hindi catalogue/text proxy for public-domain Archive.org scans
* an academic catalogue, shared circulation policy and loan ledger
* static hosting for the ScholarScroll front end

Run it with:

    python server/app.py

Then open http://127.0.0.1:8000/

The front end also works from the old static server. In that case it probes
this API and falls back to local demo behaviour when the API is unavailable.

Environment variables
---------------------
SCHOLARSCROLL_HOST              bind host (default 127.0.0.1, or 0.0.0.0 when PORT is set)
SCHOLARSCROLL_PORT              bind port (default 8000; a platform PORT variable wins)
SCHOLARSCROLL_DATA_DIR          data directory (default server/data)
SCHOLARSCROLL_DB                SQLite file path (default <data>/scholarscroll.sqlite3)
SCHOLARSCROLL_HINDI_FIXTURES    optional folder of "<key>.txt" fixtures used
                                instead of downloading Hindi texts (tests/offline)
SCHOLARSCROLL_HINDI_CACHE_DAYS  cache lifetime for downloaded texts (default 30)
SCHOLARSCROLL_EMAIL_API_PROVIDER HTTPS email API: resend, brevo, mailtrap or generic
SCHOLARSCROLL_EMAIL_API_KEY    API key for the HTTPS email provider
SCHOLARSCROLL_EMAIL_API_URL    API endpoint override (required for "generic")
SCHOLARSCROLL_EMAIL_FROM       Verified sender (defaults to SCHOLARSCROLL_SMTP_FROM)
SCHOLARSCROLL_EMAIL_API_PROXY  Optional HTTP proxy, e.g. http://proxy.server:3128
                                on PythonAnywhere's free plan (https_proxy also works)
SCHOLARSCROLL_SMTP_HOST         SMTP host for academic reminder email (optional)
SCHOLARSCROLL_SMTP_PORT         SMTP port (default 25; 587 with TLS is common)
SCHOLARSCROLL_SMTP_USER         SMTP username (optional)
SCHOLARSCROLL_SMTP_PASSWORD     SMTP password (optional)
SCHOLARSCROLL_SMTP_FROM         From address (default library@scholarscroll.local)
SCHOLARSCROLL_SMTP_TLS          "0" disables STARTTLS (default on)
"""

from __future__ import annotations

import base64
import hashlib
import json
import mimetypes
import os
import re
import secrets
import smtplib
import sqlite3
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import parseaddr
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_NAME = "ScholarScroll"
API_VERSION = "1.0.0"
ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("SCHOLARSCROLL_DATA_DIR") or (ROOT / "server" / "data"))
DB_PATH = Path(os.environ.get("SCHOLARSCROLL_DB") or (DATA_DIR / "scholarscroll.sqlite3"))
HINDI_FIXTURES = Path(os.environ["SCHOLARSCROLL_HINDI_FIXTURES"]) if os.environ.get("SCHOLARSCROLL_HINDI_FIXTURES") else None
HINDI_CACHE_DAYS = int(os.environ.get("SCHOLARSCROLL_HINDI_CACHE_DAYS", "30"))
HOST = os.environ.get("SCHOLARSCROLL_HOST") or ("0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")
# Managed hosts (Render, Railway, Fly, Heroku-style) inject PORT and expect the
# process to bind it. An explicit PORT must win over the local default.
PORT = int(os.environ.get("PORT") or os.environ.get("SCHOLARSCROLL_PORT") or "8000")

MAX_DEVICES = 2
VOUCHER_PERCENTS = [5, 10, 15, 20, 25, 30]
VOUCHER_VALID_DAYS = 7
SESSION_VALID_DAYS = 30
MAX_JSON_BODY = 1024 * 1024
MAX_HINDI_BYTES = 8 * 1024 * 1024
HINDI_USER_AGENT = "ScholarScroll/1.0 (local library demo; +https://github.com/ShivamJha90/Online-Library)"

SMTP_HOST = os.environ.get("SCHOLARSCROLL_SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SCHOLARSCROLL_SMTP_PORT") or "25")
SMTP_USER = os.environ.get("SCHOLARSCROLL_SMTP_USER", "")
SMTP_PASSWORD = os.environ.get("SCHOLARSCROLL_SMTP_PASSWORD", "")
SMTP_FROM = os.environ.get("SCHOLARSCROLL_SMTP_FROM") or "library@scholarscroll.local"
SMTP_TLS = os.environ.get("SCHOLARSCROLL_SMTP_TLS", "1") != "0"

# HTTPS email API. Free hosts such as PythonAnywhere block outbound SMTP but
# allow plain HTTPS to these providers' API endpoints, so OTP codes and
# academic reminders can still be delivered automatically.
EMAIL_API_PROVIDERS = {
    "resend": "https://api.resend.com/emails",
    "brevo": "https://api.brevo.com/v3/smtp/email",
    "mailtrap": "https://send.api.mailtrap.io/api/send",
    "generic": "",
}
EMAIL_API_PROVIDER = (os.environ.get("SCHOLARSCROLL_EMAIL_API_PROVIDER") or "").strip().lower()
EMAIL_API_KEY = (os.environ.get("SCHOLARSCROLL_EMAIL_API_KEY") or "").strip()
EMAIL_API_URL = (os.environ.get("SCHOLARSCROLL_EMAIL_API_URL") or "").strip()
EMAIL_FROM = (os.environ.get("SCHOLARSCROLL_EMAIL_FROM") or SMTP_FROM).strip()
EMAIL_API_PROXY = (os.environ.get("SCHOLARSCROLL_EMAIL_API_PROXY") or "").strip()

# The owner is an administrator account recognized by email. It signs in through
# the librarian/admin form and is the only account that may read every reader's
# stored data. Set SCHOLARSCROLL_OWNER_PASSWORD (and optionally the email/name)
# before a production launch; the demo defaults make the vault usable locally.
OWNER_NAME = os.environ.get("SCHOLARSCROLL_OWNER_NAME") or "Library Owner"
OWNER_EMAIL = (os.environ.get("SCHOLARSCROLL_OWNER_EMAIL") or "owner@scholarscroll").strip().lower()
OWNER_PASSWORD = os.environ.get("SCHOLARSCROLL_OWNER_PASSWORD") or ""
OWNER_PASSWORD_EXPLICIT = bool(OWNER_PASSWORD)
if not OWNER_PASSWORD:
    OWNER_PASSWORD = "ScholarOwner@2026"
# Databases seeded by earlier demo builds still hold this published password.
# Rotate it once so both the server and the static build accept the credentials
# documented in the README.
LEGACY_OWNER_PASSWORDS = {"owner2026"}
OWNER_SECURITY_QUESTION = os.environ.get("SCHOLARSCROLL_OWNER_SECURITY_QUESTION") or "What is your favourite library?"
OWNER_SECURITY_ANSWER = os.environ.get("SCHOLARSCROLL_OWNER_SECURITY_ANSWER") or "library"
# The bundled student/librarian demo accounts are convenient locally, but a
# public deployment should start with only the owner account so the published
# demo passwords cannot be used to read member credentials.
SEED_DEMO = os.environ.get("SCHOLARSCROLL_SEED_DEMO", "1") != "0"
# Recovery codes are echoed in the API response only for the local demo. A
# public deployment must deliver them over SMTP; without SMTP the OTP endpoint
# refuses rather than handing every account's code to the caller.
OTP_ECHO = os.environ.get("SCHOLARSCROLL_OTP_ECHO", "1" if SEED_DEMO else "0") != "0"
# Librarian accounts cannot be self-created on a public host unless the owner
# configured an invite code (or the local demo seeding is enabled).
LIBRARIAN_INVITE_CODE = (os.environ.get("SCHOLARSCROLL_LIBRARIAN_INVITE_CODE") or "").strip()
LIBRARIAN_SIGNUP_OPEN = SEED_DEMO
# Daily SQLite snapshots kept alongside the live database (rotated).
BACKUP_DIR = Path(os.environ.get("SCHOLARSCROLL_BACKUP_DIR") or (DATA_DIR / "backups"))
BACKUP_KEEP = max(1, int(os.environ.get("SCHOLARSCROLL_BACKUP_KEEP") or "14"))
MAX_USER_DATA_BYTES = 900 * 1024

PLANS = {
    "single": {
        "id": "single",
        "name": "Single book pass",
        "price": 50,
        "scope": "book",
        "durationDays": 14,
    },
    "monthly": {
        "id": "monthly",
        "name": "Complete Premium · 1 month",
        "price": 150,
        "scope": "all",
        "durationDays": 30,
    },
    "yearly": {
        "id": "yearly",
        "name": "Complete Premium · 1 year",
        "price": 1000,
        "scope": "all",
        "durationDays": 365,
    },
}

HINDI_BOOKS = [
    {
        "key": "hindi-bhagavad-gita",
        "title": "श्रीमद्भगवद्गीता",
        "category": "भगवद्गीता",
        "summary": "कर्म, ज्ञान और भक्ति का अमर संवाद — श्रीकृष्ण और अर्जुन के बीच जीवन के अर्थ पर सरल हिंदी टीका सहित।",
        "archiveId": "geeta_202007",
        "archiveFile": "श्रीमद भगवत गीता Geeta_djvu.txt",
    },
    {
        "key": "hindi-valmiki-ramayan",
        "title": "रामायण · अयोध्याकांड",
        "category": "रामायण",
        "summary": "राम के वनवास, भरत के त्याग और अयोध्या की भावनाओं का मार्मिक कांड — संस्कृत श्लोक और हिंदी अनुवाद सहित।",
        "archiveId": "ramayan_202005",
        "archiveFile": "बालमीकि रामायण अयोध्याकांड_djvu.txt",
    },
    {
        "key": "hindi-ramcharitmanas",
        "title": "रामचरितमानस",
        "category": "रामायण",
        "summary": "अवधी की सबसे प्रिय रामकथा — बालकांड से उत्तरकांड तक, दोहा-चौपाई की लय में जीवन की मर्यादा और भक्ति।",
        "archiveId": "in.ernet.dli.2015.342236",
        "archiveFile": "2015.342236.99999990231847_djvu.txt",
    },
    {
        "key": "hindi-mahabharat-ashramvasik",
        "title": "महाभारत · आश्रमवासिक पर्व",
        "category": "महाभारत",
        "summary": "युद्ध के बाद हस्तिनापुर के राजा और वनगमन — वृद्धावस्था, राजधर्म और वनप्रस्थ की शिक्षा देने वाला पर्व।",
        "archiveId": "15ashramvasikparva",
        "archiveFile": "15ashramvasikparva_djvu.txt",
    },
    {
        "key": "hindi-mahabharat-shalya",
        "title": "महाभारत · शल्य पर्व",
        "category": "महाभारत",
        "summary": "कुरुक्षेत्र का निर्णायक संग्राम, शल्य की सेनापतित्व और कर्ण-अर्जुन संघर्ष की गाथा।",
        "archiveId": "09shalyaparva",
        "archiveFile": "09shalyaparva_djvu.txt",
    },
    {
        "key": "hindi-chanakya-niti",
        "title": "राजनीति नीति",
        "category": "नीति और जीवन",
        "summary": "राजनीति, मित्रता, परिश्रम और चरित्र पर कालजयी सूत्र — आज के जीवन में सीधे काम आने वाली नीति।",
        "archiveId": "hindi_202507",
        "archiveFile": "सम्पूर्ण चाणक्य नीति Hindi_djvu.txt",
    },
    {
        "key": "hindi-godaan",
        "title": "गोदान",
        "category": "उपन्यास",
        "summary": "होरी और धनिया की कथा — किसानी, गरीबी, सपनों और सामाजिक बदलाव का हिंदी का सबसे बड़ा महाकाव्यात्मक उपन्यास।",
        "archiveId": "godaan-upanyas-premchand-parikalpana",
        "archiveFile": "Godaan upanyas -- Premchand --  Parikalpana_djvu.txt",
    },
    {
        "key": "hindi-premchand-stories",
        "title": "कहानी संग्रह",
        "category": "कहानी",
        "summary": "ईदगाह, कफन, पूस की रात जैसी कहानियों का संग्रह — आम आदमी की करुणा, हास्य और संघर्ष।",
        "archiveId": "StoriesByPremchand",
        "archiveFile": "Stories By Premchand_djvu.txt",
    },
    {
        "key": "hindi-bhagwat-puran",
        "title": "भागवत पुराण",
        "category": "पुराण",
        "summary": "श्रीकृष्ण की लीलाओं, भक्ति और दशावतार की कथाएँ — भारतीय भक्ति परंपरा का हृदय।",
        "archiveId": "puran_bhagwat",
        "archiveFile": "Bhagvat_djvu.txt",
    },
    {
        "key": "hindi-shiv-puran",
        "title": "शिव पुराण",
        "category": "पुराण",
        "summary": "शिव की महिमा, ज्योतिर्लिंग, सती-कथा और शैव दर्शन — भोले शंकर की कथा का विस्तृत हिंदी वर्णन।",
        "archiveId": "puran_shiv",
        "archiveFile": "Shiv_djvu.txt",
    },
    {
        "key": "hindi-vishnu-puran",
        "title": "विष्णु पुराण",
        "category": "पुराण",
        "summary": "सृष्टि, प्रलय, मन्वंतर और विष्णु के अवतारों की पुराणकथा — ब्रह्मांड के रहस्यों का हिंदी वर्णन।",
        "archiveId": "vishnu-puran_hindi",
        "archiveFile": "Vishnu Purana_djvu.txt",
    },
    {
        "key": "hindi-kabir-bijak",
        "title": "बीजक",
        "category": "कविता और दर्शन",
        "summary": "साखी, सबद और रमैनी — सांप्रदायिकता और आडंबर पर तीखा प्रहार, भीतर की खोज का संदेश।",
        "archiveId": "bijak",
        "archiveFile": "कबीर साहेब का बीजक_djvu.txt",
    },
    {
        "key": "hindi-hitopadesh",
        "title": "हितोपदेश",
        "category": "नीति और जीवन",
        "summary": "मित्रता, विवेक और व्यवहार कौशल सिखाने वाली पशु-कथाएँ — पंचतंत्र परंपरा की सरल हिंदी प्रस्तुति।",
        "archiveId": "hindi_202408",
        "archiveFile": "हितोपदेश _ hindi_djvu.txt",
    },
    {
        "key": "hindi-panchatantra",
        "title": "पंचतंत्र की कहानियाँ",
        "category": "नीति और जीवन",
        "summary": "चालाक लोमड़ी, कौवे और शेर की कहानियों से जीवन की व्यावहारिक बुद्धि — हर उम्र के पाठकों के लिए।",
        "archiveId": "panchan-part2",
        "archiveFile": "panchan-part2_djvu.txt",
    },
    {
        "key": "hindi-panchatantra-vistar",
        "title": "पंचतंत्र · विस्तृत संस्करण",
        "category": "नीति और जीवन",
        "summary": "पंचतंत्र की अधिक कहानियाँ और विस्तृत टीका — राजनीति, मित्रता और व्यवहारिक ज्ञान का भंडार।",
        "archiveId": "panchatantra0000vidy",
        "archiveFile": "panchatantra0000vidy_djvu.txt",
    },
    {
        "key": "hindi-yoga-vasistha",
        "title": "योग वासिष्ठ",
        "category": "दर्शन",
        "summary": "राम और वसिष्ठ का संवाद — मन, माया, वैराग्य और मुक्ति पर भारतीय दर्शन का सबसे गहरा ग्रंथ।",
        "archiveId": "ag-1_20210526_202105",
        "archiveFile": "AG-1_new_djvu.txt",
    },
    {
        "key": "hindi-surdas",
        "title": "पदावली",
        "category": "कविता और दर्शन",
        "summary": "कृष्ण-भक्ति की सर्वोत्तम पदावली — वात्सल्य, मिलन और विरह के भावों में डूबी ब्रजभाषा की कविता।",
        "archiveId": "dli.language.1229",
        "archiveFile": "dli.language.1229_djvu.txt",
    },
    {
        "key": "hindi-meera-padawali",
        "title": "भक्ति पदावली",
        "category": "कविता और दर्शन",
        "summary": "गिरधर के प्रति निर्मल भक्ति — राजमहल से वन तक, प्रेम और समर्पण के अमर पद।",
        "externalUrl": "https://hi.wikisource.org/wiki/%E0%A4%AE%E0%A5%80%E0%A4%B0%E0%A4%BE%E0%A4%AC%E0%A4%BE%E0%A4%88",
    },
    {
        "key": "hindi-kautilya-arthashastra",
        "title": "अर्थशास्त्र",
        "category": "नीति और जीवन",
        "summary": "राज्य, अर्थ, न्याय और कूटनीति का प्राचीन भारतीय शास्त्र — राजनीतिक बुद्धि का मूल ग्रंथ।",
        "externalUrl": "https://archive.org/search?query=%E0%A4%85%E0%A4%B0%E0%A5%8D%E0%A4%A5%E0%A4%B6%E0%A4%BE%E0%A4%B8%E0%A5%8D%E0%A4%A4%E0%A5%8D%E0%A4%B0",
    },
    {
        "key": "hindi-garud-puran",
        "title": "गरुड़ पुराण",
        "category": "पुराण",
        "summary": "जीवन, मृत्यु और परलोक की अवधारणा — गरुड़ और विष्णु के संवाद में नैतिकता और कर्म का वर्णन।",
        "externalUrl": "https://archive.org/details/full-garuda-puran-in-hindi-mannmandir-garudpuran",
    },
    {
        "key": "hindi-charak-samhita",
        "title": "आयुर्वेद संहिता",
        "category": "आयुर्वेद",
        "summary": "आयुर्वेद का आधारभूत ग्रंथ — शरीर, रोग, निदान और स्वस्थ जीवनचर्या पर प्राचीन भारतीय चिकित्सा-दर्शन।",
        "archiveId": "in.ernet.dli.2015.342513",
        "archiveFile": "2015.342513.99999990231619_djvu.txt",
    },
    {
        "key": "hindi-divya-darshan",
        "title": "दिव्य दर्शन · योग शास्त्र",
        "category": "योग और अध्यात्म",
        "summary": "योग की वैज्ञानिक विवेचना — ध्यान, संयम और आत्मबोध के साधनों पर प्राचीन शास्त्रों के आधार पर सरल प्रस्तुति।",
        "archiveId": "in.ernet.dli.2015.343178",
        "archiveFile": "2015.343178.--_djvu.txt",
    },
    {
        "key": "hindi-andher-nagari",
        "title": "अंधेर नगरी",
        "category": "नाटक",
        "summary": "राजा की मूर्खता पर तीखा व्यंग्य — मुंशी-विदूषक की बुद्धि और आम आदमी की दशा दिखाने वाला कालजयी हिंदी नाटक।",
        "archiveId": "andheri-nagri-opt-1",
        "archiveFile": "Andheri Nagri_opt1_djvu.txt",
    },
    {
        "key": "hindi-satya-ke-prayog",
        "title": "सत्य के प्रयोग अथवा आत्मकथा",
        "category": "आत्मकथा",
        "summary": "बाल्यकाल, दक्षिण अफ्रीका, सत्याग्रह और आत्म-संयम की ईमानदार जीवनयात्रा।",
        "archiveId": "satyakeprayog-gandhi-h1",
        "archiveFile": "satyakeprayog-gandhi-h1_djvu.txt",
    },
    {
        "key": "hindi-purva-madhyakalin-bharat",
        "title": "पूर्व मध्यकालीन भारत",
        "category": "इतिहास",
        "summary": "सातवीं से बारहवीं सदी तक उत्तर भारत का सांस्कृतिक इतिहास — राजवंश, कला, धर्म और समाज का विस्तृत चित्रण।",
        "archiveId": "vasudev-upadhyay",
        "archiveFile": "पूर्व-मध्यकालीन भारत (Vasudev Upadhyay)_djvu.txt",
    },
    {
        "key": "hindi-bharatiya-vigyan",
        "title": "भारतीय विज्ञान की कहानी",
        "category": "विज्ञान",
        "summary": "प्राचीन भारत की गणित, खगोल, चिकित्सा और तकनीक की यात्रा — सरल भाषा में भारतीय वैज्ञानिक परंपरा।",
        "archiveId": "bhartiya-vigyan-ki-kahani-hindi",
        "archiveFile": "BHARTIYA VIGYAN KI KAHANI - HINDI_djvu.txt",
    },
    {
        "key": "hindi-samagra-vyakarana",
        "title": "समग्र हिंदी व्याकरण",
        "category": "हिंदी भाषा",
        "summary": "हिंदी व्याकरण का संपूर्ण संदर्भ — वर्ण, शब्द, वाक्य, अलंकार और रचना-कौशल पर व्यवस्थित मार्गदर्शन।",
        "archiveId": "dli.language.0817",
        "archiveFile": "dli.language.0817_djvu.txt",
    },
    {
        "key": "hindi-jyotish-ratnakar",
        "title": "ज्योतिष रत्नाकर",
        "category": "ज्योतिष",
        "summary": "ग्रह, राशि, भाव और दशा पर आधारित पारंपरिक भारतीय ज्योतिष का विस्तृत ग्रंथ — शास्त्रीय परंपरा का संदर्भ।",
        "archiveId": "jyotish-ratnakar",
        "archiveFile": "ज्योतिष रत्नाकर  Jyotish Ratnakar Devkinandan Singh _djvu.txt",
    },
    {
        "key": "hindi-vigyan-bhairav",
        "title": "विज्ञान भैरव तंत्र",
        "category": "तंत्र और दर्शन",
        "summary": "भैरव और भैरवी के संवाद में चेतना, ध्यान और आत्मबोध के साधन — कश्मीर शैव परंपरा का प्रमुख तंत्र ग्रंथ।",
        "archiveId": "vigyan-bhairav-tantra-hindi-book",
        "archiveFile": "VIGYAN BHAIRAV (RUDRYAMAL TANTRA KA GOOD REHASYA)_djvu.txt",
    },
    {
        "key": "hindi-betal-pachchisi",
        "title": "बेताल पच्चीसी",
        "category": "कथा",
        "summary": "राजा विक्रमादित्य और बेताल की पच्चीस मनोरंजक पहेलियों की कथा — प्रत्येक कहानी में बुद्धि, धर्म और निर्णय की परीक्षा।",
        "archiveId": "vetal-pachisi",
        "archiveFile": "बेताल पच्चीसी_djvu.txt",
    },
    {
        "key": "hindi-gaban",
        "title": "गबन",
        "category": "उपन्यास",
        "summary": "एक सरकारी कर्मचारी की महत्वाकांक्षा, रुपये की चोरी और पत्नी की सादगी के बीच फैले नैतिक संघर्ष की कथा — शहरी मध्यवर्ग का यथार्थ चित्रण।",
        "archiveId": "gaban-upanyas-hindi",
        "archiveFile": "Gaban Upanyas (Hindi)_djvu.txt",
    },
    {
        "key": "hindi-raghuvansh",
        "title": "रघुवंश",
        "category": "महाकाव्य",
        "summary": "रघु वंश के राजाओं की तपस्या, शासन और त्याग की गाथा — संस्कृत महाकाव्य का सरल हिंदी भावानुवाद।",
        "archiveId": "raghuvanshsanskritclassicshindi",
        "archiveFile": "Raghuvansh (Sanskrit Classics)  (Hindi)_djvu.txt",
    },
    {
        "key": "hindi-nirmala",
        "title": "निर्मला",
        "category": "उपन्यास",
        "summary": "सामाजिक रूढ़ियों और अनमेल विवाह के बीच फँसी एक निर्दोष युवती की मार्मिक कथा — स्त्री, परिवार और नैतिकता के प्रश्नों का संवेदनशील चित्रण।",
        "archiveId": "nirmala-upanyas-hindi",
        "archiveFile": "Nirmala Upanyas (Hindi)_djvu.txt",
    },
    {
        "key": "hindi-karmabhoomi",
        "title": "कर्मभूमि",
        "category": "उपन्यास",
        "summary": "स्वाधीनता संग्राम के युग में पिता-पुत्र के टकराव, गरीबों की सेवा और सामाजिक बदलाव की चाह — राजनीति और नैतिकता के द्वंद्व की कथा।",
        "archiveId": "karmabhoomi-upanyas-hindi",
        "archiveFile": "Karmabhoomi Upanyas (Hindi)_djvu.txt",
    },
    {
        "key": "hindi-rangbhoomi",
        "title": "रंगभूमि",
        "category": "उपन्यास",
        "summary": "अंधे भिखारी की हृदय-दृष्टि और जमींदारी-उद्योग के टकराव से बुना गया ग्रामीण भारत का महाकाव्य — न्याय, प्रेम और बलिदान की गाथा।",
        "archiveId": "rangbhoomi-upanyas-hindi",
        "archiveFile": "Rangbhoomi Upanyas (Hindi)_djvu.txt",
    },
    {
        "key": "hindi-devdas",
        "title": "देवदास",
        "category": "उपन्यास",
        "summary": "बाल्यकाल की सखी से बिछड़े एक युवक की टूटती आशा और आत्म-विनाश की यात्रा — प्रेम, गर्व और पश्चाताप की कालजयी कथा।",
        "archiveId": "devdashindi",
        "archiveFile": "Devdas  (Hindi)_djvu.txt",
    },
]

for _book in HINDI_BOOKS:
    if _book.get("archiveId"):
        _book["sourceUrl"] = f"https://archive.org/details/{_book['archiveId']}"
        _book["coverUrl"] = f"https://archive.org/services/img/{_book['archiveId']}"
    else:
        _book["sourceUrl"] = _book.get("externalUrl", "")
        _book["coverUrl"] = ""


# ---------------------------------------------------------------------------
# Small utilities
# ---------------------------------------------------------------------------


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso(value: datetime | None = None) -> str:
    value = value or utc_now()
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# Operational safeguards: database snapshots and sign-in throttling
# ---------------------------------------------------------------------------

_backup_lock = threading.Lock()
_backup_checked_at = 0.0
LOGIN_WINDOW_SECONDS = 15 * 60
LOGIN_MAX_FAILURES = 10
_login_lock = threading.Lock()
_login_failures: dict[str, list[float]] = {}


def backup_database(force: bool = False) -> Path | None:
    """Keep one consistent SQLite snapshot per day, rotating older copies.

    Uses SQLite's online backup API so a copy stays consistent while WAL
    writes are in flight. Called opportunistically from HTTP requests, so it
    also runs on WSGI hosts that have no cron job.
    """
    global _backup_checked_at
    now_mono = time.monotonic()
    if not force and now_mono - _backup_checked_at < 300:
        return None
    _backup_checked_at = now_mono
    if not DB_PATH.exists() or not _backup_lock.acquire(blocking=False):
        return None
    try:
        BACKUP_DIR.mkdir(parents=True, exist_ok=True)
        target = BACKUP_DIR / f"scholarscroll-{utc_now().strftime('%Y-%m-%d')}.sqlite3"
        if target.exists() and target.stat().st_size > 0 and not force:
            return target
        temp = target.with_name(f"{target.name}.{os.getpid()}.tmp")
        temp.unlink(missing_ok=True)
        source = sqlite3.connect(DB_PATH, timeout=30)
        destination = sqlite3.connect(temp)
        try:
            source.backup(destination)
        finally:
            destination.close()
            source.close()
        os.replace(temp, target)
        snapshots = sorted(BACKUP_DIR.glob("scholarscroll-*.sqlite3"))
        for old in snapshots[:-BACKUP_KEEP]:
            try:
                old.unlink()
            except OSError:
                pass
        return target
    except Exception:  # noqa: BLE001 - backups must never break a request
        traceback.print_exc()
        return None
    finally:
        _backup_lock.release()


def login_throttled(email: str) -> bool:
    now = time.monotonic()
    with _login_lock:
        attempts = [stamp for stamp in _login_failures.get(email, []) if now - stamp < LOGIN_WINDOW_SECONDS]
        if attempts:
            _login_failures[email] = attempts
        else:
            _login_failures.pop(email, None)
        return len(attempts) >= LOGIN_MAX_FAILURES


def record_login_failure(email: str) -> None:
    now = time.monotonic()
    with _login_lock:
        attempts = [stamp for stamp in _login_failures.get(email, []) if now - stamp < LOGIN_WINDOW_SECONDS]
        attempts.append(now)
        _login_failures[email] = attempts[-LOGIN_MAX_FAILURES:]
        # Keep the in-memory table bounded even under a spray of addresses.
        if len(_login_failures) > 500:
            for key in list(_login_failures)[:100]:
                _login_failures.pop(key, None)


def clear_login_failures(email: str) -> None:
    with _login_lock:
        _login_failures.pop(email, None)


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def b64decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def hash_password(password: str) -> str:
    iterations = 200_000
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return f"pbkdf2_sha256${iterations}${b64(salt)}${b64(digest)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algorithm, iterations, salt, digest = stored.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        computed = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), b64decode(salt), int(iterations))
        return secrets.compare_digest(computed, b64decode(digest))
    except (ValueError, TypeError):
        return False


AUTH_LOCK_MESSAGE = (
    "Error! So many invalid attempts to login to your account. The user have to wait "
    "for a day to retry logging in or can directly ask for the librarian (if is "
    "connected to any library) to share them the password."
)
AUTH_MAX_FAILURES = 5
AUTH_LOCK_HOURS = 24
OTP_TTL_SECONDS = 3 * 60
OTP_COOLDOWN_SECONDS = 30
OTP_MAX_SENDS = 3


def normalize_answer(value: object) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip().lower())


def hash_answer(value: object) -> str:
    return hashlib.sha256(normalize_answer(value).encode("utf-8")).hexdigest()


def recovery_state(conn: sqlite3.Connection, email: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM recovery_state WHERE email = ?", (email,)).fetchone()
    if row:
        return row
    conn.execute("INSERT INTO recovery_state (email) VALUES (?)", (email,))
    conn.commit()
    return conn.execute("SELECT * FROM recovery_state WHERE email = ?", (email,)).fetchone()


def recovery_locked(conn: sqlite3.Connection, email: str) -> bool:
    row = conn.execute("SELECT locked_until FROM recovery_state WHERE email = ?", (email,)).fetchone()
    until = parse_iso(row["locked_until"]) if row else None
    return bool(until and until > utc_now())


def lock_recovery(conn: sqlite3.Connection, email: str) -> None:
    conn.execute(
        """INSERT INTO recovery_state (email, failed_attempts, locked_until)
           VALUES (?, ?, ?)
           ON CONFLICT(email) DO UPDATE SET failed_attempts = ?, locked_until = ?""",
        (email, AUTH_MAX_FAILURES, iso(utc_now() + timedelta(hours=AUTH_LOCK_HOURS)),
         AUTH_MAX_FAILURES, iso(utc_now() + timedelta(hours=AUTH_LOCK_HOURS))),
    )
    conn.commit()


def record_recovery_failure(conn: sqlite3.Connection, email: str) -> bool:
    """Return True when this failure locks the account for a day."""
    state = recovery_state(conn, email)
    attempts = int(state["failed_attempts"] or 0) + 1
    if attempts >= AUTH_MAX_FAILURES:
        lock_recovery(conn, email)
        return True
    conn.execute(
        "UPDATE recovery_state SET failed_attempts = ? WHERE email = ?",
        (attempts, email),
    )
    conn.commit()
    return False


def clear_recovery_state(conn: sqlite3.Connection, email: str) -> None:
    conn.execute("DELETE FROM recovery_state WHERE email = ?", (email,))
    conn.commit()


def voucher_percent(certificate_id: str) -> int:
    digest = hashlib.sha256(f"scholarscroll-voucher:{certificate_id}".encode("utf-8")).hexdigest()
    return VOUCHER_PERCENTS[int(digest[:8], 16) % len(VOUCHER_PERCENTS)]


def normalize_voucher_percent(value: object, certificate_id: str) -> int:
    """Keep every voucher on the current 5-30% card, including old rows."""
    try:
        percent = int(value)
    except (TypeError, ValueError):
        percent = 0
    return percent if percent in VOUCHER_PERCENTS else voucher_percent(certificate_id)


def voucher_code(certificate_id: str) -> str:
    digest = hashlib.sha256(f"scholarscroll-code:{certificate_id}".encode("utf-8")).hexdigest()
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    suffix = "".join(alphabet[byte % len(alphabet)] for byte in bytes.fromhex(digest)[:6])
    return f"SCHOLAR-{suffix}"


def initials_for(name: str) -> str:
    parts = [part for part in re.split(r"\s+", str(name).strip()) if part]
    return "".join(part[0].upper() for part in parts[:2]) or "SS"


def clean_text(value: object, limit: int = 200) -> str:
    return str(value or "").strip()[:limit]


def as_int(value: object, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400, code: str = "bad_request"):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code


# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    email               TEXT NOT NULL UNIQUE,
    password_hash       TEXT NOT NULL,
    role                TEXT NOT NULL DEFAULT 'student',
    is_owner            INTEGER NOT NULL DEFAULT 0,
    security_question   TEXT NOT NULL DEFAULT '',
    security_answer_hash TEXT NOT NULL DEFAULT '',
    recovery_password   TEXT NOT NULL DEFAULT '',
    library_type        TEXT NOT NULL DEFAULT '',
    library_name        TEXT NOT NULL DEFAULT '',
    library_code        TEXT NOT NULL DEFAULT '',
    library_contact     TEXT NOT NULL DEFAULT '',
    library_location    TEXT NOT NULL DEFAULT '',
    created_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id  TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen  TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id    TEXT NOT NULL,
    label        TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    last_seen    TEXT NOT NULL,
    UNIQUE(user_id, device_id)
);

CREATE TABLE IF NOT EXISTS entitlements (
    user_id       TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    monthly_until TEXT,
    lifetime_all  INTEGER NOT NULL DEFAULT 0,
    updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS book_entitlements (
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_key     TEXT NOT NULL,
    purchased_at TEXT NOT NULL,
    price_paid   INTEGER NOT NULL DEFAULT 0,
    expires_at   TEXT,
    PRIMARY KEY (user_id, book_key)
);

CREATE TABLE IF NOT EXISTS orders (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_id          TEXT NOT NULL,
    book_key         TEXT,
    list_price       INTEGER NOT NULL,
    discount_percent INTEGER NOT NULL DEFAULT 0,
    amount           INTEGER NOT NULL,
    voucher_code     TEXT,
    status           TEXT NOT NULL,
    created_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vouchers (
    code             TEXT PRIMARY KEY,
    certificate_id   TEXT NOT NULL UNIQUE,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email            TEXT NOT NULL,
    discount_percent INTEGER NOT NULL,
    issued_at        TEXT NOT NULL,
    expires_at       TEXT NOT NULL,
    redeemed_at      TEXT,
    order_id         TEXT,
    plan_id          TEXT,
    book_key         TEXT
);

CREATE TABLE IF NOT EXISTS hindi_texts (
    book_key   TEXT PRIMARY KEY,
    content    TEXT NOT NULL,
    source_url TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academic_profile (
    id               INTEGER PRIMARY KEY CHECK (id = 1),
    name             TEXT NOT NULL,
    kind             TEXT NOT NULL,
    code             TEXT NOT NULL,
    erp_pattern      TEXT NOT NULL,
    erp_hint         TEXT NOT NULL,
    default_loan_days INTEGER NOT NULL,
    fine_per_day     INTEGER NOT NULL,
    contact_email    TEXT NOT NULL,
    max_loans        INTEGER NOT NULL,
    reminder_days_before INTEGER NOT NULL DEFAULT 2,
    updated_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academic_members (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    library_code      TEXT NOT NULL,
    name              TEXT NOT NULL,
    email             TEXT NOT NULL,
    role              TEXT NOT NULL DEFAULT 'college',
    class_name        TEXT NOT NULL DEFAULT '',
    section           TEXT NOT NULL DEFAULT '',
    branch            TEXT NOT NULL DEFAULT '',
    erp_id            TEXT NOT NULL DEFAULT '',
    card_number       TEXT NOT NULL DEFAULT '',
    reminders_enabled INTEGER NOT NULL DEFAULT 1,
    verified          INTEGER NOT NULL DEFAULT 0,
    status            TEXT NOT NULL DEFAULT 'active',
    joined_at         TEXT NOT NULL,
    last_access_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academic_resources (
    id           TEXT PRIMARY KEY,
    library_code TEXT NOT NULL,
    payload      TEXT NOT NULL,
    created_by   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academic_reminders (
    id         TEXT PRIMARY KEY,
    dedupe_key TEXT NOT NULL UNIQUE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    loan_id    TEXT NOT NULL DEFAULT '',
    email      TEXT NOT NULL,
    kind       TEXT NOT NULL,
    subject    TEXT NOT NULL,
    body       TEXT NOT NULL,
    status     TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academic_books (
    key        TEXT PRIMARY KEY,
    payload    TEXT NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS academic_loans (
    id             TEXT PRIMARY KEY,
    book_key       TEXT NOT NULL,
    book_title     TEXT NOT NULL,
    library_code   TEXT NOT NULL DEFAULT '',
    user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    student_name   TEXT NOT NULL,
    erp_id         TEXT NOT NULL,
    email          TEXT NOT NULL,
    purpose        TEXT NOT NULL DEFAULT '',
    format         TEXT NOT NULL DEFAULT 'physical',
    pickup_date    TEXT NOT NULL,
    requested_days INTEGER NOT NULL,
    due_at         TEXT,
    returned_at    TEXT,
    status         TEXT NOT NULL,
    fine_per_day   INTEGER NOT NULL DEFAULT 0,
    renewals       INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL,
    approved_at    TEXT,
    closed_at      TEXT
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_user ON vouchers(user_id);
CREATE INDEX IF NOT EXISTS idx_academic_loans_user ON academic_loans(user_id);
CREATE INDEX IF NOT EXISTS idx_academic_loans_book ON academic_loans(book_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_members_user ON academic_members(user_id);
CREATE INDEX IF NOT EXISTS idx_academic_resources_code ON academic_resources(library_code);
CREATE INDEX IF NOT EXISTS idx_academic_reminders_user ON academic_reminders(user_id);

CREATE TABLE IF NOT EXISTS recovery_state (
    email            TEXT PRIMARY KEY,
    failed_attempts  INTEGER NOT NULL DEFAULT 0,
    locked_until     TEXT,
    otp_code         TEXT,
    otp_created_at   TEXT,
    otp_expires_at   TEXT,
    otp_sent_count   INTEGER NOT NULL DEFAULT 0,
    otp_last_sent_at TEXT,
    otp_attempts     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS user_data (
    user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    payload    TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""

SEED_USERS = [
    {
        "id": "student-maya",
        "name": "Maya Chen",
        "email": "maya@scholarscroll.local",
        "password": "reader2026",
        "role": "student",
        "security_question": "What is your favourite book?",
        "security_answer": "frankenstein",
    },
    {
        "id": "admin-elena",
        "name": "Elena Brooks",
        "email": "elena@scholarscroll.local",
        "password": "admin2026",
        "role": "admin",
        "security_question": "What is your favourite city?",
        "security_answer": "london",
    },
]

DEFAULT_ACADEMIC_PROFILE = {
    "name": "ScholarScroll Academic Library",
    "kind": "College library",
    "code": "SC-ACAD",
    "erp_pattern": r"^[A-Z0-9][A-Z0-9-]{3,31}$",
    "erp_hint": "Your institution's ERP or student ID (4-32 letters, digits or dashes)",
    "default_loan_days": 14,
    "fine_per_day": 5,
    "contact_email": "library@scholarscroll.local",
    "max_loans": 4,
}

LIBRARY_TYPES = ("college", "school", "public", "private")
OWNER_REVIEW_MESSAGE = "Owner review sessions are read-only and do not create reader records."


def canonical_library_type(value: object) -> str:
    """Map a library type label onto the canonical owner-view values."""
    text = clean_text(value, 60).lower()
    if not text:
        return ""
    for candidate in LIBRARY_TYPES:
        if re.search(rf"(?<![a-z]){candidate}(?![a-z])", text):
            return candidate
    return ""


def normalize_library_code(value: object) -> str:
    return re.sub(r"[^A-Z0-9-]", "", clean_text(value, 60).upper())[:30]


def library_fields_from_row(row: sqlite3.Row) -> dict:
    keys = row.keys() if hasattr(row, "keys") else []
    value = lambda name: str(row[name] or "") if name in keys else ""
    return {
        "libraryType": value("library_type"),
        "libraryName": value("library_name"),
        "libraryCode": value("library_code"),
        "libraryContact": value("library_contact"),
        "libraryLocation": value("library_location"),
    }


def validate_library_profile(payload: object) -> dict:
    """Validate the librarian's library details for registration and profile updates."""
    data = payload if isinstance(payload, dict) else {}

    def pick(*names: str) -> object:
        for name in names:
            if name in data and data[name] is not None:
                return data[name]
        return ""

    raw_type = clean_text(pick("libraryType", "library_type", "type"), 60)
    library_type = canonical_library_type(raw_type)
    if not raw_type or not library_type:
        raise ApiError(
            "Choose a library type: college, school, public or private.",
            400,
            "library_type_invalid",
        )
    library_name = clean_text(pick("libraryName", "library_name", "name"), 120)
    if len(library_name) < 2:
        raise ApiError("Enter the library or institution name.", 400, "library_name_invalid")
    raw_code = clean_text(pick("libraryCode", "library_code", "code"), 60)
    library_code = normalize_library_code(raw_code)
    if len(raw_code) < 2 or len(library_code) < 2 or not re.match(r"^[A-Z0-9-]{2,30}$", library_code):
        raise ApiError(
            "Enter a connect code of 2-30 letters, digits or dashes.",
            400,
            "library_code_invalid",
        )
    library_contact = clean_text(pick("libraryContact", "library_contact", "contact"), 120)
    if library_contact and "@" in library_contact and not re.match(
        r"^[^@\s]+@[^@\s]+\.[^@\s]+$", library_contact
    ):
        raise ApiError("Enter a valid library contact email or phone.", 400, "library_contact_invalid")
    library_location = clean_text(pick("libraryLocation", "library_location", "location"), 120)
    return {
        "libraryType": library_type,
        "libraryName": library_name,
        "libraryCode": library_code,
        "libraryContact": library_contact,
        "libraryLocation": library_location,
    }


def backfill_librarian_library_fields(conn: sqlite3.Connection, profile: dict) -> None:
    """Give older admin/librarian rows useful library details from the shared profile."""
    kind = clean_text(profile.get("kind"), 60).lower()
    profile_type = canonical_library_type(kind)
    if not profile_type:
        profile_type = "school" if "school" in kind else "public" if "public" in kind else "college"
    defaults = {
        "library_type": profile_type,
        "library_name": clean_text(profile.get("name"), 120),
        "library_code": normalize_library_code(profile.get("code")),
        "library_contact": clean_text(profile.get("contact_email"), 120),
    }
    rows = conn.execute("SELECT * FROM users WHERE role IN ('admin', 'owner')").fetchall()
    for row in rows:
        updates = {}
        for column, fallback in defaults.items():
            if fallback and not clean_text(row[column] if column in row.keys() else "", 200):
                updates[column] = fallback
        if updates:
            assignments = ", ".join(f"{column} = ?" for column in updates)
            conn.execute(
                f"UPDATE users SET {assignments} WHERE id = ?",
                (*updates.values(), row["id"]),
            )


def ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    columns = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})")}
    if column not in columns:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def ensure_owner_account(conn: sqlite3.Connection, now: str) -> None:
    """Create (or promote) the single owner account that can read every record.

    The owner is an ordinary administrator account identified by its email, so
    it signs in through the admin/librarian form. The account is seeded so a
    fresh local database is immediately usable. In production, set
    SCHOLARSCROLL_OWNER_EMAIL and SCHOLARSCROLL_OWNER_PASSWORD before the first
    run; an explicit password also rotates an existing owner's password without
    touching anyone else's account.
    """
    # The three-role build stored "owner" in the role column. The owner is now
    # an administrator distinguished by the is_owner flag.
    conn.execute("UPDATE users SET role = 'admin' WHERE role = 'owner'")
    row = conn.execute("SELECT id, recovery_password FROM users WHERE email = ?", (OWNER_EMAIL,)).fetchone()
    if row:
        if OWNER_PASSWORD_EXPLICIT:
            conn.execute(
                """UPDATE users
                   SET role = 'admin', is_owner = 1, password_hash = ?, recovery_password = ?
                   WHERE id = ?""",
                (hash_password(OWNER_PASSWORD), OWNER_PASSWORD, row["id"]),
            )
        else:
            conn.execute("UPDATE users SET role = 'admin', is_owner = 1 WHERE id = ?", (row["id"],))
            # Upgrade a database still using the old published demo password.
            if row["recovery_password"] in LEGACY_OWNER_PASSWORDS:
                conn.execute(
                    "UPDATE users SET password_hash = ?, recovery_password = ? WHERE id = ?",
                    (hash_password(OWNER_PASSWORD), OWNER_PASSWORD, row["id"]),
                )
        # Exactly one account can be the owner. If the configured email moved,
        # the previous owner keeps ordinary administrator access but loses the
        # vault flag.
        conn.execute("UPDATE users SET is_owner = 0 WHERE id != ?", (row["id"],))
        conn.execute(
            "INSERT OR IGNORE INTO entitlements (user_id, monthly_until, lifetime_all, updated_at) VALUES (?, NULL, 1, ?)",
            (row["id"], now),
        )
        return
    conn.execute("UPDATE users SET is_owner = 0")
    conn.execute(
        """INSERT INTO users
           (id, name, email, password_hash, role, is_owner, security_question,
            security_answer_hash, recovery_password, created_at)
           VALUES (?, ?, ?, ?, 'admin', 1, ?, ?, ?, ?)""",
        (
            "owner-scholarscroll",
            OWNER_NAME,
            OWNER_EMAIL,
            hash_password(OWNER_PASSWORD),
            OWNER_SECURITY_QUESTION,
            hash_answer(OWNER_SECURITY_ANSWER),
            OWNER_PASSWORD,
            now,
        ),
    )
    conn.execute(
        "INSERT OR IGNORE INTO entitlements (user_id, monthly_until, lifetime_all, updated_at) VALUES (?, NULL, 1, ?)",
        ("owner-scholarscroll", now),
    )


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = connect()
    try:
        conn.executescript(SCHEMA)
        ensure_column(conn, "users", "is_owner", "INTEGER NOT NULL DEFAULT 0")
        ensure_column(conn, "users", "security_question", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "users", "security_answer_hash", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "users", "recovery_password", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "users", "library_type", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "users", "library_name", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "users", "library_code", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "users", "library_contact", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "users", "library_location", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "academic_profile", "reminder_days_before", "INTEGER NOT NULL DEFAULT 2")
        ensure_column(conn, "academic_loans", "library_code", "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, "book_entitlements", "expires_at", "TEXT")
        # Move vouchers issued under the older 10-50% card onto the current
        # supported values. Voucher codes stay the same and redemption links
        # keep working; only the percentage is clamped to 5-30%.
        for voucher in conn.execute(
            "SELECT code, certificate_id, discount_percent FROM vouchers"
        ).fetchall():
            normalized = normalize_voucher_percent(
                voucher["discount_percent"], voucher["certificate_id"]
            )
            if normalized != voucher["discount_percent"]:
                conn.execute(
                    "UPDATE vouchers SET discount_percent = ? WHERE code = ?",
                    (normalized, voucher["code"]),
                )
        # Early demo seeds used an institution-shaped example ERP. Remove that
        # example from demo records and reset an unchanged default pattern;
        # real IDs and custom librarian patterns are left untouched.
        legacy_erp = "0261CYS009"
        legacy_pattern = r"^0261CYS\d{3}$"
        legacy_hint = "0261CYS followed by three digits, for example 0261CYS009"
        conn.execute(
            "UPDATE academic_members SET erp_id = '' WHERE user_id = 'student-maya' AND erp_id = ?",
            (legacy_erp,),
        )
        conn.execute(
            "UPDATE academic_loans SET erp_id = '' WHERE user_id = 'student-maya' AND erp_id = ?",
            (legacy_erp,),
        )
        conn.execute(
            """UPDATE academic_profile SET erp_pattern = ?, erp_hint = ?
               WHERE erp_pattern = ? OR erp_hint = ?""",
            (DEFAULT_ACADEMIC_PROFILE["erp_pattern"], DEFAULT_ACADEMIC_PROFILE["erp_hint"],
             legacy_pattern, legacy_hint),
        )
        now = iso()
        if SEED_DEMO:
            for seed in SEED_USERS:
                row = conn.execute("SELECT id FROM users WHERE email = ?", (seed["email"],)).fetchone()
                if row:
                    # Backfill recovery data for seeds created before this column
                    # existed, without touching a password the user changed.
                    conn.execute(
                        """UPDATE users
                           SET security_question = ?, security_answer_hash = ?, recovery_password = ?
                           WHERE id = ? AND (recovery_password = '' OR recovery_password IS NULL)""",
                        (
                            seed["security_question"],
                            hash_answer(seed["security_answer"]),
                            seed["password"],
                            seed["id"],
                        ),
                    )
                    continue
                conn.execute(
                    """INSERT INTO users
                       (id, name, email, password_hash, role, security_question,
                        security_answer_hash, recovery_password, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        seed["id"], seed["name"], seed["email"], hash_password(seed["password"]),
                        seed["role"], seed["security_question"], hash_answer(seed["security_answer"]),
                        seed["password"], now,
                    ),
                )
                conn.execute(
                    "INSERT OR IGNORE INTO entitlements (user_id, monthly_until, lifetime_all, updated_at) VALUES (?, NULL, 0, ?)",
                    (seed["id"], now),
                )
        ensure_owner_account(conn, now)
        profile = conn.execute("SELECT id FROM academic_profile WHERE id = 1").fetchone()
        if not profile:
            p = DEFAULT_ACADEMIC_PROFILE
            conn.execute(
                """INSERT INTO academic_profile
                   (id, name, kind, code, erp_pattern, erp_hint, default_loan_days,
                    fine_per_day, contact_email, max_loans, reminder_days_before, updated_at)
                   VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (p["name"], p["kind"], p["code"], p["erp_pattern"], p["erp_hint"],
                 p["default_loan_days"], p["fine_per_day"], p["contact_email"],
                 p["max_loans"], 2, now),
            )
        backfill_librarian_library_fields(conn, academic_profile(conn))
        conn.commit()
    finally:
        conn.close()


def user_public(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "role": row["role"],
        "owner": bool(row["is_owner"]) if "is_owner" in row.keys() else False,
        "initials": initials_for(row["name"]),
        "securityQuestion": row["security_question"] if "security_question" in row.keys() else "",
        **library_fields_from_row(row),
    }


def entitlements_for(conn: sqlite3.Connection, user_id: str) -> dict:
    row = conn.execute("SELECT * FROM entitlements WHERE user_id = ?", (user_id,)).fetchone()
    books = {}
    now = utc_now()
    for item in conn.execute("SELECT * FROM book_entitlements WHERE user_id = ? ORDER BY purchased_at", (user_id,)):
        expires_raw = item["expires_at"] if "expires_at" in item.keys() else None
        if expires_raw:
            expires = parse_iso(expires_raw)
            if not expires or expires <= now:
                continue
            books[item["book_key"]] = {
                "lifetime": False,
                "plan": "single",
                "purchasedAt": item["purchased_at"],
                "expiresAt": expires_raw,
                "pricePaid": item["price_paid"],
            }
        else:
            # Rows from before timed book passes were lifetime unlocks.
            books[item["book_key"]] = {
                "lifetime": True,
                "plan": "single",
                "purchasedAt": item["purchased_at"],
                "pricePaid": item["price_paid"],
            }
    return {
        "monthlyUntil": row["monthly_until"] if row else None,
        "lifetimeAll": bool(row["lifetime_all"]) if row else False,
        "books": books,
    }


def devices_for(conn: sqlite3.Connection, user_id: str) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM devices WHERE user_id = ? ORDER BY last_seen DESC, created_at DESC",
        (user_id,),
    ).fetchall()
    return [
        {
            "id": row["id"],
            "deviceId": row["device_id"],
            "label": row["label"],
            "createdAt": row["created_at"],
            "lastSeenAt": row["last_seen"],
            "active": True,
            "revokedAt": None,
        }
        for row in rows
    ]


def vouchers_for(conn: sqlite3.Connection, user_id: str) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM vouchers WHERE user_id = ? ORDER BY issued_at DESC",
        (user_id,),
    ).fetchall()
    now = utc_now()
    result = []
    for row in rows:
        expires = parse_iso(row["expires_at"])
        result.append(
            {
                "code": row["code"],
                "certificateId": row["certificate_id"],
                "userId": row["user_id"],
                "email": row["email"],
                "discountPercent": row["discount_percent"],
                "issuedAt": row["issued_at"],
                "expiresAt": row["expires_at"],
                "redeemedAt": row["redeemed_at"],
                "orderId": row["order_id"],
                "planId": row["plan_id"],
                "bookKey": row["book_key"],
                "expired": bool(expires and expires < now),
            }
        )
    return result


def academic_profile(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT * FROM academic_profile WHERE id = 1").fetchone()
    if not row:
        p = DEFAULT_ACADEMIC_PROFILE
        return {
            "name": p["name"],
            "kind": p["kind"],
            "code": p["code"],
            "erpPattern": p["erp_pattern"],
            "erpHint": p["erp_hint"],
            "defaultLoanDays": p["default_loan_days"],
            "finePerDay": p["fine_per_day"],
            "contactEmail": p["contact_email"],
            "maxLoans": p["max_loans"],
            "reminderDaysBefore": 2,
        }
    return {
        "name": row["name"],
        "kind": row["kind"],
        "code": row["code"],
        "erpPattern": row["erp_pattern"],
        "erpHint": row["erp_hint"],
        "defaultLoanDays": row["default_loan_days"],
        "finePerDay": row["fine_per_day"],
        "contactEmail": row["contact_email"],
        "maxLoans": row["max_loans"],
        "reminderDaysBefore": row["reminder_days_before"],
        "updatedAt": row["updated_at"],
    }


def academic_books_for(conn: sqlite3.Connection) -> list[dict]:
    result = []
    for row in conn.execute("SELECT * FROM academic_books ORDER BY created_at DESC"):
        try:
            book = json.loads(row["payload"])
        except (TypeError, ValueError):
            continue
        if isinstance(book, dict) and book.get("key") and book.get("title"):
            book.setdefault("source", "academic")
            book.setdefault("collection", "Academic library")
            result.append(book)
    return result


def academic_loan_public(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "bookKey": row["book_key"],
        "bookTitle": row["book_title"],
        "libraryCode": row["library_code"] if "library_code" in row.keys() else "",
        "userId": row["user_id"],
        "studentName": row["student_name"],
        "erpId": row["erp_id"],
        "email": row["email"],
        "purpose": row["purpose"],
        "format": row["format"],
        "pickupDate": row["pickup_date"],
        "requestedDays": row["requested_days"],
        "dueAt": row["due_at"],
        "returnedAt": row["returned_at"],
        "status": row["status"],
        "finePerDay": row["fine_per_day"],
        "renewals": row["renewals"],
        "createdAt": row["created_at"],
        "approvedAt": row["approved_at"],
        "closedAt": row["closed_at"],
        "source": "server",
    }


def academic_loans_for(conn: sqlite3.Connection, user_id: str | None = None) -> list[dict]:
    if user_id:
        rows = conn.execute(
            "SELECT * FROM academic_loans WHERE user_id = ? ORDER BY created_at DESC",
            (user_id,),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM academic_loans ORDER BY created_at DESC").fetchall()
    return [academic_loan_public(row) for row in rows]


def academic_issued_counts(conn: sqlite3.Connection) -> dict[str, int]:
    rows = conn.execute(
        "SELECT book_key, COUNT(*) AS issued FROM academic_loans "
        "WHERE status IN ('requested', 'active') GROUP BY book_key"
    ).fetchall()
    return {row["book_key"]: row["issued"] for row in rows}


def academic_member_public(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "userId": row["user_id"],
        "libraryCode": row["library_code"],
        "name": row["name"],
        "email": row["email"],
        "role": row["role"],
        "className": row["class_name"],
        "section": row["section"],
        "branch": row["branch"],
        "erpId": row["erp_id"],
        "cardNumber": row["card_number"],
        "remindersEnabled": bool(row["reminders_enabled"]),
        "verified": bool(row["verified"]),
        "status": row["status"],
        "joinedAt": row["joined_at"],
        "lastAccessAt": row["last_access_at"],
    }


def academic_member_for(conn: sqlite3.Connection, user_id: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT * FROM academic_members WHERE user_id = ?", (user_id,)
    ).fetchone()


def academic_members_for(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM academic_members WHERE status != 'removed' ORDER BY joined_at DESC"
    ).fetchall()
    return [academic_member_public(row) for row in rows]


def academic_resources_for(conn: sqlite3.Connection, library_code: str) -> list[dict]:
    result = []
    for row in conn.execute(
        "SELECT * FROM academic_resources WHERE library_code = ? ORDER BY created_at DESC",
        (library_code,),
    ):
        try:
            payload = json.loads(row["payload"])
        except (TypeError, ValueError):
            continue
        if not isinstance(payload, dict) or not payload.get("title"):
            continue
        payload["id"] = row["id"]
        payload["libraryCode"] = row["library_code"]
        payload["addedBy"] = row["created_by"]
        payload["addedAt"] = row["created_at"]
        result.append(payload)
    return result


def academic_reminder_public(row: sqlite3.Row) -> dict:
    keys = row.keys()
    return {
        "id": row["id"],
        "key": row["dedupe_key"],
        "loanId": row["loan_id"],
        "userId": row["user_id"],
        "email": row["email"],
        "kind": row["kind"],
        "subject": row["subject"],
        "body": row["body"],
        "status": row["status"],
        "sentAt": row["created_at"],
        "bookTitle": row["book_title"] if "book_title" in keys else "",
        "name": row["member_name"] if "member_name" in keys else "",
        "libraryCode": row["member_library_code"] if "member_library_code" in keys else "",
    }


def academic_reminders_for(conn: sqlite3.Connection, user_id: str | None = None) -> list[dict]:
    query = (
        "SELECT r.*, COALESCE(l.book_title, '') AS book_title, "
        "COALESCE(u.name, '') AS member_name, COALESCE(m.library_code, '') AS member_library_code "
        "FROM academic_reminders r "
        "LEFT JOIN academic_loans l ON l.id = r.loan_id "
        "LEFT JOIN users u ON u.id = r.user_id "
        "LEFT JOIN academic_members m ON m.user_id = r.user_id "
    )
    if user_id:
        rows = conn.execute(
            query + "WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 200",
            (user_id,),
        ).fetchall()
    else:
        rows = conn.execute(
            query + "ORDER BY r.created_at DESC LIMIT 300"
        ).fetchall()
    return [academic_reminder_public(row) for row in rows]


def email_api_endpoint() -> str:
    """Return the configured HTTPS email API endpoint, or an empty string."""
    if not EMAIL_API_KEY:
        return ""
    if EMAIL_API_URL:
        return EMAIL_API_URL
    return EMAIL_API_PROVIDERS.get(EMAIL_API_PROVIDER, "")


def email_delivery_mode() -> str:
    if email_api_endpoint():
        return "api"
    if SMTP_HOST:
        return "smtp"
    return "simulated"


def send_email_api(email: str, subject: str, body: str) -> str:
    """Send one transactional message through an HTTPS email provider API."""
    endpoint = email_api_endpoint()
    if not endpoint:
        return "failed"
    provider = EMAIL_API_PROVIDER or "generic"
    name, address = parseaddr(EMAIL_FROM)
    name = name or APP_NAME
    address = address or EMAIL_FROM
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": f"{APP_NAME}/1.0",
    }
    if provider == "brevo":
        headers["api-key"] = EMAIL_API_KEY
        payload = {
            "sender": {"email": address, "name": name},
            "to": [{"email": email}],
            "subject": subject,
            "textContent": body,
        }
    elif provider == "mailtrap":
        headers["Api-Token"] = EMAIL_API_KEY
        payload = {
            "from": {"email": address, "name": name},
            "to": [{"email": email}],
            "subject": subject,
            "text": body,
        }
    else:
        # Resend and generic JSON APIs accept this minimal message shape.
        headers["Authorization"] = f"Bearer {EMAIL_API_KEY}"
        payload = {"from": EMAIL_FROM, "to": [email], "subject": subject, "text": body}
    request = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    handlers = []
    if EMAIL_API_PROXY:
        handlers.append(
            urllib.request.ProxyHandler({"http": EMAIL_API_PROXY, "https": EMAIL_API_PROXY})
        )
    opener = urllib.request.build_opener(*handlers)
    try:
        with opener.open(request, timeout=10) as response:
            if 200 <= response.status < 300:
                return "sent"
            print(f"Email API ({provider}) returned HTTP {response.status}")
            return "failed"
    except urllib.error.HTTPError as error:
        try:
            detail = error.read(300).decode("utf-8", "replace")
        except Exception:
            detail = ""
        finally:
            error.close()
        print(f"Email API ({provider}) failed: HTTP {error.code} {detail}")
        return "failed"
    except Exception:  # noqa: BLE001 - a mail failure must not break the ledger
        traceback.print_exc()
        return "failed"


def send_reminder_email(email: str, subject: str, body: str) -> str:
    """Deliver over the HTTPS API/SMTP when configured, otherwise keep a simulated record."""
    if email_api_endpoint():
        return send_email_api(email, subject, body)
    if not SMTP_HOST:
        return "simulated"
    try:
        message = EmailMessage()
        message["From"] = SMTP_FROM
        message["To"] = email
        message["Subject"] = subject
        message.set_content(body)
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=12) as client:
            if SMTP_TLS:
                client.starttls()
            if SMTP_USER:
                client.login(SMTP_USER, SMTP_PASSWORD)
            client.send_message(message)
        return "sent"
    except Exception:  # noqa: BLE001 - a mail failure must not break the ledger
        traceback.print_exc()
        return "failed"


def academic_reminder_candidates(
    conn: sqlite3.Connection, profile: dict, now: datetime | None = None
) -> list[dict]:
    now = now or utc_now()
    today = now.date()
    today_key = today.isoformat()
    days_before = max(1, min(7, as_int(profile.get("reminderDaysBefore") or 2, 2)))
    members = conn.execute(
        "SELECT * FROM academic_members WHERE status = 'active' AND reminders_enabled = 1"
    ).fetchall()
    result: list[dict] = []
    seen: set[str] = set()

    def push(loan: sqlite3.Row, member: sqlite3.Row, kind: str, subject: str, lead: str) -> None:
        key = f"{loan['id']}:{kind}:{today_key}"
        if key in seen:
            return
        seen.add(key)
        due_row = loan["due_at"]
        due = parse_iso(due_row)
        due_text = due.date().isoformat() if due else "date pending"
        body = "\n".join([
            f"Hello {member['name'] or loan['student_name'] or 'reader'},",
            "",
            lead,
            "",
            f"Book: {loan['book_title'] or 'Academic title'}",
            f"{'Digital access ends' if loan['format'] == 'digital' else 'Return by'}: {due_text}",
            "",
            f"Library: {profile.get('name') or 'Academic library'} ({profile.get('code') or ''})",
            f"Library desk: {profile.get('contactEmail') or 'contact your librarian'}",
            "",
            "You can turn these reminders off from your academic library membership card.",
        ])
        result.append({
            "key": key,
            "kind": kind,
            "loanId": loan["id"],
            "userId": member["user_id"],
            "name": member["name"],
            "email": member["email"] or loan["email"] or "",
            "bookTitle": loan["book_title"] or "Academic title",
            "dueAt": due_row,
            "format": loan["format"] or "physical",
            "libraryCode": member["library_code"],
            "subject": subject,
            "body": body,
        })

    for member in members:
        loans = conn.execute(
            "SELECT * FROM academic_loans WHERE user_id = ? AND status = 'active' AND returned_at IS NULL",
            (member["user_id"],),
        ).fetchall()
        for loan in loans:
            due = parse_iso(loan["due_at"])
            if not due:
                continue
            diff = (due.date() - today).days
            if diff < 0:
                push(loan, member, "overdue",
                     "Your digital access has expired" if loan["format"] == "digital" else "Your library book is overdue",
                     "Your access to this digital edition has ended. Borrow it again or contact the desk if you still need it." if loan["format"] == "digital"
                     else "This loan is past its return date. Please return the copy and settle any fine at the desk.")
            elif diff == 0:
                push(loan, member, "due-today",
                     "Your digital access ends today" if loan["format"] == "digital" else "Your library book is due today",
                     "Your access to this digital edition ends today." if loan["format"] == "digital"
                     else "Please return this copy to the library today.")
            elif diff == days_before:
                push(loan, member, "due-soon",
                     "Your digital access ends soon" if loan["format"] == "digital" else "Your library book is due soon",
                     f"Your access to this digital edition ends in {diff} day(s)." if loan["format"] == "digital"
                     else f"This copy is due back in {diff} day(s).")
            approved = parse_iso(loan["approved_at"])
            if approved and approved.date() == today:
                push(loan, member, "borrowed", "A book was issued to you today",
                     "Your digital edition is ready. Access starts today and ends on the date below." if loan["format"] == "digital"
                     else "This copy has been issued to you. Collect it from the shelf if you have not already.")
    return result


def run_academic_reminders(conn: sqlite3.Connection, profile: dict) -> list[dict]:
    sent: list[dict] = []
    for reminder in academic_reminder_candidates(conn, profile):
        exists = conn.execute(
            "SELECT 1 FROM academic_reminders WHERE dedupe_key = ?", (reminder["key"],)
        ).fetchone()
        if exists:
            continue
        status = send_reminder_email(reminder["email"], reminder["subject"], reminder["body"]) if reminder["email"] else "skipped"
        reminder_id = f"academic-reminder-{secrets.token_hex(8)}"
        created = iso()
        conn.execute(
            """INSERT INTO academic_reminders
               (id, dedupe_key, user_id, loan_id, email, kind, subject, body, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (reminder_id, reminder["key"], reminder["userId"], reminder["loanId"],
             reminder["email"], reminder["kind"], reminder["subject"], reminder["body"], status, created),
        )
        sent.append({
            **reminder,
            "id": reminder_id,
            "status": status,
            "sentAt": created,
        })
    conn.commit()
    return sent


def academic_reminder_worker(stop: threading.Event) -> None:
    """Deliver due academic notes even when no librarian is on the desk.

    The schedule is day-based and every note has a dedupe key, so an hourly
    pass is safe: it sends the issue-day note, the note exactly
    `reminder_days_before` days before the due date, the due-date note and the
    overdue/access-expired note once each. Without SMTP the same pass records
    simulated rows, which keeps the desk outbox complete in demo mode.
    """
    while not stop.is_set():
        try:
            conn = connect()
            try:
                profile = academic_profile(conn)
                run_academic_reminders(conn, profile)
            finally:
                conn.close()
        except Exception:
            traceback.print_exc()
        if stop.wait(3600):
            break


def orders_for(conn: sqlite3.Connection, user_id: str, limit: int = 30) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
        (user_id, limit),
    ).fetchall()
    return [
        {
            "id": row["id"],
            "userId": row["user_id"],
            "planId": row["plan_id"],
            "bookKey": row["book_key"],
            "listPrice": row["list_price"],
            "discountPercent": row["discount_percent"],
            "amount": row["amount"],
            "voucherCode": row["voucher_code"],
            "status": row["status"],
            "createdAt": row["created_at"],
        }
        for row in rows
    ]


def register_device(conn: sqlite3.Connection, user_id: str, device_id: str, label: str) -> tuple[str, list[dict]]:
    """Create a session for this device and enforce the two-device limit.

    The oldest device (by last activity) is removed when a third device signs
    in. Its sessions are deleted, so the evicted browser cannot keep using an
    old token.
    """
    now = iso()
    row = conn.execute(
        "SELECT id FROM devices WHERE user_id = ? AND device_id = ?",
        (user_id, device_id),
    ).fetchone()
    if row:
        conn.execute("UPDATE devices SET label = ?, last_seen = ? WHERE id = ?", (label, now, row["id"]))
    else:
        conn.execute(
            "INSERT INTO devices (id, user_id, device_id, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)",
            (f"device-{secrets.token_hex(6)}", user_id, device_id, label, now, now),
        )

    active = conn.execute(
        "SELECT * FROM devices WHERE user_id = ? ORDER BY last_seen DESC, created_at DESC",
        (user_id,),
    ).fetchall()
    evicted = []
    # Evict the least-recently-seen device, never the one that just signed in.
    # Timestamps have second precision, so rowid breaks ties deterministically.
    while len(active) > MAX_DEVICES:
        oldest = conn.execute(
            "SELECT rowid AS row_id, * FROM devices WHERE user_id = ? AND device_id != ? "
            "ORDER BY last_seen ASC, created_at ASC, rowid ASC LIMIT 1",
            (user_id, device_id),
        ).fetchone()
        if not oldest:
            break
        conn.execute("DELETE FROM sessions WHERE user_id = ? AND device_id = ?", (user_id, oldest["device_id"]))
        conn.execute("DELETE FROM devices WHERE id = ?", (oldest["id"],))
        evicted.append(
            {
                "id": oldest["id"],
                "deviceId": oldest["device_id"],
                "label": oldest["label"],
                "lastSeenAt": oldest["last_seen"],
                "active": False,
                "revokedAt": now,
            }
        )
        active = conn.execute(
            "SELECT * FROM devices WHERE user_id = ? ORDER BY last_seen DESC, created_at DESC",
            (user_id,),
        ).fetchall()

    conn.execute("DELETE FROM sessions WHERE user_id = ? AND device_id = ?", (user_id, device_id))
    token = secrets.token_urlsafe(32)
    conn.execute(
        "INSERT INTO sessions (token, user_id, device_id, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
        (token, user_id, device_id, now, now, iso(utc_now() + timedelta(days=SESSION_VALID_DAYS))),
    )
    return token, evicted


def session_payload(conn: sqlite3.Connection, user_id: str, token: str | None = None, evicted: list[dict] | None = None) -> dict:
    user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not user:
        raise ApiError("Account not found.", 404, "user_not_found")
    payload = {
        "user": user_public(user),
        "entitlements": entitlements_for(conn, user_id),
        "devices": devices_for(conn, user_id),
        "vouchers": vouchers_for(conn, user_id),
        "orders": orders_for(conn, user_id),
        "evictedDevices": evicted or [],
        "serverTime": iso(),
    }
    if token:
        payload["token"] = token
    return payload


def require_auth(conn: sqlite3.Connection, handler: "ApiHandler") -> tuple[sqlite3.Row, sqlite3.Row]:
    header = handler.headers.get("Authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if not token:
        raise ApiError("Sign in to continue.", 401, "unauthorized")
    session = conn.execute("SELECT * FROM sessions WHERE token = ?", (token,)).fetchone()
    if not session:
        raise ApiError("Your session has ended. Sign in again.", 401, "session_ended")
    if (parse_iso(session["expires_at"]) or utc_now()) < utc_now():
        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
        conn.commit()
        raise ApiError("Your session has expired. Sign in again.", 401, "session_expired")
    user = conn.execute("SELECT * FROM users WHERE id = ?", (session["user_id"],)).fetchone()
    if not user:
        raise ApiError("Account not found.", 401, "user_not_found")
    now = iso()
    conn.execute("UPDATE sessions SET last_seen = ? WHERE token = ?", (now, token))
    conn.execute(
        "UPDATE devices SET last_seen = ? WHERE user_id = ? AND device_id = ?",
        (now, session["user_id"], session["device_id"]),
    )
    conn.commit()
    return user, session


def is_admin_role(role: str | None) -> bool:
    """Administrator accounts run the library; the owner flag adds the vault.

    ``owner`` remains accepted for databases created by the earlier three-role
    build; those rows are migrated to an administrator with ``is_owner = 1``.
    """
    return role in ("admin", "owner")


def require_owner(conn: sqlite3.Connection, handler: "ApiHandler") -> tuple[sqlite3.Row, sqlite3.Row]:
    user, session = require_auth(conn, handler)
    if not user["is_owner"]:
        raise ApiError("Only the library owner account can open the data vault.", 403, "owner_required")
    return user, session


def reject_owner_review_write(user: sqlite3.Row) -> None:
    if user["is_owner"]:
        raise ApiError(OWNER_REVIEW_MESSAGE, 403, "owner_review_read_only")


def reader_data_for(conn: sqlite3.Connection, user_id: str) -> dict:
    row = conn.execute("SELECT payload, updated_at FROM user_data WHERE user_id = ?", (user_id,)).fetchone()
    if not row:
        return {"data": None, "updatedAt": None}
    try:
        data = json.loads(row["payload"])
    except (TypeError, json.JSONDecodeError):
        data = None
    return {"data": data, "updatedAt": row["updated_at"]}


def save_reader_data(conn: sqlite3.Connection, user_id: str, data: dict) -> str:
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if len(encoded.encode("utf-8")) > MAX_USER_DATA_BYTES:
        raise ApiError("This reader snapshot is too large to store.", 413, "data_too_large")
    now = iso()
    conn.execute(
        """INSERT INTO user_data (user_id, payload, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at""",
        (user_id, encoded, now),
    )
    conn.commit()
    return now


def reader_data_summary(data: dict | None) -> dict:
    if not isinstance(data, dict):
        return {"records": 0, "savedBooks": 0, "readingDays": 0, "notes": 0}
    activity = data.get("readingActivity") if isinstance(data.get("readingActivity"), dict) else {}
    saved = data.get("savedBooks") if isinstance(data.get("savedBooks"), list) else []
    days = data.get("readingDays") if isinstance(data.get("readingDays"), list) else []
    reader_state = data.get("readerState") if isinstance(data.get("readerState"), dict) else {}
    notes = 0
    for record in reader_state.values():
        if isinstance(record, dict) and isinstance(record.get("notes"), dict):
            notes += len(record["notes"])
    return {
        "records": len(activity),
        "savedBooks": len(saved),
        "readingDays": len(days),
        "notes": notes,
    }


def owner_user_record(conn: sqlite3.Connection, target: sqlite3.Row) -> dict:
    stored = reader_data_for(conn, target["id"])
    member = conn.execute("SELECT * FROM academic_members WHERE user_id = ?", (target["id"],)).fetchone()
    loans = [
        academic_loan_public(row)
        for row in conn.execute(
            "SELECT * FROM academic_loans WHERE user_id = ? ORDER BY created_at DESC",
            (target["id"],),
        )
    ]
    sessions = [
        {
            "deviceId": row["device_id"],
            "createdAt": row["created_at"],
            "lastSeenAt": row["last_seen"],
            "expiresAt": row["expires_at"],
        }
        for row in conn.execute(
            "SELECT * FROM sessions WHERE user_id = ? ORDER BY last_seen DESC",
            (target["id"],),
        )
    ]
    return {
        "user": {
            **user_public(target),
            "createdAt": target["created_at"],
            "recoveryPassword": target["recovery_password"],
            "passwordHash": target["password_hash"],
            "securityAnswerHash": target["security_answer_hash"],
        },
        "entitlements": entitlements_for(conn, target["id"]),
        "devices": devices_for(conn, target["id"]),
        "sessions": sessions,
        "orders": orders_for(conn, target["id"]),
        "vouchers": vouchers_for(conn, target["id"]),
        "academicMember": academic_member_public(member) if member else None,
        "academicLoans": loans,
        "readerData": stored["data"],
        "readerDataUpdatedAt": stored["updatedAt"],
        "readerDataSummary": reader_data_summary(stored["data"]),
    }


def owner_users(conn: sqlite3.Connection) -> list[dict]:
    users = conn.execute("SELECT * FROM users ORDER BY created_at").fetchall()
    result = []
    for row in users:
        stored = reader_data_for(conn, row["id"])
        devices = conn.execute("SELECT COUNT(*) AS total FROM devices WHERE user_id = ?", (row["id"],)).fetchone()["total"]
        sessions = conn.execute("SELECT COUNT(*) AS total FROM sessions WHERE user_id = ?", (row["id"],)).fetchone()["total"]
        orders = conn.execute("SELECT COUNT(*) AS total FROM orders WHERE user_id = ?", (row["id"],)).fetchone()["total"]
        result.append({
            **user_public(row),
            "createdAt": row["created_at"],
            "deviceCount": devices,
            "sessionCount": sessions,
            "orderCount": orders,
            "readerDataUpdatedAt": stored["updatedAt"],
            "readerDataSummary": reader_data_summary(stored["data"]),
        })
    return result


def owner_libraries(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM users WHERE role IN ('admin', 'owner') OR is_owner = 1 ORDER BY created_at"
    ).fetchall()
    result = []
    for row in rows:
        library = library_fields_from_row(row)
        result.append({
            "userId": row["id"],
            "librarianName": row["name"],
            "email": row["email"],
            "role": row["role"],
            "owner": bool(row["is_owner"]),
            "createdAt": row["created_at"],
            **library,
            "profileComplete": bool(
                library["libraryType"] and library["libraryName"] and library["libraryCode"]
            ),
        })
    return result


def owner_overview(conn: sqlite3.Connection) -> dict:
    count = lambda table: conn.execute(f"SELECT COUNT(*) AS total FROM {table}").fetchone()["total"]
    role_counts = {
        row["role"]: row["total"]
        for row in conn.execute("SELECT role, COUNT(*) AS total FROM users GROUP BY role")
    }
    active_sessions = conn.execute(
        "SELECT COUNT(*) AS total FROM sessions WHERE expires_at > ?", (iso(),)
    ).fetchone()["total"]
    libraries = owner_libraries(conn)
    return {
        "ok": True,
        "generatedAt": iso(),
        "version": API_VERSION,
        "database": str(DB_PATH),
        "counts": {
            "users": count("users"),
            "sessions": count("sessions"),
            "activeSessions": active_sessions,
            "devices": count("devices"),
            "orders": count("orders"),
            "vouchers": count("vouchers"),
            "academicMembers": count("academic_members"),
            "academicLoans": count("academic_loans"),
            "academicBooks": count("academic_books"),
            "academicResources": count("academic_resources"),
            "readerSnapshots": count("user_data"),
            "librarians": len(libraries),
            "libraryProfiles": sum(
                1 for item in libraries
                if item["libraryType"] or item["libraryName"] or item["libraryCode"]
            ),
        },
        "roles": {
            "student": role_counts.get("student", 0),
            "admin": role_counts.get("admin", 0) + role_counts.get("owner", 0),
            "owner": conn.execute("SELECT COUNT(*) AS total FROM users WHERE is_owner = 1").fetchone()["total"],
        },
        "libraries": libraries,
    }


def owner_export(conn: sqlite3.Connection) -> dict:
    users = conn.execute("SELECT * FROM users ORDER BY created_at").fetchall()
    records = [owner_user_record(conn, row) for row in users]
    profile = academic_profile(conn)
    return {
        "generatedAt": iso(),
        "app": APP_NAME,
        "version": API_VERSION,
        "counts": {
            "users": len(records),
            "orders": conn.execute("SELECT COUNT(*) AS total FROM orders").fetchone()["total"],
            "vouchers": conn.execute("SELECT COUNT(*) AS total FROM vouchers").fetchone()["total"],
            "academicMembers": conn.execute("SELECT COUNT(*) AS total FROM academic_members").fetchone()["total"],
            "academicLoans": conn.execute("SELECT COUNT(*) AS total FROM academic_loans").fetchone()["total"],
        },
        "academicProfile": profile,
        "academicBooks": academic_books_for(conn),
        "academicResources": academic_resources_for(conn, profile["code"]),
        "academicReminders": academic_reminders_for(conn),
        "libraries": owner_libraries(conn),
        "recoveryState": [
            {key: row[key] for key in row.keys() if key != "otp_code"}
            for row in conn.execute("SELECT * FROM recovery_state")
        ],
        "users": records,
    }


# ---------------------------------------------------------------------------
# Premium / voucher logic
# ---------------------------------------------------------------------------


VOUCHER_FIELDS = (
    "voucherCode",
    "voucherCodes",
    "vouchers",
    "couponCode",
    "couponCodes",
    "discountCode",
    "discountCodes",
    "code",
)


def normalize_voucher_code_value(value: object) -> str | None:
    """Return one voucher code, rejecting lists and stacked code strings."""
    if value is None:
        return None
    if isinstance(value, (list, tuple, set, dict)):
        raise ApiError(
            "Only one voucher can be applied per order.",
            400,
            "voucher_multiple",
        )
    if not isinstance(value, str):
        value = str(value)
    code = value.strip()
    if not code:
        return None
    tokens = [token for token in re.split(r"[\s,;]+", code) if token]
    if len(tokens) != 1:
        raise ApiError(
            "Only one voucher can be applied per order.",
            400,
            "voucher_multiple",
        )
    return tokens[0]


def voucher_code_from_payload(payload: dict, primary: str = "voucherCode") -> str | None:
    if not isinstance(payload, dict):
        raise ApiError("Send a valid JSON body.", 400, "bad_request")
    fields = [primary] + [field for field in VOUCHER_FIELDS if field != primary]
    codes: list[str] = []
    for field in fields:
        if field not in payload:
            continue
        code = normalize_voucher_code_value(payload.get(field))
        if code is None:
            continue
        codes.append(code)
        if len(codes) > 1:
            raise ApiError(
                "Only one voucher can be applied per order.",
                400,
                "voucher_multiple",
            )
    return codes[0] if codes else None


def find_voucher(conn: sqlite3.Connection, code: str, user_id: str) -> sqlite3.Row:
    normalized = clean_text(code, 64).upper()
    if not normalized:
        raise ApiError("Enter a voucher code first.", 400, "voucher_missing")
    row = conn.execute("SELECT * FROM vouchers WHERE code = ?", (normalized,)).fetchone()
    if not row or row["user_id"] != user_id:
        raise ApiError("That voucher code is not registered to this account.", 400, "voucher_not_found")
    if row["redeemed_at"]:
        raise ApiError("This voucher has already been used.", 400, "voucher_used")
    expires = parse_iso(row["expires_at"])
    if expires and expires < utc_now():
        raise ApiError("This voucher has expired.", 400, "voucher_expired")
    return row


def ensure_plan_purchasable(
    entitlements: dict,
    plan: dict,
    book_key: str | None,
    now: datetime | None = None,
) -> None:
    """Enforce non-stacking access and same-plan voucher lockout windows."""
    now = now or utc_now()
    if entitlements.get("lifetimeAll"):
        raise ApiError("You already have lifetime all-access.", 409, "already_owned")
    if plan["scope"] == "book":
        existing = entitlements.get("books", {}).get(book_key)
        if existing and (existing.get("lifetime") or not existing.get("expiresAt")):
            raise ApiError("You already have lifetime access to this book.", 409, "already_owned")
    monthly_raw = entitlements.get("monthlyUntil")
    monthly_until = parse_iso(monthly_raw) if monthly_raw else None
    if monthly_until and monthly_until > now:
        until = monthly_until.date().isoformat()
        raise ApiError(
            f"Complete Premium is active until {until}. You already have access to every premium book; "
            "you can choose another plan or use a voucher after it expires.",
            409,
            "access_active",
        )
    if plan["scope"] == "book":
        existing = entitlements.get("books", {}).get(book_key)
        if existing:
            expires = parse_iso(existing.get("expiresAt")) if existing.get("expiresAt") else None
            if not expires or expires > now:
                until = expires.date().isoformat() if expires else "the end of the pass"
                raise ApiError(
                    f"Your 2-week pass for this book is active until {until}. "
                    "You can buy it again or use another voucher after it expires.",
                    409,
                    "book_pass_active",
                )


def quote_plan(
    conn: sqlite3.Connection,
    user_id: str,
    plan_id: str,
    book_key: str | None = None,
    voucher_code_value: str | None = None,
) -> dict:
    plan = PLANS.get(clean_text(plan_id, 32))
    if not plan:
        raise ApiError("Choose a valid premium plan.", 400, "plan_invalid")
    entitlements = entitlements_for(conn, user_id)
    book_key = clean_text(book_key, 160) or None
    if plan["scope"] == "book" and not book_key:
        raise ApiError("Choose a readable premium book first.", 400, "book_missing")
    ensure_plan_purchasable(entitlements, plan, book_key)

    percent = 0
    voucher = None
    voucher_code_value = normalize_voucher_code_value(voucher_code_value)
    if voucher_code_value:
        row = find_voucher(conn, voucher_code_value, user_id)
        percent = normalize_voucher_percent(row["discount_percent"], row["certificate_id"])
        voucher = {
            "code": row["code"],
            "certificateId": row["certificate_id"],
            "discountPercent": percent,
            "expiresAt": row["expires_at"],
        }
    list_price = int(plan["price"])
    total = max(0, round(list_price * (100 - percent) / 100))
    return {
        "plan": plan,
        "bookKey": book_key,
        "listPrice": list_price,
        "percent": percent,
        "discount": list_price - total,
        "total": total,
        "voucher": voucher,
    }


def apply_purchase(conn: sqlite3.Connection, user_id: str, quote: dict) -> dict:
    purchaser = conn.execute("SELECT is_owner FROM users WHERE id = ?", (user_id,)).fetchone()
    if purchaser and purchaser["is_owner"]:
        raise ApiError(OWNER_REVIEW_MESSAGE, 403, "owner_review_read_only")
    now_dt = utc_now()
    now = iso(now_dt)
    plan = quote["plan"]
    order_id = f"order-{secrets.token_hex(8)}"
    conn.execute("BEGIN IMMEDIATE")
    try:
        # Re-check inside the write transaction so two simultaneous tabs cannot
        # stack a second plan before the first purchase becomes visible.
        entitlements = entitlements_for(conn, user_id)
        ensure_plan_purchasable(entitlements, plan, quote["bookKey"], now_dt)
        if plan["scope"] == "all":
            window_until = iso(now_dt + timedelta(days=plan["durationDays"]))
            conn.execute(
                """INSERT INTO entitlements (user_id, monthly_until, lifetime_all, updated_at)
                   VALUES (?, ?, 0, ?)
                   ON CONFLICT(user_id) DO UPDATE SET
                       monthly_until = excluded.monthly_until,
                       updated_at = excluded.updated_at""",
                (user_id, window_until, now),
            )
        else:
            book_key = quote["bookKey"]
            expires_at = iso(now_dt + timedelta(days=plan["durationDays"]))
            conn.execute(
                """INSERT INTO book_entitlements (user_id, book_key, purchased_at, price_paid, expires_at)
                   VALUES (?, ?, ?, ?, ?)
                   ON CONFLICT(user_id, book_key) DO UPDATE SET
                       purchased_at = excluded.purchased_at,
                       price_paid = excluded.price_paid,
                       expires_at = excluded.expires_at""",
                (user_id, book_key, now, quote["total"], expires_at),
            )
        conn.execute(
            """INSERT INTO orders
               (id, user_id, plan_id, book_key, list_price, discount_percent, amount, voucher_code, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'demo-paid', ?)""",
            (
                order_id,
                user_id,
                plan["id"],
                quote["bookKey"],
                quote["listPrice"],
                quote["percent"],
                quote["total"],
                quote["voucher"]["code"] if quote["voucher"] else None,
                now,
            ),
        )
        if quote["voucher"]:
            updated = conn.execute(
                """UPDATE vouchers SET redeemed_at = ?, order_id = ?, plan_id = ?, book_key = ?
                   WHERE code = ? AND user_id = ? AND redeemed_at IS NULL""",
                (
                    now,
                    order_id,
                    plan["id"],
                    quote["bookKey"],
                    quote["voucher"]["code"],
                    user_id,
                ),
            )
            if updated.rowcount != 1:
                raise ApiError("This voucher was already used.", 409, "voucher_used")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return {
        "id": order_id,
        "userId": user_id,
        "planId": plan["id"],
        "bookKey": quote["bookKey"],
        "listPrice": quote["listPrice"],
        "discountPercent": quote["percent"],
        "amount": quote["total"],
        "voucherCode": quote["voucher"]["code"] if quote["voucher"] else None,
        "status": "demo-paid",
        "createdAt": now,
    }


def issue_voucher(conn: sqlite3.Connection, user: sqlite3.Row, certificate_id: str) -> dict:
    reject_owner_review_write(user)
    certificate_id = clean_text(certificate_id, 160)
    if not certificate_id or not certificate_id.startswith("certificate-"):
        raise ApiError("A valid certificate ID is required.", 400, "certificate_invalid")
    existing = conn.execute("SELECT * FROM vouchers WHERE certificate_id = ?", (certificate_id,)).fetchone()
    if existing:
        if existing["user_id"] != user["id"]:
            raise ApiError("That certificate belongs to another account.", 409, "certificate_owned")
        return next(item for item in vouchers_for(conn, user["id"]) if item["code"] == existing["code"])

    now = utc_now()
    code = voucher_code(certificate_id)
    percent = voucher_percent(certificate_id)
    expires_at = iso(now + timedelta(days=VOUCHER_VALID_DAYS))
    conn.execute(
        """INSERT INTO vouchers
           (code, certificate_id, user_id, email, discount_percent, issued_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (code, certificate_id, user["id"], user["email"], percent, iso(now), expires_at),
    )
    conn.commit()
    return next(item for item in vouchers_for(conn, user["id"]) if item["code"] == code)


# ---------------------------------------------------------------------------
# Hindi text proxy
# ---------------------------------------------------------------------------


def hindi_book(key: str) -> dict | None:
    return next((book for book in HINDI_BOOKS if book["key"] == key), None)


def public_hindi_book(book: dict) -> dict:
    return {
        "key": book["key"],
        "title": book["title"],
        "category": book["category"],
        "summary": book["summary"],
        "sourceUrl": book.get("sourceUrl", ""),
        "coverUrl": "",
        "archiveId": book.get("archiveId"),
        "available": bool(book.get("archiveId")),
        "textUrl": f"/api/hindi/text/{book['key']}" if book.get("archiveId") else None,
        "language": "hi",
    }


def load_hindi_text(conn: sqlite3.Connection, book: dict, refresh: bool = False) -> dict:
    key = book["key"]
    if not book.get("archiveId"):
        raise ApiError("This title is available through an external source.", 404, "hindi_external")

    fixture = HINDI_FIXTURES / f"{key}.txt" if HINDI_FIXTURES else None
    if fixture and fixture.is_file():
        content = fixture.read_text(encoding="utf-8", errors="replace")
        return {
            "key": key,
            "title": book["title"],
            "text": content,
            "source": "fixture",
            "sourceUrl": book.get("sourceUrl", ""),
            "cached": False,
            "fetchedAt": iso(),
        }

    cached = conn.execute("SELECT * FROM hindi_texts WHERE book_key = ?", (key,)).fetchone()
    if cached and not refresh:
        fetched = parse_iso(cached["fetched_at"])
        if fetched and fetched > utc_now() - timedelta(days=HINDI_CACHE_DAYS):
            return {
                "key": key,
                "title": book["title"],
                "text": cached["content"],
                "source": "cache",
                "sourceUrl": book.get("sourceUrl", ""),
                "cached": True,
                "fetchedAt": cached["fetched_at"],
            }

    source_url = (
        "https://archive.org/download/"
        + urllib.parse.quote(book["archiveId"], safe="")
        + "/"
        + urllib.parse.quote(book["archiveFile"], safe="")
    )
    request = urllib.request.Request(source_url, headers={"User-Agent": HINDI_USER_AGENT, "Accept": "text/plain"})
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            raw = response.read(MAX_HINDI_BYTES + 1)
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        if cached:
            return {
                "key": key,
                "title": book["title"],
                "text": cached["content"],
                "source": "stale-cache",
                "sourceUrl": book.get("sourceUrl", ""),
                "cached": True,
                "fetchedAt": cached["fetched_at"],
            }
        raise ApiError(f"The source text could not be downloaded: {error}", 502, "hindi_unavailable")
    if len(raw) > MAX_HINDI_BYTES:
        raise ApiError("This text is larger than the local proxy limit.", 413, "hindi_too_large")
    content = raw.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")
    conn.execute(
        "INSERT INTO hindi_texts (book_key, content, source_url, fetched_at) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(book_key) DO UPDATE SET content = excluded.content, source_url = excluded.source_url, fetched_at = excluded.fetched_at",
        (key, content, source_url, iso()),
    )
    conn.commit()
    return {
        "key": key,
        "title": book["title"],
        "text": content,
        "source": "archive.org",
        "sourceUrl": book.get("sourceUrl", ""),
        "cached": False,
        "fetchedAt": iso(),
    }


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------


class ApiHandler(BaseHTTPRequestHandler):
    server_version = f"ScholarScroll/{API_VERSION}"
    protocol_version = "HTTP/1.1"

    # -- helpers ---------------------------------------------------------

    def send_cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Max-Age", "86400")

    def send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_cors()
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_text(self, status: int, body: str) -> None:
        data = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_cors()
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def send_error_json(self, error: ApiError) -> None:
        self.send_json(error.status, {"error": error.message, "code": error.code})

    def _read_body(self) -> bytes:
        """Read and cache the request body exactly once.

        Heartbeats and other fire-and-forget POSTs still carry a body, so it has
        to be drained even when the handler never inspects the payload. Leaving
        bytes in the socket would be parsed as the next request line.
        """
        if getattr(self, "_body_raw", None) is not None:
            return self._body_raw
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_JSON_BODY:
            raise ApiError("Request body is too large.", 413, "body_too_large")
        self._body_raw = self.rfile.read(length) if length > 0 else b""
        return self._body_raw

    def read_json(self) -> dict:
        if getattr(self, "_cached_body", None) is not None:
            return self._cached_body
        raw = self._read_body()
        if not raw:
            self._cached_body = {}
            return self._cached_body
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ApiError("Send a valid JSON body.", 400, "json_invalid")
        if not isinstance(payload, dict):
            raise ApiError("Send a JSON object.", 400, "json_invalid")
        self._cached_body = payload
        return payload

    def log_message(self, fmt: str, *args) -> None:  # noqa: A003 - stdlib signature
        sys.stdout.write("%s  %s\n" % (self.log_date_time_string(), fmt % args))

    # -- routing ---------------------------------------------------------

    def handle(self) -> None:
        # Browsers routinely drop idle keep-alive sockets; treat that as normal
        # instead of letting socketserver print a traceback for every close.
        try:
            super().handle()
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
            pass

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self) -> None:  # noqa: N802
        self.route("HEAD")

    def do_GET(self) -> None:  # noqa: N802
        self.route("GET")

    def do_POST(self) -> None:  # noqa: N802
        self.route("POST")

    def do_DELETE(self) -> None:  # noqa: N802
        self.route("DELETE")

    def route(self, method: str) -> None:
        # A keep-alive connection reuses this handler instance, so per-request
        # body caches must be reset before the next request is dispatched.
        self._body_raw = None
        self._cached_body = None
        # Throttled internally: the first request after the daily rollover
        # writes a fresh snapshot and prunes old ones.
        backup_database()
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        query = urllib.parse.parse_qs(parsed.query)
        try:
            if path == "/api/health":
                self.send_json(
                    200,
                    {
                        "ok": True,
                        "service": APP_NAME,
                        "version": API_VERSION,
                        "serverTime": iso(),
                        "maxDevices": MAX_DEVICES,
                        "hindiBooks": len(HINDI_BOOKS),
                        "features": ["auth", "devices", "premium", "vouchers", "hindi", "academic", "reader-data", "owner-vault"],
                        "emailDelivery": email_delivery_mode(),
                    },
                )
                return

            if path == "/api/premium/plans":
                self.send_json(200, {"plans": list(PLANS.values())})
                return

            if path == "/api/hindi/books":
                self.send_json(200, {"books": [public_hindi_book(book) for book in HINDI_BOOKS]})
                return

            if path.startswith("/api/hindi/text/"):
                key = path.rsplit("/", 1)[-1]
                book = hindi_book(key)
                if not book:
                    raise ApiError("Hindi title not found.", 404, "hindi_not_found")
                conn = connect()
                try:
                    payload = load_hindi_text(conn, book, refresh=query.get("refresh", ["0"])[0] == "1")
                finally:
                    conn.close()
                # The browser reader expects plain text; the JSON shape is kept
                # for API clients and tests.
                if query.get("raw", ["0"])[0] == "1":
                    self.send_text(200, payload["text"])
                else:
                    self.send_json(200, payload)
                return

            if path.startswith("/api/"):
                conn = connect()
                try:
                    self.handle_api(method, path, query, conn)
                finally:
                    conn.close()
                return

            if method in ("GET", "HEAD"):
                self.serve_static(path)
                return

            raise ApiError("Not found.", 404, "not_found")
        except ApiError as error:
            self.send_error_json(error)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as error:  # pragma: no cover - defensive
            traceback.print_exc()
            self.send_json(500, {"error": f"Server error: {error}", "code": "server_error"})
        finally:
            if method in ("POST", "PUT", "PATCH", "DELETE"):
                try:
                    self._read_body()
                except Exception:
                    pass

    def handle_api(self, method: str, path: str, query: dict, conn: sqlite3.Connection) -> None:
        parts = [part for part in path.strip("/").split("/") if part]

        # ---- auth ------------------------------------------------------
        if path == "/api/auth/register" and method == "POST":
            payload = self.read_json()
            name = clean_text(payload.get("name"), 80)
            email = clean_text(payload.get("email"), 160).lower()
            password = str(payload.get("password") or "")
            if len(name) < 2:
                raise ApiError("Enter your name.", 400, "name_invalid")
            if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
                raise ApiError("Enter a valid email address.", 400, "email_invalid")
            if len(password) < 8:
                raise ApiError("Use a password of at least 8 characters.", 400, "password_short")
            role = clean_text(payload.get("role"), 24).lower()
            if role not in ("student", "admin"):
                role = "student"
            library = {}
            if role == "admin":
                if LIBRARIAN_INVITE_CODE:
                    supplied = str(payload.get("inviteCode") or "").strip().encode("utf-8")
                    if not secrets.compare_digest(supplied, LIBRARIAN_INVITE_CODE.encode("utf-8")):
                        raise ApiError("That librarian invite code is not correct.", 403, "invite_invalid")
                elif not LIBRARIAN_SIGNUP_OPEN:
                    raise ApiError(
                        "Librarian accounts are created by the library owner. "
                        "Ask the owner for the librarian invite code, or register as a student reader.",
                        403,
                        "librarian_signup_disabled",
                    )
                library = validate_library_profile(payload)
            security_question = clean_text(payload.get("securityQuestion"), 160)
            security_answer = str(payload.get("securityAnswer") or "")
            if not security_question or not normalize_answer(security_answer):
                raise ApiError("Choose a security question and save your answer.", 400, "security_required")
            existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
            if existing:
                raise ApiError("An account already exists for this email.", 409, "email_exists")
            user_id = f"user-{secrets.token_hex(8)}"
            now = iso()
            conn.execute(
                """INSERT INTO users
                   (id, name, email, password_hash, role, security_question,
                    security_answer_hash, recovery_password, library_type, library_name,
                    library_code, library_contact, library_location, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    user_id, name, email, hash_password(password), role, security_question,
                    hash_answer(security_answer), password,
                    library.get("libraryType", ""), library.get("libraryName", ""),
                    library.get("libraryCode", ""), library.get("libraryContact", ""),
                    library.get("libraryLocation", ""), now,
                ),
            )
            conn.execute(
                "INSERT INTO entitlements (user_id, monthly_until, lifetime_all, updated_at) VALUES (?, NULL, 0, ?)",
                (user_id, now),
            )
            device_id = clean_text(payload.get("deviceId"), 120) or f"web-{secrets.token_hex(6)}"
            label = clean_text(payload.get("deviceLabel"), 120) or "Web browser"
            token, evicted = register_device(conn, user_id, device_id, label)
            conn.commit()
            self.send_json(201, session_payload(conn, user_id, token, evicted))
            return

        if path == "/api/auth/login" and method == "POST":
            payload = self.read_json()
            email = clean_text(payload.get("email"), 160).lower()
            password = str(payload.get("password") or "")
            if login_throttled(email):
                raise ApiError(
                    "Too many sign-in attempts. Please wait a few minutes and try again.",
                    429,
                    "login_throttled",
                )
            user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if not user or not verify_password(password, user["password_hash"]):
                record_login_failure(email)
                raise ApiError("The email or password is incorrect.", 401, "credentials_invalid")
            clear_login_failures(email)
            device_id = clean_text(payload.get("deviceId"), 120) or f"web-{secrets.token_hex(6)}"
            label = clean_text(payload.get("deviceLabel"), 120) or "Web browser"
            token, evicted = register_device(conn, user["id"], device_id, label)
            conn.commit()
            self.send_json(200, session_payload(conn, user["id"], token, evicted))
            return

        if path == "/api/auth/logout" and method == "POST":
            user, session = require_auth(conn, self)
            conn.execute("DELETE FROM sessions WHERE token = ?", (session["token"],))
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        # ---- account recovery ------------------------------------------
        if path == "/api/auth/recovery/question" and method == "POST":
            payload = self.read_json()
            email = clean_text(payload.get("email"), 160).lower()
            user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if not user:
                raise ApiError("No ScholarScroll account uses that email address.", 404, "user_not_found")
            if recovery_locked(conn, email):
                raise ApiError(AUTH_LOCK_MESSAGE, 429, "account_locked")
            self.send_json(200, {
                "email": email,
                "securityQuestion": user["security_question"] or "What is your favourite book?",
                "hasSecurityQuestion": bool(user["security_answer_hash"]),
            })
            return

        if path == "/api/auth/recovery/verify" and method == "POST":
            payload = self.read_json()
            email = clean_text(payload.get("email"), 160).lower()
            answer = str(payload.get("securityAnswer") or "")
            user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if not user:
                raise ApiError("No ScholarScroll account uses that email address.", 404, "user_not_found")
            if recovery_locked(conn, email):
                raise ApiError(AUTH_LOCK_MESSAGE, 429, "account_locked")
            if not user["security_answer_hash"]:
                raise ApiError("This account has no security question. Ask your librarian for help.", 409, "security_missing")
            if not secrets.compare_digest(hash_answer(answer), user["security_answer_hash"]):
                if record_recovery_failure(conn, email):
                    raise ApiError(AUTH_LOCK_MESSAGE, 429, "account_locked")
                remaining = max(0, AUTH_MAX_FAILURES - int(recovery_state(conn, email)["failed_attempts"] or 0))
                raise ApiError(f"That answer did not match. {remaining} attempts left before a day-long lock.", 400, "answer_invalid")
            password = user["recovery_password"]
            if not password:
                raise ApiError("The saved password is unavailable. Ask your librarian to share it.", 409, "password_unavailable")
            clear_recovery_state(conn, email)
            self.send_json(200, {"ok": True, "user": user_public(user), "password": password})
            return

        if path == "/api/auth/recovery/otp" and method == "POST":
            payload = self.read_json()
            email = clean_text(payload.get("email"), 160).lower()
            user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if not user:
                raise ApiError("No ScholarScroll account uses that email address.", 404, "user_not_found")
            if recovery_locked(conn, email):
                raise ApiError(AUTH_LOCK_MESSAGE, 429, "account_locked")
            state = recovery_state(conn, email)
            sent = int(state["otp_sent_count"] or 0)
            if sent >= OTP_MAX_SENDS:
                lock_recovery(conn, email)
                raise ApiError(AUTH_LOCK_MESSAGE, 429, "account_locked")
            last = parse_iso(state["otp_last_sent_at"])
            if last:
                wait = OTP_COOLDOWN_SECONDS - int((utc_now() - last).total_seconds())
                if wait > 0:
                    raise ApiError(f"Please wait {wait} seconds before requesting another code.", 429, "otp_cooldown")
            if email_delivery_mode() == "simulated" and not OTP_ECHO:
                raise ApiError(
                    "Password recovery email is not configured on this server. "
                    "Ask the librarian to share your password.",
                    503,
                    "otp_unavailable",
                )
            code = f"{secrets.randbelow(900000) + 100000}"
            now_dt = utc_now()
            expires = now_dt + timedelta(seconds=OTP_TTL_SECONDS)
            conn.execute(
                """UPDATE recovery_state
                   SET otp_code = ?, otp_created_at = ?, otp_expires_at = ?,
                       otp_sent_count = ?, otp_last_sent_at = ?, otp_attempts = 0
                   WHERE email = ?""",
                (code, iso(now_dt), iso(expires), sent + 1, iso(now_dt), email),
            )
            delivery = send_reminder_email(
                email,
                "Your ScholarScroll password recovery code",
                f"Your one-time code is {code}. It expires in 3 minutes. "
                "If you did not request this, ignore this email.",
            )
            if delivery == "failed" and not OTP_ECHO:
                # A provider outage must not burn the reader's send quota or
                # start the 30-second cooldown; roll back and let them retry.
                conn.rollback()
                raise ApiError(
                    "The recovery email could not be sent. Try again later or ask the librarian for help.",
                    502,
                    "otp_delivery_failed",
                )
            conn.commit()
            response = {
                "email": email,
                "sentCount": sent + 1,
                "remaining": max(0, OTP_MAX_SENDS - (sent + 1)),
                "expiresAt": iso(expires),
                "delivery": delivery,
            }
            # Only the local demo exposes the code in the response. A public
            # server sends it to the registered mailbox and never returns it.
            if OTP_ECHO:
                response["otp"] = code
            self.send_json(200, response)
            return

        if path == "/api/auth/recovery/otp/verify" and method == "POST":
            payload = self.read_json()
            email = clean_text(payload.get("email"), 160).lower()
            entered = clean_text(payload.get("otp"), 12)
            user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if not user:
                raise ApiError("No ScholarScroll account uses that email address.", 404, "user_not_found")
            if recovery_locked(conn, email):
                raise ApiError(AUTH_LOCK_MESSAGE, 429, "account_locked")
            state = recovery_state(conn, email)
            expires = parse_iso(state["otp_expires_at"])
            if not state["otp_code"] or not expires or expires <= utc_now():
                raise ApiError("That code has expired. Request another one.", 400, "otp_expired")
            if not secrets.compare_digest(str(state["otp_code"]), entered):
                attempts = int(state["otp_attempts"] or 0) + 1
                if attempts >= 3:
                    lock_recovery(conn, email)
                    raise ApiError(AUTH_LOCK_MESSAGE, 429, "account_locked")
                conn.execute(
                    "UPDATE recovery_state SET otp_attempts = ? WHERE email = ?",
                    (attempts, email),
                )
                conn.commit()
                raise ApiError(f"That code is not correct. {3 - attempts} attempts left.", 400, "otp_invalid")
            password = user["recovery_password"]
            if not password:
                raise ApiError("The saved password is unavailable. Ask your librarian to share it.", 409, "password_unavailable")
            clear_recovery_state(conn, email)
            self.send_json(200, {"ok": True, "user": user_public(user), "password": password})
            return

        # ---- librarian access to a member's saved password -------------
        if len(parts) == 4 and parts[0] == "api" and parts[1] == "members" and parts[3] == "credentials" and method == "GET":
            viewer, _ = require_auth(conn, self)
            if not is_admin_role(viewer["role"]):
                raise ApiError("Only a librarian can view a member's saved password.", 403, "forbidden")
            target = conn.execute("SELECT * FROM users WHERE id = ?", (parts[2],)).fetchone()
            if not target:
                raise ApiError("That reader account was not found.", 404, "user_not_found")
            membership = conn.execute(
                "SELECT * FROM academic_members WHERE user_id = ? AND status != 'removed'",
                (target["id"],),
            ).fetchone()
            if not membership:
                raise ApiError("That reader is not connected to your library.", 403, "not_your_member")
            self.send_json(200, {
                "userId": target["id"],
                "name": target["name"],
                "email": target["email"],
                "password": target["recovery_password"],
            })
            return

        if path == "/api/me" and method == "GET":
            user, session = require_auth(conn, self)
            payload = session_payload(conn, user["id"])
            payload["session"] = {"deviceId": session["device_id"], "createdAt": session["created_at"]}
            self.send_json(200, payload)
            return

        if path == "/api/me/library" and method == "POST":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError(
                    "Only an administrator or librarian account can update library details.",
                    403,
                    "admin_required",
                )
            library = validate_library_profile(self.read_json())
            conn.execute(
                """UPDATE users
                   SET library_type = ?, library_name = ?, library_code = ?,
                       library_contact = ?, library_location = ?
                   WHERE id = ?""",
                (
                    library["libraryType"], library["libraryName"], library["libraryCode"],
                    library["libraryContact"], library["libraryLocation"], user["id"],
                ),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
            self.send_json(200, {"ok": True, "user": user_public(updated)})
            return

        # ---- reader data mirror ----------------------------------------
        if path == "/api/me/data" and method == "GET":
            user, _ = require_auth(conn, self)
            stored = reader_data_for(conn, user["id"])
            self.send_json(200, {"ok": True, **stored})
            return

        if path == "/api/me/data" and method == "POST":
            user, _ = require_auth(conn, self)
            if user["is_owner"]:
                stored = reader_data_for(conn, user["id"])
                self.send_json(
                    200,
                    {
                        "ok": True,
                        "updatedAt": stored["updatedAt"],
                        "summary": reader_data_summary(stored["data"]),
                        "reviewOnly": True,
                    },
                )
                return
            payload = self.read_json()
            data = payload.get("data")
            if not isinstance(data, dict):
                raise ApiError("Send the reader snapshot as a JSON object.", 400, "data_invalid")
            updated_at = save_reader_data(conn, user["id"], data)
            self.send_json(200, {"ok": True, "updatedAt": updated_at, "summary": reader_data_summary(data)})
            return

        # ---- owner-only data vault -------------------------------------
        if path == "/api/owner/overview" and method == "GET":
            require_owner(conn, self)
            self.send_json(200, owner_overview(conn))
            return

        if path == "/api/owner/users" and method == "GET":
            require_owner(conn, self)
            self.send_json(200, {"users": owner_users(conn), "generatedAt": iso()})
            return

        if path.startswith("/api/owner/users/") and method == "GET":
            require_owner(conn, self)
            parts = [part for part in path.strip("/").split("/") if part]
            if len(parts) != 4:
                raise ApiError("Owner route not found.", 404, "not_found")
            target = conn.execute("SELECT * FROM users WHERE id = ?", (parts[3],)).fetchone()
            if not target:
                raise ApiError("That reader account was not found.", 404, "user_not_found")
            self.send_json(200, {"ok": True, "record": owner_user_record(conn, target)})
            return

        if path == "/api/owner/export" and method == "GET":
            require_owner(conn, self)
            self.send_json(200, owner_export(conn))
            return

        # ---- devices ---------------------------------------------------
        if path == "/api/devices" and method == "GET":
            user, _ = require_auth(conn, self)
            self.send_json(200, {"devices": devices_for(conn, user["id"]), "maxDevices": MAX_DEVICES})
            return

        if path == "/api/devices/heartbeat" and method == "POST":
            user, session = require_auth(conn, self)
            self.send_json(
                200,
                {
                    "ok": True,
                    "devices": devices_for(conn, user["id"]),
                    "entitlements": entitlements_for(conn, user["id"]),
                    "vouchers": vouchers_for(conn, user["id"]),
                    "currentDeviceId": session["device_id"],
                },
            )
            return

        if path.startswith("/api/devices/") and method == "DELETE":
            user, session = require_auth(conn, self)
            device_row_id = path.rsplit("/", 1)[-1]
            target = conn.execute(
                "SELECT * FROM devices WHERE id = ? AND user_id = ?",
                (device_row_id, user["id"]),
            ).fetchone()
            if not target:
                raise ApiError("That device is not connected.", 404, "device_not_found")
            if target["device_id"] == session["device_id"]:
                raise ApiError("You cannot disconnect the device you are using.", 400, "device_current")
            conn.execute("DELETE FROM sessions WHERE user_id = ? AND device_id = ?", (user["id"], target["device_id"]))
            conn.execute("DELETE FROM devices WHERE id = ?", (target["id"],))
            conn.commit()
            self.send_json(200, {"ok": True, "devices": devices_for(conn, user["id"])})
            return

        # ---- academic circulation -------------------------------------
        if path == "/api/academic/state" and method == "GET":
            # Public visitors may read the shelf and aggregate copy counts.
            # Loans, the roster, reminders and code-gated resources are only
            # returned to a signed-in reader or librarian.
            profile = academic_profile(conn)
            header = self.headers.get("Authorization", "")
            has_bearer = header.lower().startswith("bearer ") and header[7:].strip()
            member = None
            members: list[dict] = []
            resources: list[dict] = []
            reminders: list[dict] = []
            loans: list[dict] = []
            role = "guest"
            if has_bearer:
                user, _ = require_auth(conn, self)
                role = user["role"]
                is_admin = is_admin_role(role)
                loans = academic_loans_for(conn, None if is_admin else user["id"])
                if is_admin:
                    members = academic_members_for(conn)
                    resources = academic_resources_for(conn, profile["code"])
                    reminders = academic_reminders_for(conn)
                else:
                    row = academic_member_for(conn, user["id"])
                    if row and row["status"] != "removed":
                        conn.execute(
                            "UPDATE academic_members SET last_access_at = ? WHERE user_id = ?",
                            (iso(), user["id"]),
                        )
                        conn.commit()
                        member = academic_member_public(
                            conn.execute("SELECT * FROM academic_members WHERE user_id = ?", (user["id"],)).fetchone()
                        )
                        resources = academic_resources_for(conn, member["libraryCode"])
                    reminders = academic_reminders_for(conn, user["id"])
            books = academic_books_for(conn)
            if not is_admin_role(role):
                # A desk-published digital edition is only readable through an
                # active loan, so never hand its file URL to guests or readers
                # who have not been approved. Bundled open-access titles are
                # served by the client and are not part of this list.
                allowed_digital = set()
                now = utc_now()
                for loan in loans:
                    if loan.get("format") != "digital" or loan.get("status") != "active":
                        continue
                    if loan.get("returnedAt"):
                        continue
                    due = parse_iso(loan.get("dueAt"))
                    if due and due < now:
                        continue
                    if loan.get("bookKey"):
                        allowed_digital.add(loan["bookKey"])
                books = [
                    (
                        {**book, "digitalUrl": "", "digitalLabel": ""}
                        if book.get("digitalUrl") and book.get("key") not in allowed_digital
                        else book
                    )
                    for book in books
                ]
            self.send_json(
                200,
                {
                    "profile": profile,
                    "books": books,
                    "loans": loans,
                    "counts": academic_issued_counts(conn),
                    "member": member,
                    "members": members,
                    "resources": resources,
                    "reminders": reminders,
                    "role": role,
                },
            )
            return

        if path == "/api/academic/books" and method == "POST":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError("Only a librarian can publish academic titles.", 403, "admin_required")
            payload = self.read_json()
            book = payload.get("book")
            if not isinstance(book, dict):
                raise ApiError("A book record is required.", 400, "book_invalid")
            key = clean_text(book.get("key"), 120)
            title = clean_text(book.get("title"), 160)
            author = clean_text(book.get("author"), 140)
            if not key or len(title) < 2 or len(author) < 2:
                raise ApiError("A key, title and author are required.", 400, "book_invalid")
            book["key"] = key
            book["title"] = title
            book["author"] = author
            book.setdefault("source", "academic")
            conn.execute(
                """INSERT INTO academic_books (key, payload, created_by, created_at)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(key) DO UPDATE SET payload = excluded.payload""",
                (key, json.dumps(book, ensure_ascii=False), user["id"], iso()),
            )
            conn.commit()
            self.send_json(201, {"ok": True, "book": book})
            return

        if path.startswith("/api/academic/books/") and method == "DELETE":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError("Only a librarian can remove academic titles.", 403, "admin_required")
            key = path.rsplit("/", 1)[-1]
            open_loans = conn.execute(
                "SELECT COUNT(*) AS total FROM academic_loans WHERE book_key = ? AND status IN ('requested', 'active')",
                (key,),
            ).fetchone()["total"]
            if open_loans:
                raise ApiError("This title still has open requests or loans.", 409, "book_has_loans")
            conn.execute("DELETE FROM academic_books WHERE key = ?", (key,))
            conn.commit()
            self.send_json(200, {"ok": True, "key": key})
            return

        if path == "/api/academic/profile" and method == "POST":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError("Only a librarian can change the circulation policy.", 403, "admin_required")
            payload = self.read_json()
            profile = payload.get("profile") if isinstance(payload.get("profile"), dict) else payload
            name = clean_text(profile.get("name"), 120)
            kind = clean_text(profile.get("kind"), 60) or "College library"
            code = re.sub(r"[^A-Z0-9-]", "", clean_text(profile.get("code"), 30).upper()) or "LIB-01"
            pattern = clean_text(profile.get("erpPattern"), 120) or DEFAULT_ACADEMIC_PROFILE["erp_pattern"]
            hint = clean_text(profile.get("erpHint"), 120) or DEFAULT_ACADEMIC_PROFILE["erp_hint"]
            email = clean_text(profile.get("contactEmail"), 160)
            try:
                re.compile(pattern)
            except re.error:
                raise ApiError("The ERP pattern is not a valid regular expression.", 400, "erp_pattern_invalid")
            if not name:
                raise ApiError("A library name is required.", 400, "profile_invalid")
            if email and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
                raise ApiError("Enter a valid contact email address.", 400, "email_invalid")
            loan_days = max(1, min(90, as_int(profile.get("defaultLoanDays") or 14, 14)))
            fine = max(0, min(100, as_int(profile.get("finePerDay") or 0, 0)))
            max_loans = max(1, min(20, as_int(profile.get("maxLoans") or 4, 4)))
            reminder_days = max(1, min(7, as_int(profile.get("reminderDaysBefore") or 2, 2)))
            previous = academic_profile(conn)
            now = iso()
            conn.execute(
                """UPDATE academic_profile
                   SET name = ?, kind = ?, code = ?, erp_pattern = ?, erp_hint = ?,
                       default_loan_days = ?, fine_per_day = ?, contact_email = ?,
                       max_loans = ?, reminder_days_before = ?, updated_at = ?
                   WHERE id = 1""",
                (name, kind, code, pattern, hint, loan_days, fine, email, max_loans, reminder_days, now),
            )
            if code != previous["code"]:
                # Existing members keep their membership when the librarian
                # rotates the join code, and published resources stay visible.
                conn.execute(
                    "UPDATE academic_members SET library_code = ? WHERE status = 'active'",
                    (code,),
                )
                conn.execute(
                    "UPDATE academic_resources SET library_code = ?",
                    (code,),
                )
                conn.execute(
                    "UPDATE academic_loans SET library_code = ? WHERE status IN ('requested', 'active')",
                    (code,),
                )
            conn.commit()
            self.send_json(200, {"ok": True, "profile": academic_profile(conn)})
            return

        # ---- academic membership, roster and code-gated resources ------
        if path == "/api/academic/join" and method == "POST":
            user, _ = require_auth(conn, self)
            reject_owner_review_write(user)
            payload = self.read_json()
            profile = academic_profile(conn)
            kind = str(profile.get("kind") or "").lower()
            default_role = "school" if "school" in kind else "public" if "public" in kind else "college"
            role = clean_text(payload.get("role") or payload.get("memberRole"), 20)
            role = role if role in ("school", "college", "public") else default_role
            name = clean_text(payload.get("studentName") or user["name"], 50)
            email = clean_text(payload.get("email") or user["email"], 160).lower()
            code = re.sub(r"[^A-Z0-9-]", "", clean_text(payload.get("libraryCode"), 30).upper())
            class_name = clean_text(payload.get("className"), 10)
            section = clean_text(payload.get("section"), 3).upper()
            branch = clean_text(payload.get("branch"), 50)
            erp_id = clean_text(payload.get("erpId"), 32).upper()
            card_number = re.sub(r"[^A-Z0-9-]", "", clean_text(payload.get("cardNumber"), 24).upper())
            reminders_enabled = 0 if payload.get("remindersEnabled") is False else 1

            if not re.match(r"^[A-Za-z][A-Za-z .'-]{2,49}$", name):
                raise ApiError("Use 3-50 letters, spaces, apostrophes, dots or hyphens for the name.", 400, "name_invalid")
            if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
                raise ApiError("Enter a valid email address.", 400, "email_invalid")
            if not code:
                raise ApiError("Enter the join code your librarian shared.", 400, "code_required")
            if code != profile["code"]:
                raise ApiError("That join code does not match this library.", 403, "code_invalid")
            if role == "school":
                if not re.match(r"^(?:[1-9]|1[0-2]|KG|LKG|UKG)$", class_name, re.I):
                    raise ApiError("Enter a class from 1 to 12.", 400, "class_invalid")
                if not re.match(r"^[A-Z0-9]{1,3}$", section):
                    raise ApiError("Enter a section, for example A.", 400, "section_invalid")
            elif role == "college":
                if len(branch) < 2:
                    raise ApiError("Enter your branch or programme.", 400, "branch_invalid")
                if not re.match(r"^[A-Z0-9]{1,3}$", section):
                    raise ApiError("Enter a section, for example A.", 400, "section_invalid")
                try:
                    if not re.match(profile["erpPattern"], erp_id):
                        raise ApiError(f"Enter an ERP ID like {profile['erpHint']}.", 400, "erp_invalid")
                except re.error:
                    raise ApiError("The library ERP pattern is invalid. Ask the librarian to fix it.", 500, "erp_pattern_invalid")
            else:
                if not re.match(r"^[A-Z0-9-]{4,24}$", card_number):
                    raise ApiError("Enter a library card or membership number.", 400, "card_invalid")

            existing = academic_member_for(conn, user["id"])
            now = iso()
            member_id = existing["id"] if existing else f"academic-member-{secrets.token_hex(8)}"
            joined_at = existing["joined_at"] if existing and existing["status"] != "removed" else now
            verified = 0 if (not existing or existing["status"] == "removed") else existing["verified"]
            conn.execute(
                """INSERT INTO academic_members
                   (id, user_id, library_code, name, email, role, class_name, section, branch,
                    erp_id, card_number, reminders_enabled, verified, status, joined_at, last_access_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
                   ON CONFLICT(user_id) DO UPDATE SET
                     library_code = excluded.library_code, name = excluded.name, email = excluded.email,
                     role = excluded.role, class_name = excluded.class_name, section = excluded.section,
                     branch = excluded.branch, erp_id = excluded.erp_id, card_number = excluded.card_number,
                     reminders_enabled = excluded.reminders_enabled, status = 'active',
                     last_access_at = excluded.last_access_at""",
                (member_id, user["id"], code, name, email, role, class_name if role == "school" else "",
                 section if role in ("school", "college") else "", branch if role == "college" else "",
                 erp_id if role == "college" else "", card_number if role == "public" else "",
                 reminders_enabled, verified, joined_at, now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM academic_members WHERE user_id = ?", (user["id"],)).fetchone()
            self.send_json(201, {"ok": True, "member": academic_member_public(row)})
            return

        if path == "/api/academic/membership/leave" and method == "POST":
            user, _ = require_auth(conn, self)
            existing = academic_member_for(conn, user["id"])
            if not existing:
                raise ApiError("You are not connected to this library.", 404, "member_not_found")
            conn.execute(
                "UPDATE academic_members SET status = 'removed', verified = 0, last_access_at = ? WHERE user_id = ?",
                (iso(), user["id"]),
            )
            conn.commit()
            self.send_json(200, {"ok": True})
            return

        if path == "/api/academic/reminders/preferences" and method == "POST":
            user, _ = require_auth(conn, self)
            payload = self.read_json()
            existing = academic_member_for(conn, user["id"])
            if not existing:
                raise ApiError("Connect to a library before changing reminders.", 404, "member_not_found")
            enabled = 0 if payload.get("enabled") is False else 1
            conn.execute(
                "UPDATE academic_members SET reminders_enabled = ? WHERE user_id = ?",
                (enabled, user["id"]),
            )
            conn.commit()
            self.send_json(200, {"ok": True, "remindersEnabled": bool(enabled)})
            return

        if path == "/api/academic/members" and method == "GET":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError("Only a librarian can view the member roster.", 403, "admin_required")
            self.send_json(200, {"members": academic_members_for(conn)})
            return

        if path.startswith("/api/academic/members/") and method == "POST":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError("Only a librarian can change the roster.", 403, "admin_required")
            parts = [part for part in path.strip("/").split("/") if part]
            if len(parts) != 5:
                raise ApiError("Member route not found.", 404, "not_found")
            target_user_id, action = parts[3], parts[4]
            row = conn.execute("SELECT * FROM academic_members WHERE user_id = ?", (target_user_id,)).fetchone()
            if not row:
                raise ApiError("That member was not found.", 404, "member_not_found")
            if action == "verify":
                conn.execute("UPDATE academic_members SET verified = 1 WHERE user_id = ?", (target_user_id,))
            elif action == "unverify":
                conn.execute("UPDATE academic_members SET verified = 0 WHERE user_id = ?", (target_user_id,))
            elif action == "remove":
                conn.execute("UPDATE academic_members SET status = 'removed', verified = 0 WHERE user_id = ?", (target_user_id,))
            else:
                raise ApiError("Unknown member action.", 400, "member_action_invalid")
            conn.commit()
            updated = conn.execute("SELECT * FROM academic_members WHERE user_id = ?", (target_user_id,)).fetchone()
            self.send_json(200, {"ok": True, "member": academic_member_public(updated)})
            return

        if path == "/api/academic/resources" and method == "GET":
            user, _ = require_auth(conn, self)
            profile = academic_profile(conn)
            if is_admin_role(user["role"]):
                code = profile["code"]
            else:
                member = academic_member_for(conn, user["id"])
                if not member or member["status"] == "removed":
                    raise ApiError("Connect to your library to open its resources.", 403, "join_required")
                code = member["library_code"]
            self.send_json(200, {"resources": academic_resources_for(conn, code)})
            return

        if path == "/api/academic/resources" and method == "POST":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError("Only a librarian can publish resources.", 403, "admin_required")
            payload = self.read_json()
            resource = payload.get("resource") if isinstance(payload.get("resource"), dict) else payload
            title = clean_text(resource.get("title"), 160)
            resource_type = clean_text(resource.get("type"), 30) or "other"
            subject = clean_text(resource.get("subject"), 80) or "General"
            description = clean_text(resource.get("description"), 500)
            url = clean_text(resource.get("url"), 400)
            if len(title) < 2:
                raise ApiError("Enter a resource title.", 400, "resource_invalid")
            if not re.match(r"^https://", url, re.I) and not re.match(r"^assets/[A-Za-z0-9/_.-]+$", url):
                raise ApiError("Use an https link, or an assets/ path supplied with the site.", 400, "resource_url_invalid")
            profile = academic_profile(conn)
            resource_id = f"academic-resource-{secrets.token_hex(8)}"
            conn.execute(
                """INSERT INTO academic_resources (id, library_code, payload, created_by, created_at)
                   VALUES (?, ?, ?, ?, ?)""",
                (resource_id, profile["code"], json.dumps({
                    "title": title, "type": resource_type, "subject": subject,
                    "description": description, "url": url,
                }, ensure_ascii=False), user["id"], iso()),
            )
            conn.commit()
            resources = academic_resources_for(conn, profile["code"])
            created = next((item for item in resources if item.get("id") == resource_id), None)
            self.send_json(201, {"ok": True, "resource": created})
            return

        if path.startswith("/api/academic/resources/") and method == "DELETE":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError("Only a librarian can remove resources.", 403, "admin_required")
            resource_id = path.rsplit("/", 1)[-1]
            conn.execute("DELETE FROM academic_resources WHERE id = ?", (resource_id,))
            conn.commit()
            self.send_json(200, {"ok": True, "id": resource_id})
            return

        if path == "/api/academic/reminders" and method == "GET":
            user, _ = require_auth(conn, self)
            reminders = academic_reminders_for(conn, None if is_admin_role(user["role"]) else user["id"])
            self.send_json(200, {"reminders": reminders})
            return

        if path == "/api/academic/reminders/run" and method == "POST":
            user, _ = require_auth(conn, self)
            if not is_admin_role(user["role"]):
                raise ApiError("Only a librarian can send reminders.", 403, "admin_required")
            profile = academic_profile(conn)
            reminders = run_academic_reminders(conn, profile)
            self.send_json(200, {
                "ok": True,
                "reminders": reminders,
                "smtp": bool(SMTP_HOST),
                "emailApi": bool(email_api_endpoint()),
                "delivery": email_delivery_mode(),
            })
            return

        if path == "/api/academic/loans" and method == "POST":
            user, _ = require_auth(conn, self)
            reject_owner_review_write(user)
            payload = self.read_json()
            profile = academic_profile(conn)
            member = academic_member_for(conn, user["id"])
            if not is_admin_role(user["role"]) and (not member or member["status"] == "removed"):
                raise ApiError("Connect to your library with its join code before requesting a book.", 403, "join_required")
            member_role = member["role"] if member else "college"
            member_code = member["library_code"] if member else profile["code"]
            requested_code = re.sub(r"[^A-Z0-9-]", "", clean_text(payload.get("libraryCode") or member_code, 30).upper())
            if requested_code and requested_code != profile["code"]:
                raise ApiError("That join code does not match this library.", 403, "code_invalid")
            book_key = clean_text(payload.get("bookKey"), 160)
            book_title = clean_text(payload.get("bookTitle"), 200)
            student_name = clean_text(payload.get("studentName"), 50)
            erp_id = clean_text(payload.get("erpId"), 32).upper()
            email = clean_text(payload.get("email"), 160).lower()
            purpose = clean_text(payload.get("purpose"), 240)
            pickup = clean_text(payload.get("pickupDate"), 10)
            book_format = "digital" if payload.get("format") == "digital" else "physical"
            try:
                days = int(payload.get("requestedDays") or payload.get("durationDays") or profile["defaultLoanDays"])
            except (TypeError, ValueError):
                days = profile["defaultLoanDays"]
            days = max(1, min(90, days))
            try:
                copies = int(payload.get("bookCopies") or 0)
            except (TypeError, ValueError):
                copies = 0
            try:
                fine = max(0, int(payload.get("finePerDay") or profile["finePerDay"]))
            except (TypeError, ValueError):
                fine = profile["finePerDay"]

            if not book_key or len(book_title) < 2:
                raise ApiError("Choose an academic book first.", 400, "book_invalid")
            if not re.match(r"^[A-Za-z][A-Za-z .'-]{2,49}$", student_name):
                raise ApiError("Use 3-50 letters, spaces, apostrophes, dots or hyphens for the name.", 400, "name_invalid")
            if member_role == "college":
                try:
                    if not re.match(profile["erpPattern"], erp_id):
                        raise ApiError(f"Enter an ERP ID like {profile['erpHint']}.", 400, "erp_invalid")
                except re.error:
                    raise ApiError("The library ERP pattern is invalid. Ask the librarian to fix it.", 500, "erp_pattern_invalid")
            elif member:
                erp_id = member["card_number"] or member["erp_id"] or ""
            if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
                raise ApiError("Enter a valid email address.", 400, "email_invalid")
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", pickup):
                raise ApiError("Choose a pickup date in YYYY-MM-DD form.", 400, "pickup_invalid")
            today = utc_now().date()
            try:
                pickup_date = datetime.strptime(pickup, "%Y-%m-%d").date()
            except ValueError:
                raise ApiError("That pickup date is not valid.", 400, "pickup_invalid")
            if pickup_date < today:
                raise ApiError("Pickup cannot be in the past.", 400, "pickup_past")
            if pickup_date > today + timedelta(days=30):
                raise ApiError("Pickup must be within the next 30 days.", 400, "pickup_future")
            if re.search(r"(password|passwd|pwd|otp|one[- ]time|cvv|card\s*number|\b\d{13,19}\b)", f"{student_name} {erp_id} {purpose}", re.I):
                raise ApiError("Do not enter passwords, OTPs or card numbers in a request.", 400, "sensitive_content")

            open_count = conn.execute(
                "SELECT COUNT(*) AS total FROM academic_loans WHERE user_id = ? AND status IN ('requested', 'active')",
                (user["id"],),
            ).fetchone()["total"]
            if open_count >= profile["maxLoans"]:
                raise ApiError(f"You can hold at most {profile['maxLoans']} academic books at once.", 409, "loan_limit")
            duplicate = conn.execute(
                "SELECT 1 FROM academic_loans WHERE user_id = ? AND book_key = ? AND status IN ('requested', 'active')",
                (user["id"], book_key),
            ).fetchone()
            if duplicate:
                raise ApiError("You already have this title requested or on loan.", 409, "duplicate_loan")
            if copies:
                issued = conn.execute(
                    "SELECT COUNT(*) AS total FROM academic_loans WHERE book_key = ? AND status IN ('requested', 'active')",
                    (book_key,),
                ).fetchone()["total"]
                if issued >= copies:
                    raise ApiError("All copies are currently issued.", 409, "no_copies")

            loan_id = f"academic-loan-{secrets.token_hex(8)}"
            now = iso()
            conn.execute(
                """INSERT INTO academic_loans
                   (id, book_key, book_title, library_code, user_id, student_name, erp_id, email, purpose,
                    format, pickup_date, requested_days, status, fine_per_day, renewals, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, 0, ?)""",
                (loan_id, book_key, book_title, member_code, user["id"], student_name, erp_id, email,
                 purpose, book_format, pickup, days, fine, now),
            )
            if member:
                conn.execute(
                    "UPDATE academic_members SET last_access_at = ? WHERE user_id = ?",
                    (now, user["id"]),
                )
            conn.commit()
            row = conn.execute("SELECT * FROM academic_loans WHERE id = ?", (loan_id,)).fetchone()
            self.send_json(201, {"ok": True, "loan": academic_loan_public(row)})
            return

        if path.startswith("/api/academic/loans/") and method == "POST":
            user, _ = require_auth(conn, self)
            parts = [part for part in path.strip("/").split("/") if part]
            if len(parts) != 5:
                raise ApiError("Loan route not found.", 404, "not_found")
            loan_id, action = parts[3], parts[4]
            row = conn.execute("SELECT * FROM academic_loans WHERE id = ?", (loan_id,)).fetchone()
            if not row:
                raise ApiError("That academic loan was not found.", 404, "loan_not_found")
            is_admin = is_admin_role(user["role"])
            is_owner = row["user_id"] == user["id"]
            if not is_admin and not is_owner:
                raise ApiError("You cannot change another reader's loan.", 403, "forbidden")
            if action in ("approve", "reject", "renew") and not is_admin:
                raise ApiError("Only a librarian can perform that action.", 403, "admin_required")
            now = iso()
            if action == "approve":
                if row["status"] != "requested":
                    raise ApiError("Only a pending request can be approved.", 409, "loan_state")
                due = iso(utc_now() + timedelta(days=max(1, int(row["requested_days"] or 1))))
                conn.execute(
                    "UPDATE academic_loans SET status = 'active', due_at = ?, approved_at = ? WHERE id = ?",
                    (due, now, loan_id),
                )
            elif action == "reject":
                if row["status"] != "requested":
                    raise ApiError("Only a pending request can be declined.", 409, "loan_state")
                conn.execute(
                    "UPDATE academic_loans SET status = 'rejected', closed_at = ? WHERE id = ?",
                    (now, loan_id),
                )
            elif action == "cancel":
                if row["status"] != "requested":
                    raise ApiError("Only a pending request can be cancelled.", 409, "loan_state")
                conn.execute(
                    "UPDATE academic_loans SET status = 'cancelled', closed_at = ? WHERE id = ?",
                    (now, loan_id),
                )
            elif action == "return":
                if row["status"] != "active":
                    raise ApiError("Only an active loan can be returned.", 409, "loan_state")
                conn.execute(
                    "UPDATE academic_loans SET status = 'returned', returned_at = ? WHERE id = ?",
                    (now, loan_id),
                )
            elif action == "renew":
                if row["status"] != "active":
                    raise ApiError("Only an active loan can be renewed.", 409, "loan_state")
                base = parse_iso(row["due_at"]) or utc_now()
                if base < utc_now():
                    base = utc_now()
                new_due = iso(base + timedelta(days=max(1, int(row["requested_days"] or 1))))
                conn.execute(
                    "UPDATE academic_loans SET due_at = ?, renewals = renewals + 1 WHERE id = ?",
                    (new_due, loan_id),
                )
            else:
                raise ApiError("Unknown loan action.", 400, "loan_action_invalid")
            conn.commit()
            if action == "approve":
                # The same-day "book issued" note is queued as soon as a
                # librarian approves the request.
                run_academic_reminders(conn, academic_profile(conn))
            updated = conn.execute("SELECT * FROM academic_loans WHERE id = ?", (loan_id,)).fetchone()
            self.send_json(200, {"ok": True, "loan": academic_loan_public(updated)})
            return

        # ---- premium ---------------------------------------------------
        if path == "/api/premium/entitlements" and method == "GET":
            user, _ = require_auth(conn, self)
            self.send_json(
                200,
                {
                    "entitlements": entitlements_for(conn, user["id"]),
                    "vouchers": vouchers_for(conn, user["id"]),
                    "orders": orders_for(conn, user["id"]),
                },
            )
            return

        if path == "/api/premium/quote" and method == "POST":
            user, _ = require_auth(conn, self)
            payload = self.read_json()
            voucher_code_value = voucher_code_from_payload(payload)
            quote = quote_plan(
                conn,
                user["id"],
                payload.get("planId"),
                payload.get("bookKey"),
                voucher_code_value,
            )
            self.send_json(200, {"ok": True, **quote})
            return

        if path == "/api/premium/purchase" and method == "POST":
            user, _ = require_auth(conn, self)
            reject_owner_review_write(user)
            payload = self.read_json()
            voucher_code_value = voucher_code_from_payload(payload)
            quote = quote_plan(
                conn,
                user["id"],
                payload.get("planId"),
                payload.get("bookKey"),
                voucher_code_value,
            )
            order = apply_purchase(conn, user["id"], quote)
            response = session_payload(conn, user["id"])
            response.update({"ok": True, "order": order})
            self.send_json(201, response)
            return

        if path == "/api/orders" and method == "GET":
            user, _ = require_auth(conn, self)
            self.send_json(200, {"orders": orders_for(conn, user["id"])})
            return

        # ---- vouchers --------------------------------------------------
        if path == "/api/vouchers" and method == "GET":
            user, _ = require_auth(conn, self)
            self.send_json(200, {"vouchers": vouchers_for(conn, user["id"])})
            return

        if path == "/api/vouchers/issue" and method == "POST":
            user, _ = require_auth(conn, self)
            reject_owner_review_write(user)
            payload = self.read_json()
            voucher = issue_voucher(conn, user, payload.get("certificateId"))
            self.send_json(201, {"ok": True, "voucher": voucher, "vouchers": vouchers_for(conn, user["id"])})
            return

        if path == "/api/vouchers/validate" and method == "POST":
            user, _ = require_auth(conn, self)
            payload = self.read_json()
            code = voucher_code_from_payload(payload, primary="code")
            row = find_voucher(conn, code, user["id"])
            self.send_json(
                200,
                {
                    "ok": True,
                    "code": row["code"],
                    "discountPercent": normalize_voucher_percent(
                        row["discount_percent"], row["certificate_id"]
                    ),
                    "expiresAt": row["expires_at"],
                    "email": row["email"],
                },
            )
            return

        raise ApiError("API route not found.", 404, "not_found")

    # -- static files ----------------------------------------------------

    def serve_static(self, path: str) -> None:
        relative = path.lstrip("/") or "index.html"
        if relative.endswith("/"):
            relative += "index.html"
        candidate = (ROOT / relative).resolve()
        try:
            candidate.relative_to(ROOT.resolve())
        except ValueError:
            raise ApiError("Not found.", 404, "not_found")
        blocked = ("server/data", ".git", "server/app.py", "server/__pycache__")
        normalized = candidate.as_posix()
        if any(f"/{item}" in normalized or normalized.endswith(item) for item in blocked):
            raise ApiError("Not found.", 404, "not_found")
        if candidate.is_dir():
            candidate = candidate / "index.html"
        if not candidate.is_file():
            raise ApiError("Not found.", 404, "not_found")

        content_type = mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
        if candidate.suffix == ".mjs":
            content_type = "text/javascript; charset=utf-8"
        elif candidate.suffix in (".js", ".css", ".html", ".json", ".webmanifest"):
            content_type = f"{content_type}; charset=utf-8"
        data = candidate.read_bytes()
        # Tell the front end that this origin is the backend. Static hosts keep
        # the empty meta value and therefore skip doomed /api probes.
        if candidate.name == "index.html":
            try:
                html = data.decode("utf-8")
            except UnicodeDecodeError:
                html = ""
            if html:
                if 'name="scholarscroll-backend"' in html:
                    html = re.sub(
                        r'<meta name="scholarscroll-backend" content="[^"]*"\s*/?>',
                        '<meta name="scholarscroll-backend" content="auto" />',
                        html,
                        count=1,
                    )
                else:
                    html = html.replace(
                        "</head>",
                        '  <meta name="scholarscroll-backend" content="auto" />\n  </head>',
                        1,
                    )
                data = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        # A separately hosted front end (Vercel) fetches premium PDFs and the
        # Hindi proxy from this origin, so static assets need the same CORS
        # policy as the JSON API.
        self.send_cors()
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)


def main() -> int:
    if OWNER_PASSWORD_EXPLICIT and len(OWNER_PASSWORD) < 8:
        print("SCHOLARSCROLL_OWNER_PASSWORD must be at least 8 characters.")
        return 1
    if HOST not in ("127.0.0.1", "localhost", "::1") and not OWNER_PASSWORD_EXPLICIT:
        print("Refusing to start a public ScholarScroll backend with the demo owner password.")
        print("Set SCHOLARSCROLL_OWNER_PASSWORD (and optionally SCHOLARSCROLL_OWNER_EMAIL,")
        print("SCHOLARSCROLL_OWNER_NAME, SCHOLARSCROLL_OWNER_SECURITY_QUESTION and")
        print("SCHOLARSCROLL_OWNER_SECURITY_ANSWER) before exposing the service.")
        return 1
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), ApiHandler)
    print(f"{APP_NAME} backend {API_VERSION}")
    print(f"  App:  http://{HOST}:{PORT}/")
    print(f"  API:  http://{HOST}:{PORT}/api/health")
    print(f"  DB:   {DB_PATH}")
    if SEED_DEMO:
        print("  Demo: maya@scholarscroll.local / reader2026")
        print("        elena@scholarscroll.local / admin2026")
    print(f"  Owner: {OWNER_EMAIL} / {'********' if OWNER_PASSWORD_EXPLICIT else OWNER_PASSWORD}")
    print("Press Ctrl+C to stop.")
    stop_reminders = threading.Event()
    reminder_thread = threading.Thread(
        target=academic_reminder_worker,
        args=(stop_reminders,),
        daemon=True,
        name="academic-reminders",
    )
    reminder_thread.start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping ScholarScroll backend.")
    finally:
        stop_reminders.set()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
