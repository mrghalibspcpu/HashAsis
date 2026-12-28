"""Gmail connector: compose links now; full Gmail API when OAuth authorised."""
from __future__ import annotations
from urllib.parse import quote

def compose_link(to: str = "", subject: str = "", body: str = "") -> str:
    q = []
    if subject: q.append("subject=" + quote(subject))
    if body: q.append("body=" + quote(body))
    return "https://mail.google.com/mail/?view=cm&fs=1" + ("&" + "&".join(q) if q else "") + (f"&to={quote(to)}" if to else "")

def gmail_action(to="", subject="", body=""):
    return {"type": "gmail_compose", "to": to, "subject": subject, "body": body,
            "url": compose_link(to, subject, body)}
