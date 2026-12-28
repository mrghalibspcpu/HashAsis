"""WhatsApp Cloud API connector — sends real messages (Meta Graph API)."""
from __future__ import annotations
import re

def send_text(token: str, phone_id: str, to: str, text: str, graph_version: str = "v21.0") -> dict:
    if not token or not phone_id:
        return {"ok": False, "error": "WhatsApp Cloud connector configured nahi — token + Phone ID lagao."}
    to_digits = re.sub(r"[^\d]", "", to or "")
    if len(to_digits) < 7:
        return {"ok": False, "error": "Sahi phone number chahiye (country code ke saath)."}
    try:
        import httpx
        r = httpx.post(
            f"https://graph.facebook.com/{graph_version}/{phone_id}/messages",
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json={"messaging_product": "WhatsApp", "to": to_digits, "type": "text",
                  "text": {"body": text}}, timeout=25)
        j = r.json()
        if r.status_code == 200 and j.get("messages"):
            return {"ok": True, "message_id": j["messages"][0].get("id", "")}
        err = (j.get("error") or {}).get("message") or f"HTTP {r.status_code}"
        return {"ok": False, "error": str(err)}
    except Exception as e:
        return {"ok": False, "error": f"WhatsApp Cloud request fail: {e}"}
