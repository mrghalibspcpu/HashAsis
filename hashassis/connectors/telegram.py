"""Telegram Bot connector — sends real messages via Bot API."""
from __future__ import annotations

def send_message(token: str, chat_id: str, text: str) -> dict:
    if not token or not chat_id:
        return {"ok": False, "error": "Telegram connector configured nahi — Connectors mein token + chat_id lagao."}
    try:
        import httpx
        r = httpx.post(f"https://api.telegram.org/bot{token}/sendMessage",
                       json={"chat_id": chat_id, "text": text}, timeout=20)
        j = r.json()
        if r.status_code == 200 and j.get("ok"):
            return {"ok": True}
        return {"ok": False, "error": str(j.get("description") or f"HTTP {r.status_code}")}
    except Exception as e:
        return {"ok": False, "error": f"Telegram request fail: {e}"}
