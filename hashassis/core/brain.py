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
            if re.search(r"\b(open|launch|start)\s+whatsapp\b", t) or t.strip() == "whatsapp":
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


        # --- 1.1.0 Agent intents (screen / WhatsApp read / YouTube tasks / live info, no API key) ---
        if re.search(r"(screen|page|window).*(parho|read|batao)", t):
            return reply("Screen parh raha hoon, sir…", {"type": "screen_read"}, "screen_read")
        if ("mere whatsapp" in t or "whatsapp messages" in t or "whatsapp parho" in t) and "chat parho" not in t:
            return reply("WhatsApp ki notifications check kar raha hoon, sir…", {"type": "read_whatsapp"}, "read_whatsapp")
        _m = re.search(r"([a-z][a-z ]*?)\s+(?:ka|ke)\s+chat\s+parho", t)
        if _m:
            return reply(f"{_m.group(1).title()} ka chat parh raha hoon, sir…",
                         {"type": "wa_read_chat", "contact_name": _m.group(1).strip(), "phone": ""}, "wa_read_chat")
        if t in ("back jao", "wapas jao", "go back"):
            return reply("Back ja raha hoon…", {"type": "global_action", "action": "back"}, "back")
        if t in ("home jao", "home par jao", "go home"):
            return reply("Home ja raha hoon…", {"type": "global_action", "action": "home"}, "home")
        if "scroll karo" in t or "scroll down" in t:
            return reply("Scroll kar raha hoon…", {"type": "scroll_action"}, "scroll")
        if "like karo" in t or "like kar do" in t or ("like" in t and ("youtube" in t or "video" in t)):
            q = re.sub(r"\b(like|karo|kar|do|video|youtube|this|the|please|ko)\b", " ", t).strip()
            q = re.sub(r"\s+", " ", q)
            return reply("Video like kar raha hoon, sir…", {"type": "yt_like", "query": q or "trending"}, "yt_like")
        if re.search(r"(comments|comment).*(parho|read|batao|analysis)", t) or "video ke comments" in t:
            q = re.sub(r"\b(comments|comment|parho|read|batao|analysis|analyse|video|ke|youtube)\b", " ", t).strip()
            q = re.sub(r"\s+", " ", q)
            return reply("Comments parh kar analysis kar raha hoon, sir…", {"type": "yt_comments", "query": q or "trending"}, "yt_comments")
        _m = re.search(r"comment\s+(?:karo|kar do|likho|post karo)[: ]*(.+)", t)
        if _m:
            return reply(f"Comment post karoon: {_m.group(1)}? Confirm karo, sir.",
                         {"type": "yt_comment", "query": "trending", "text": _m.group(1).strip(), "sensitive": True}, "yt_comment")
        if re.search(r"\b(weather|mausam)\b", t):
            _wm = re.search(r"(?:in|for)\s+([a-z ]+)$", t)
            city = _wm.group(1).strip().title() if _wm else "Islamabad"
            wx = "Mausam abhi nahi mil saka, sir — internet check karo."
            try:
                import httpx as _hx
                _g = _hx.get("https://geocoding-api.open-meteo.com/v1/search",
                             params={"name": city, "count": 1, "language": "en", "format": "json"}, timeout=12).json()
                _pl = (_g.get("results") or [None])[0]
                if _pl:
                    _w = _hx.get("https://api.open-meteo.com/v1/forecast",
                                  params={"latitude": _pl["latitude"], "longitude": _pl["longitude"],
                                          "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code",
                                          "timezone": "auto"}, timeout=12).json()
                    _c = _w.get("current", {})
                    wx = (f"{_pl.get('name', city)} mein abhi {round(_c.get('temperature_2m', 0))}°C hai, sir. "
                          f"Nami {_c.get('relative_humidity_2m')}% , hawa {round(_c.get('wind_speed_10m', 0))} km/h.")
            except Exception:
                pass
            return reply(wx, {"type": "weather", "city": city}, "weather")
        _m = re.fullmatch(r"(?:convert\s+)?([\d,.]+)\s*([a-z]{3})\s+(?:to|in)\s+([a-z]{3})", t)
        if _m:
            amt, frm, to_c = _m.group(1).replace(",", ""), _m.group(2).upper(), _m.group(3).upper()
            txt = "Currency rate abhi nahi mil saka, sir — internet check karo."
            try:
                import httpx as _hx
                _r = _hx.get(f"https://open.er-api.com/v6/latest/{frm}", timeout=12).json()
                _rate = (_r.get("rates") or {}).get(to_c)
                if _rate:
                    txt = f"{amt} {frm} = {float(amt) * float(_rate):,.2f} {to_c}, sir. (Live rate)"
            except Exception:
                pass
            return reply(txt, {"type": "currency", "amount": amt, "from": frm, "to": to_c}, "currency")
        _m = re.search(r"\b(bitcoin|btc|ethereum|eth|solana)\b", t)
        if _m and re.search(r"price|rate|qimat|kitna", t):
            _ids = {"bitcoin": "bitcoin", "btc": "bitcoin", "ethereum": "ethereum", "eth": "ethereum", "solana": "solana"}
            _cid = _ids[_m.group(1)]
            txt = f"{_cid.title()} ki price abhi nahi mil saka, sir."
            try:
                import httpx as _hx
                _j = _hx.get("https://api.coingecko.com/api/v3/simple/price",
                             params={"ids": _cid, "vs_currencies": "usd,pkr"}, timeout=12).json()
                _v = _j.get(_cid) or {}
                if _v:
                    txt = f"{_cid.title()} ki price ${float(_v.get('usd', 0)):,.2f} — PKR {float(_v.get('pkr', 0)):,.0f}, sir."
            except Exception:
                pass
            return reply(txt, {"type": "crypto", "coinId": _cid, "coinName": _cid.title()}, "crypto")
        _m = re.match(r"^([a-z][a-z ]*?)\s+(?:kholo|khol do)$", t) or re.match(r"^(?:open|launch|start)\s+(.+)$", t)
        if _m and not re.search(r"calculator|whatsapp|youtube|gmail|torch|\d", _m.group(1)):
            return reply(f"{_m.group(1).strip().title()} khol raha hoon, sir…",
                         {"type": "open_named_app", "app": _m.group(1).strip()}, "open_named_app")


        # --- 1.2.0 built-in knowledge pack (offline, no API) ---
        if re.search(r"pakistan.*(found|banaya|azadi|independence)|quaid|jinnah|14 august", t):
            return reply("Pakistan 14 August 1947 ko bana, sir. Founder Quaid-e-Azam Muhammad Ali Jinnah hain, capital Islamabad, qomi zuban Urdu.")
        if "five pillars" in t or "islam ke 5" in t or "panch rukn" in t:
            return reply("Islam ke 5 rukn: Kalima, Namaz, Roza, Zakat, Hajj (istitaat ho to), sir.")
        if "how many surah" in t or "surah kitni" in t or ("114" in t and "surah" in t):
            return reply("Quran mein 114 surah hain, sir. Sab se lambi Al-Baqarah (286 ayat), sab se chhoti Al-Kausar.")
        if "planets" in t or "sayyaray" in t:
            return reply("8 sayyaray hain, sir: Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus, Neptune.")
        if "how many bones" in t or "haddiyan kitni" in t:
            return reply("Bare insan mein 206 haddiyan hoti hain, sir.")
        if "national flower" in t or "qomi phool" in t:
            return reply("Pakistan ka qomi phool Chambeli (Jasmine) hai, sir. Qomi janwar Markhor, qomi shajar Deodar.")
        _facts = {
            "japan": ("Yen", "Japanese"), "china": ("Yuan", "Mandarin"), "india": ("Rupee (INR)", "Hindi"),
            "usa": ("Dollar ($)", "English"), "america": ("Dollar ($)", "English"), "england": ("Pound", "English"),
            "france": ("Euro", "French"), "germany": ("Euro", "German"), "turkey": ("Lira", "Turkish"),
            "canada": ("Canadian Dollar", "English/French"), "australia": ("Australian Dollar", "English"),
            "pakistan": ("Rupee (PKR)", "Urdu"), "brazil": ("Real", "Portuguese"), "russia": ("Rouble", "Russian"),
            "egypt": ("Egyptian Pound", "Arabic"), "iran": ("Rial", "Persian"), "bangladesh": ("Taka", "Bengali"),
            "malaysia": ("Ringgit", "Malay"), "thailand": ("Baht", "Thai"), "qatar": ("Riyal", "Arabic"),
            "saudi arabia": ("Riyal", "Arabic"), "uae": ("Dirham", "Arabic"), "emirates": ("Dirham", "Arabic"),
            "korea": ("Won", "Korean"),
        }
        for _ctry, (_cur, _lang) in _facts.items():
            if _ctry in t:
                if re.search(r"currency|mudra|paisa|curency", t):
                    return reply(f"{_ctry.title()} ki currency {_cur} hai, sir.", intent="countryfact")
                if re.search(r"zuban|language|bhasha|boli", t):
                    return reply(f"{_ctry.title()} ki zuban {_lang} hai, sir.", intent="countryfact")
        if "average" in t or "ausat" in t:
            _nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", t)]
            if 2 <= len(_nums) <= 20:
                _avg = sum(_nums) / len(_nums)
                return reply(f"In numbers ka average {round(_avg, 2)} hai, sir. ({', '.join(str(int(n) if n == int(n) else n) for n in _nums)})", intent="average")
        if "simple interest" in t or "sood kitna" in t:
            _nums = [float(x.group(0).replace(",", "")) for x in re.finditer(r"[\d,.]+", t)]
            if len(_nums) >= 3:
                _si = _nums[0] * _nums[1] * _nums[2] / 100
                return reply(f"Simple sood: {_nums[0]:g} par {_nums[1]:g}% jab {_nums[2]:g} saal = {round(_si, 2)} rupay, sir.", intent="interest")
        if "poem" in t or "nazm" in t:
            _topic = "zindagi"
            for _k in ("dosti", "mohabbat", "maa", "pakistan", "umeed"):
                if _k in t:
                    _topic = _k
            return reply(f"{_topic} par chhoti nazm, sir:\n\nHar subah nayi umeed lekar uthta hai dil,\n{_topic} ka naam lekar bharosa karta hai dil.\nMehnat se har mushkil asaan hai.\n\nPasand aye to bolo: ek aur nazm.", intent="poem")
        if "meaning of" in t or "ka matlab" in t:
            _m = re.search(r"(?:meaning of|matlab(?: kya hai)?(?: of)?\s*[:]?|([a-z][a-z ]{1,24}?)\s+ka matlab)", t)
            _w = ""
            _m1 = re.search(r"meaning of\s+([a-z ]+)", t)
            _m2 = re.match(r"^([a-z][a-z ]{1,24}?)\s+ka matlab", t)
            if _m1:
                _w = _m1.group(1).strip()
            elif _m2:
                _w = _m2.group(1).strip()
            _mini = {"success": "kamyabi", "happy": "khush", "beautiful": "khubsurat", "friend": "dost",
                     "knowledge": "ilm", "courage": "himmat", "freedom": "azadi", "dream": "khwab",
                     "future": "mustaqbil", "education": "taleem", "health": "sehat", "money": "paisa"}
            if _w in _mini:
                return reply(f'"{_w}" ka matlab hai: {_mini[_w]}, sir.', intent="define")
            if _w and len(_w.split()) <= 3:
                return reply(f'"{_w.title()}" ka matlab dhoondh raha hoon, sir…',
                             {"type": "define", "word": _w}, "define")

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
