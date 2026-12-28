"""HashAsis brain: intent routing + spoken replies.

Order matters: specific device actions first, then tools, then cloud LLM
(if a key is configured), then a helpful local fallback. Everything works
offline — the Android APK and web app mirror this logic on-device.
"""
from __future__ import annotations
import re
from datetime import datetime
from urllib.parse import quote_plus

from ..memory import STORE
from ..persona import SYSTEM_PROMPT, GREETING
from ..tools.calculator import calculate
from ..tools.calendar_tool import add_event_from_text, briefing
from ..tools.device import parse_clock, parse_timer_seconds, spoken_time, APP_PACKAGES
from ..connectors.whatsapp import whatsapp_action
from ..connectors.gmail import gmail_action
from ..connectors.youtube import play_action, music_action

def reply(text: str, action: dict | None = None, intent: str = "chat") -> dict:
    return {"text": text, "action": action or {"type": "none"}, "intent": intent, "ts": datetime.now().isoformat()}

def _after(pattern: str, t: str) -> str:
    m = re.search(pattern, t)
    return m.group(1).strip(" .,:") if m else ""

class Brain:
    def __init__(self, config=None):
        from .config import CONFIG
        self.cfg = config or CONFIG

    # ------------------------------------------------------------- main
    def think(self, raw: str) -> dict:
        text = (raw or "").strip()
        if not text:
            return reply("I am listening, sir.")
        t = text.lower().strip(" .!?")
        STORE.remember("user", text)

        # Wake-word stripping: "hey hashasis, ..." / "ok hashasis ..."
        t = re.sub(r"^(hey|ok|okay|hello)\s+(hashasis|hash\s*assistant|jarvis)\b[, ]*", "", t).strip()
        t = re.sub(r"^(hashasis|jarvis)\b[, ]*", "", t).strip()


        # Roman Urdu core commands
        for a_ru, b_en in [
            ("kya time hai", "what is the time"), ("time kya hai", "what is the time"),
            ("aaj ki tareekh", "what is the date today"), ("tareekh kya hai", "what is the date today"),
            ("hisab karo", "calculate"), ("hisab nikalo", "calculate"), ("hisab kar do", "calculate"),
            ("torch jalao", "turn on the torch"), ("torch bujhao", "turn off the torch"),
            ("flashlight jalao", "turn on the torch"), ("flashlight bujhao", "turn off the torch"),
            ("kaisi hai", "how are you"), ("kaisa hai", "how are you"), ("shukriya", "thank you"),
        ]:
            t = t.replace(a_ru, b_en)

        r = self._route(t, text)
        if r: 
            STORE.remember("assistant", r["text"]); return r
        r = self._cloud(t, text)
        if r:
            STORE.remember("assistant", r["text"]); return r
        r = reply("Very good, sir. I can calculate, set reminders and calendar events, "
                  "message on WhatsApp, compose Gmail, play YouTube, place calls, "
                  "set timers and alarms, take notes, or give you a morning briefing. "
                  "Try: HashAsis, what is 45 times 12?")
        STORE.remember("assistant", r["text"]); return r

    # ------------------------------------------------------------- routes
    def _route(self, t: str, raw: str) -> dict | None:
        now = datetime.now()

        # --- greetings / identity / help
        if re.fullmatch(r"(hi|hello|hey|salam|assalamu alaikum|good (morning|afternoon|evening))", t):
            return reply(f"Assalamu alaikum, sir. Always a pleasure. {GREETING}")
        if "your name" in t or "who are you" in t:
            return reply("I am HashAsis, your Hash Assistant — a personal Jarvis that lives on your phone. I speak, listen and act: messages, calendar, calls, music and more.")
        if t in ("help", "what can you do") or "what can you do" in t:
            return reply("At your service, sir. Say things like: calculate 25 times 4. Add a meeting tomorrow at 3 PM. Message Ahmed on WhatsApp, I am running late. "
                         "Email Fatima about the report. Play some lo-fi music on YouTube. Call mother. Set a timer for 10 minutes. Wake me at 7 AM. "
                         "Note this down. Or simply say: briefing.")
        if "thank" in t or t in ("great", "perfect", "awesome", "good job"):
            return reply("Always a pleasure, sir.")
        if "how are you" in t:
            return reply("All systems green, sir. Running fast and foolproof, as designed. How may I assist?")

        # --- time / date
        if re.search(r"\b(what|whats|what's).*time\b", t) or t == "time":
            return reply(f"It is {spoken_time(now)}, sir.")
        if "what day" in t or "date today" in t or re.search(r"\b(today'?s|the) date\b", t):
            return reply(f"Today is {now.strftime('%A, %d %B %Y')}, sir.")

        # --- briefing
        if "briefing" in t or "morning digest" in t or "daily digest" in t:
            return reply(briefing())

        # --- calculator
        calc_triggers = ("calculat", "compute", "what is", "how much is", "solve", "plus", "minus", "times", "divided", "percent")
        has_math_chars = bool(re.search(r"\d\s*[\+\-\*/x×÷]\s*\d", t)) or bool(re.search(r"^\d+(\.\d+)?$", t))
        if any(w in t for w in calc_triggers) and (re.search(r"\d", t) or re.search(r"\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b", t)):
            val, spoken, expr = calculate(t)
            if val is not None:
                return reply(spoken, {"type": "calculator", "expression": expr, "result": val}, "calculator")
        if has_math_chars and "call" not in t and "to " not in t:
            val, spoken, expr = calculate(t)
            if val is not None:
                return reply(spoken, {"type": "calculator", "expression": expr, "result": val}, "calculator")

        # --- timer / alarm / reminder
        if "timer" in t or "countdown" in t or re.search(r"remind me in \d", t):
            secs = parse_timer_seconds(t)
            if secs:
                label = _after(r"(?:timer|countdown)(?: for)? (.+)$", t) or "Timer"
                return reply(f"Timer set for {secs//60} minute{'s' if secs>=120 else ''}, sir." if secs % 60 == 0 else f"Timer set, sir.",
                             {"type": "timer", "seconds": secs, "label": label.title()}, "timer")
        if re.search(r"\b(wake|alarm|remind)\b", t) and parse_clock(t):
            h, mi = parse_clock(t)
            return reply(f"Alarm set for {h % 12 or 12} {mi} , sir." if mi else f"Alarm set for {h % 12 or 12} o'clock, sir.",
                         {"type": "alarm", "hour": h, "minute": mi, "label": "Wake up"}, "alarm")
        if "remind" in t:
            when = t
            ev, spoken = add_event_from_text(t)
            return reply(spoken, {"type": "reminder", "title": ev["title"], "when": ev["when"]}, "reminder")

        # --- calendar
        if re.search(r"\b(add|schedule|create|book|set up)\b.*\b(meeting|appointment|event|call|visit|class|session|dinner|lunch|flight)\b", t) \
           or ("calendar" in t and ("add" in t or "event" in t)) or re.search(r"\b(add|schedule)\b.*\b(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b", t):
            ev, spoken = add_event_from_text(t)
            return reply(spoken, {"type": "calendar_add", "title": ev["title"], "when": ev["when"]}, "calendar_add")
        if "my calendar" in t or "what's on" in t or "whats on" in t or ("schedule" in t and "today" in t):
            evs = [e for e in STORE.list_events() if not e.get("done")]
            if not evs:
                return reply("Your calendar is clear, sir. Nothing scheduled.")
            lst = "; ".join(f"{e['title']} at {e['when']}" for e in evs[-5:])
            return reply(f"You have {len(evs)} items. Most recent: {lst}.", {"type": "calendar_list", "events": evs}, "calendar_list")

        # --- notes
        m = re.search(r"(?:note|remember|save|write down)[: ]+(.+)", t)
        if m and "remind" not in t:
            n = STORE.add_note(m.group(1).strip())
            return reply("Noted, sir. I have saved it safely.", {"type": "note", "text": n["text"]}, "note")
        if "my notes" in t or "show notes" in t:
            notes = STORE.data.get("notes", [])[-5:]
            if not notes: return reply("No notes yet, sir. Say: note this down, then your thought.")
            return reply("Here are your latest notes, sir. " + " ".join(n["text"] for n in notes))

        # --- WhatsApp
        m = re.search(r"(?:whatsapp|message|send(?: a)? (?:whatsapp )?(?:message )?(?:to )?|text)[: ]*(.+?)(?:\s+(?:saying|say|that|message|text)\s+)(.+)", t)
        if "whatsapp" in t or (m and ("message" in t)):
            name = ""
            msg = ""
            mm = re.search(r"whatsapp(?:\s+message)?\s+(?:to\s+)?([a-z][a-z ]*?)(?:\s+(?:saying|say|that|:)\s*)(.+)", t)
            if mm: name, msg = mm.group(1).strip(), mm.group(2).strip()
            else:
                mm2 = re.search(r"(?:message|text|send)\s+(?:to\s+)?([a-z][a-z ]*?)(?:\s+(?:saying|say|that|:)\s*)(.+)", t)
                if mm2: name, msg = mm2.group(1).strip(), mm2.group(2).strip()
            if msg:
                act = whatsapp_action(name, msg)
                return reply(f"Sending on WhatsApp to {name.title()}, sir.", act, "whatsapp")
            if "whatsapp" in t:
                return reply("Opening WhatsApp for you, sir.", {"type": "open_app", "app": "whatsapp", "package": APP_PACKAGES.get("whatsapp","")}, "open_whatsapp")

        # --- phone call / SMS
        m = re.search(r"\bcall\s+([a-z][a-z ]*)$", t) or re.search(r"\bcall\s+([\d+][\d ]+)$", t)
        if m and "calculator" not in t:
            dest = m.group(1).strip()
            return reply(f"Calling {dest.title()}, sir.", {"type": "call", "contact_name": dest, "phone": re.sub(r"[^\d+]","",dest)}, "call")
        m = re.search(r"\b(?:sms|text message)\s+(?:to\s+)?([a-z][a-z ]*?)(?:\s+(?:saying|say|that|:)\s*)(.+)", t)
        if m:
            return reply(f"Sending SMS to {m.group(1).title()}, sir.",
                         {"type": "sms", "contact_name": m.group(1).strip(), "body": m.group(2).strip()}, "sms")

        # --- torch / flashlight (real device action via bridge)
        if "torch" in t or "flashlight" in t:
            on = not any(w in t for w in ("off", "bujhao", "band"))
            return reply("Torch on kar diya, sir. 🔦" if on else "Torch off kar diya, sir.",
                         {"type": "torch", "on": on}, "torch")

        # --- Telegram (real send via connector)
        if "telegram" in t:
            msg = ""
            mm = re.search(r"telegram(?:\s+message)?\s*(?:to\s+)?(?:saying|:)?\s*(.+)", t)
            if mm:
                msg = re.sub(r"^(saying|message)\s+", "", mm.group(1).strip())
            try:
                from ..connectors import registry as _reg
                from ..connectors.telegram import send_message as _tg_send
                if _reg.configured("telegram", "token", "chatId") and msg:
                    res = _tg_send(_reg.get("telegram", "token"), _reg.get("telegram", "chatId"), msg)
                    if res.get("ok"):
                        return reply("Telegram bhej diya, sir. ✅", {"type": "telegram", "text": msg}, "telegram")
                    return reply(f"Telegram error: {res.get('error')}, sir.", {"type": "telegram", "text": msg}, "telegram")
            except Exception:
                pass
            if msg:
                return reply("Telegram message tayyar hai, sir. Pehle Connectors mein bot lagao — 1 minute lagega — phir main asal mein bhejunga.",
                             {"type": "telegram", "text": msg}, "telegram_setup")
            return reply("Connectors tab mein Telegram bot lagao, sir. Phir bolo: Telegram par ye bhejo.")

        # --- Gmail inbox (real read via IMAP connector) + compose/send
        if "inbox" in t or "check mail" in t or "check email" in t or "new emails" in t or "inbox parho" in t:
            try:
                from ..connectors import registry as _reg
                if _reg.configured("gmail", "email", "apppw"):
                    from ..connectors.gmail import list_inbox as _list_inbox
                    res = _list_inbox(_reg.get("gmail", "email"), _reg.get("gmail", "apppw"), 6)
                    if res.get("ok"):
                        msgs = res.get("messages", [])
                        if not msgs:
                            return reply("Inbox khaali hai, sir — koi nayi email nahi.")
                        lst = " ".join(f"{i+1}. {m['from']} — {m['subject']}." for i, m in enumerate(msgs))
                        return reply(f"Tumhare inbox mein ye emails hain, sir: {lst}")
                    return reply(f"Inbox error: {res.get('error')}", {"type": "gmail_inbox"}, "gmail_inbox")
            except Exception:
                pass
            return reply("Opening your Gmail inbox, sir.", {"type": "open_url", "url": "https://mail.google.com/mail/u/0/#inbox"}, "gmail_inbox")

        # --- Gmail
        if "gmail" in t or "email" in t or "e-mail" in t or "mail to" in t:
            to = _after(r"(?:email|mail|gmail)(?:\s+to)?\s+([a-z0-9.@_-]+)", t)
            subj = _after(r"(?:subject|about)\s+(.+?)(?:\s+saying|\s+body|$)", t)
            body = _after(r"(?:saying|body)\s+(.+)$", t)
            if not body and "saying" in t:
                body = t.split("saying",1)[1].strip()
            real_to = to if "@" in to else ""
            try:
                from ..connectors import registry as _reg
                if _reg.configured("gmail", "email", "apppw") and real_to:
                    from ..connectors.gmail import send_email as _send_email
                    res = _send_email(_reg.get("gmail", "email"), _reg.get("gmail", "apppw"), real_to, subj, body)
                    if res.get("ok"):
                        return reply(f"Email bhej diya, sir. {real_to} ko.", {"type": "gmail_compose", "to": real_to, "subject": subj, "body": body, "sent": True}, "gmail_sent")
                    return reply(f"Email error: {res.get('error')}", {"type": "gmail_compose", "to": real_to, "subject": subj, "body": body}, "gmail")
            except Exception:
                pass
            return reply(f"Composing your email{(' to ' + to) if to else ''}, sir.",
                         gmail_action(real_to, subj, body), "gmail")
        if "inbox" in t or "check mail" in t or "check email" in t or "new emails" in t:
            return reply("Opening your Gmail inbox, sir.", {"type": "open_url", "url": "https://mail.google.com/mail/u/0/#inbox"}, "gmail_inbox")

        # --- YouTube / music / video
        if "youtube" in t or "play video" in t or re.search(r"^\s*play\s+", t):
            q = re.sub(r"(play|on youtube|youtube|video|song|music)\b", " ", t)
            q = re.sub(r"\s+", " ", q).strip()
            if not q: q = "music"
            if any(k in t for k in ("music", "song", "lo-fi", "lofi", "playlist")):
                return reply(f"Playing {q} for you, sir.", music_action(q), "youtube")
            return reply(f"Playing {q} on YouTube, sir.", play_action(q), "youtube")
        m = re.search(r"(?:search youtube for|watch)\s+(.+)", t)
        if m:
            return reply(f"Searching YouTube for {m.group(1)}, sir.", play_action(m.group(1).strip()), "youtube")

        # --- open app / website
        for app in APP_PACKAGES:
            if re.search(rf"\b(open|launch|start)\s+{re.escape(app)}\b", t) or t.strip() == f"open {app}":
                return reply(f"Opening {app.title()}, sir.", {"type": "open_app", "app": app, "package": APP_PACKAGES[app]}, "open_app")
        m = re.search(r"\b(open|visit|go to)\s+([a-z0-9-]+\.[a-z]{2,})", t)
        if m:
            url = "https://" + m.group(2)
            return reply("Opening that for you, sir.", {"type": "open_url", "url": url}, "open_url")
        m = re.search(r"(?:search (?:the web )?for|google)\s+(.+)", t)
        if m and "youtube" not in t:
            q = m.group(1).strip()
            return reply(f"Searching the web for {q}, sir.", {"type": "open_url", "url": f"https://www.google.com/search?q={quote_plus(q)}"}, "web_search")

        # --- maps / directions
        m = re.search(r"(?:where is|directions to|navigate to|take me to)\s+(.+)", t)
        if m:
            q = m.group(1).strip()
            return reply(f"Here is {q} on the map, sir.", {"type": "open_url", "url": f"https://www.google.com/maps/search/{quote_plus(q)}"}, "maps")

        # --- battery-ish / device (APK fills real values via bridge)
        if "battery" in t:
            return reply("On your phone I can report the exact battery level, sir. In this web preview, check your device indicator.")

        # --- joke / small talk
        if "joke" in t:
            return reply("Why did the smartphone go to therapy, sir? Too many unfinished notifications. ...I shall keep my day job.")
        if "i love you" in t:
            return reply("And I, sir, am devoted to your productivity. Shall we make today effortless?")
        return None

    # ------------------------------------------------------------- cloud LLM (optional)
    def _cloud(self, t: str, raw: str) -> dict | None:
        cfg = self.cfg
        if cfg.openai_api_key:
            try:
                import httpx
                r = httpx.post("https://api.openai.com/v1/chat/completions", timeout=20,
                    headers={"Authorization": f"Bearer {cfg.openai_api_key}"},
                    json={"model": cfg.llm_model,
                          "messages": [{"role": "system", "content": SYSTEM_PROMPT},
                                       {"role": "user", "content": raw}]})
                r.raise_for_status()
                txt = r.json()["choices"][0]["message"]["content"].strip()
                if txt: return reply(txt, intent="cloud_llm")
            except Exception:
                return None
        if cfg.gemini_api_key:
            try:
                import httpx
                url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={cfg.gemini_api_key}"
                r = httpx.post(url, timeout=20, json={"contents": [{"parts": [{"text": SYSTEM_PROMPT + "\nUser: " + raw}]}]})
                r.raise_for_status()
                txt = r.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
                if txt: return reply(txt, intent="cloud_llm")
            except Exception:
                return None
        return None
