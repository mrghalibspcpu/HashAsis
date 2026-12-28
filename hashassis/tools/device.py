"""Time, date, timer, app-open intent helpers (shared with Android bridge)."""
from __future__ import annotations
import re
from datetime import datetime, timedelta

def spoken_time(dt: datetime) -> str:
    h = dt.hour % 12 or 12
    suffix = "in the morning" if dt.hour < 12 else ("in the afternoon" if dt.hour < 17 else "in the evening")
    minute = "" if dt.minute == 0 else f" {dt.minute}"
    return f"{h}{minute} {suffix}".replace("  ", " ")

def parse_timer_seconds(text: str) -> int | None:
    t = text.lower()
    m = re.search(r"(\d+)\s*(hour|hr|hours)", t)
    if m: return int(m.group(1)) * 3600
    m = re.search(r"(\d+)\s*(minute|min|minutes)", t)
    if m: return int(m.group(1)) * 60
    m = re.search(r"(\d+)\s*(second|sec|seconds)", t)
    if m: return int(m.group(1))
    m = re.search(r"(?:timer|alarm|countdown)(?:\s+for)?\s*(\d+)\b", t)
    if m: return int(m.group(1)) * 60
    return None

def parse_clock(text: str):
    m = re.search(r"(\d{1,2})(?::(\d{2}))?\s*(am|pm)?", text.lower())
    if not m: return None
    h, mi = int(m.group(1)), int(m.group(2) or 0)
    ap = m.group(3)
    if ap == "pm" and h < 12: h += 12
    if ap == "am" and h == 12: h = 0
    return h, mi

# Well-known apps -> Android package / deep link handled by bridge
APP_PACKAGES = {
    "whatsapp": "com.whatsapp", "youtube": "com.google.android.youtube",
    "gmail": "com.google.android.gm", "chrome": "com.android.chrome",
    "camera": "com.android.camera2", "photos": "com.google.android.apps.photos",
    "maps": "com.google.android.apps.maps", "calendar": "com.google.android.calendar",
    "clock": "com.google.android.deskclock", "calculator": "com.google.android.calculator",
    "instagram": "com.instagram.android", "facebook": "com.facebook.katana",
    "telegram": "org.telegram.messenger", "spotify": "com.spotify.music",
    "play store": "com.android.vending", "settings": "com.android.settings",
}
