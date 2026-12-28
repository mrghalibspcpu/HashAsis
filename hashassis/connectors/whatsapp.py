"""WhatsApp connector.

On Android (APK) HashAsis opens WhatsApp directly via the native bridge:
wa.me deep links / whatsapp://send, and contact lookup by name.
On the server this builds the same links. Business API variant is documented
in docs/ARCHITECTURE.md for future server-side sending.
"""
from __future__ import annotations
import re
from urllib.parse import quote

def clean_phone(p: str) -> str:
    return re.sub(r"[^\d+]", "", p or "")

def wa_link(phone: str = "", text: str = "") -> str:
    base = f"https://wa.me/{clean_phone(phone)}" if clean_phone(phone) else "https://wa.me/"
    return base + (f"?text={quote(text)}" if text else "")

def whatsapp_action(phone_or_name: str, message: str) -> dict:
    phone = clean_phone(phone_or_name) if re.search(r"\d{5,}", phone_or_name or "") else ""
    return {"type": "whatsapp", "phone": phone, "contact_name": "" if phone else phone_or_name,
            "text": message, "url": wa_link(phone, message)}
