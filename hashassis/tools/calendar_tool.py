"""Calendar: local store now, Google Calendar connector when authorised."""
from __future__ import annotations
import re
from datetime import datetime, timedelta, date
from ..memory import STORE
from .device import parse_clock, spoken_time

def parse_when(text: str) -> datetime | None:
    now = datetime.now()
    t = text.lower()
    target = None
    if "tomorrow" in t: target = now + timedelta(days=1)
    elif "day after tomorrow" in t: target = now + timedelta(days=2)
    elif "today" in t: target = now
    clock = parse_clock(t)
    if target is None and clock is None:
        return None
    if target is None: target = now
    h, mi = clock if clock else (9, 0)
    return target.replace(hour=h, minute=mi, second=0, microsecond=0)

def extract_title(text: str) -> str:
    t = re.sub(r"(add|create|schedule|set|new|remind me|reminder|to|for)\b", " ", text.lower())
    t = re.sub(r"\b(tomorrow|today|at|on|event|meeting|appointment|calendar)\b", " ", t)
    t = re.sub(r"\d{1,2}(:\d{2})?\s*(am|pm)?", " ", t)
    return re.sub(r"\s+", " ", t).strip(" .") or "Appointment"

def add_event_from_text(text: str):
    when_dt = parse_when(text)
    title = extract_title(text)
    when_str = when_dt.strftime("%Y-%m-%d %H:%M") if when_dt else "sometime"
    ev = STORE.add_event(title, when_str)
    spoken_when = spoken_time(when_dt) if when_dt else when_str
    day = ""
    if when_dt:
        d = when_dt.date()
        day = "today" if d == date.today() else ("tomorrow" if d == date.today() + timedelta(days=1) else when_dt.strftime("%A"))
    return ev, f"Done, sir. {title} added for {day} at {spoken_when}." if when_dt else f"Added: {title}."

def briefing() -> str:
    now = datetime.now()
    events = [e for e in STORE.list_events() if not e.get("done")]
    upcoming = ""
    if events:
        e = events[-1]
        upcoming = f" Your next item: {e['title']}, {e['when']}."
    return (f"Good day, sir. It is {spoken_time(now)} on {now.strftime('%A')}. "
            f"You have {len(events)} item{'s' if len(events)!=1 else ''} on your list.{upcoming} "
            "All systems are green.")
