"""Gmail connector: compose links + REAL send/read via SMTP/IMAP app password.

Setup: Google Account -> Security -> 2-Step Verification ON -> App passwords
-> generate 16-char password -> save here. No OAuth needed for this path.
"""
from __future__ import annotations
import email as email_lib
import imaplib
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import quote

def compose_link(to: str = "", subject: str = "", body: str = "") -> str:
    q = []
    if subject: q.append("subject=" + quote(subject))
    if body: q.append("body=" + quote(body))
    return "https://mail.google.com/mail/?view=cm&fs=1" + ("&" + "&".join(q) if q else "") + (f"&to={quote(to)}" if to else "")

def gmail_action(to="", subject="", body=""):
    return {"type": "gmail_compose", "to": to, "subject": subject, "body": body,
            "url": compose_link(to, subject, body)}

def clean_pw(pw: str) -> str:
    return (pw or "").replace(" ", "").strip()

def send_email(account: str, app_password: str, to: str, subject: str, body: str) -> dict:
    """Actually send via Gmail SMTP. Returns {ok,error}."""
    if not account or not clean_pw(app_password):
        return {"ok": False, "dryrun": True,
                "error": "Gmail connector configured nahi — pehle Connect tab mein Gmail + App Password lagao."}
    if not to or "@" not in to:
        return {"ok": False, "error": "Email bhejne ke liye sahi address chahiye, maslan: Email ali@example.com saying hello."}
    msg = EmailMessage()
    msg["From"] = account
    msg["To"] = to
    msg["Subject"] = subject or "(no subject)"
    msg.set_content(body or "")
    try:
        ctx = ssl.create_default_context()
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30, context=ctx) as s:
            s.login(account, clean_pw(app_password))
            s.send_message(msg)
        return {"ok": True}
    except Exception as e:
        return {"ok": False, "error": f"Gmail SMTP fail: {e}. App Password check karo (normal password nahi chalega)."}

def list_inbox(account: str, app_password: str, limit: int = 6) -> dict:
    """Actually read inbox subjects via IMAP. Returns {ok, messages:[{from,subject,date}]}."""
    if not account or not clean_pw(app_password):
        return {"ok": False, "dryrun": True,
                "error": "Gmail connector configured nahi — Connect tab mein Gmail lagao."}
    try:
        ctx = ssl.create_default_context()
        with imaplib.IMAP4_SSL("imap.gmail.com", 993, ssl_context=ctx, timeout=30) as box:
            box.login(account, clean_pw(app_password))
            box.select("INBOX", readonly=True)
            _, data = box.search(None, "ALL")
            ids = data[0].split()[-max(1, limit):] if data and data[0] else []
            out = []
            for mid in reversed(ids):
                _, msg_data = box.fetch(mid, "(RFC822.HEADER)")
                raw = msg_data[0][1] if msg_data and msg_data[0] else b""
                m = email_lib.message_from_bytes(raw)
                out.append({
                    "from": str(m.get("From", "")),
                    "subject": str(m.get("Subject", "(no subject)")),
                    "date": str(m.get("Date", "")),
                })
            return {"ok": True, "messages": out}
    except Exception as e:
        return {"ok": False, "error": f"Gmail IMAP fail: {e}. App Password check karo."}
