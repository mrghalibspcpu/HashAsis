"""Google Calendar connector (optional, OAuth). Falls back to local store."""
from __future__ import annotations
from urllib.parse import quote
from datetime import datetime

def event_link(title: str, start: datetime, end: datetime, details: str = "") -> str:
    fmt = "%Y%m%dT%H%M%S"
    return ("https://calendar.google.com/calendar/render?action=TEMPLATE"
            f"&text={quote(title)}&dates={start.strftime(fmt)}/{end.strftime(fmt)}"
            f"&details={quote(details)}")

class GoogleCalendar:
    """Thin wrapper; real client created only after OAuth (see docs)."""
    def __init__(self):
        self.available = False
    def list_upcoming(self, max_results=5):
        return []
