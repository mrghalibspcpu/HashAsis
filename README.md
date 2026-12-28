# HashAsis — Hash Assistant 🤖 v1.0.2

**Your personal Jarvis, on your phone.** Fast, beautiful, professional and foolproof.
Talk to it hands-free — it answers, speaks, calculates, manages your calendar,
messages on WhatsApp, composes Gmail, plays YouTube, places calls, sets timers
and alarms, takes notes, and opens apps for you.

Inspired by [OpenJarvis](https://github.com/open-jarvis/OpenJarvis)
("Personal AI, on Personal Devices") — locally-first architecture, Jarvis persona,
tools & connectors — re-imagined as a native Android app + installable web app.

---

## 🆕 v1.2.0 — Built-in AI, NO API needed
- 🧠 **On-device AI model app ke andar** (MediaPipe, offline): CI model bundle karta hai — koi API key, koi limit, koi error nahi. Aam sawal + guftagu phone par hi.
- 📚 **Bara offline knowledge brain:** Pakistan/Islam/science/world facts, currencies, capitals, average/SI/percent-change hisab, conversions, word meanings, nazm/qoutes — baghair internet bhi.
- 🌐 **Live free sources (auto, no key):** mausam, currency, crypto, dictionary, Wikipedia, bara math (mathjs).
- 🔌 API keys sirf optional hain (behtar jawab ke liye) — na lagao to HashAsis phir bhi pura chalta hai.

## 🆕 v1.1.0 — Agent Edition (no API needed!)
- 🤖 **Full mobile agent (Accessibility):** screen parho, back/home/scroll/tap-by-text, WhatsApp chat parho, YouTube like + comments parho/analysis + comment post karo — sab awaz se
- 💬 **WhatsApp reading:** Notification Access se aane wale messages parho ("mere WhatsApp messages parho")
- 📱 **Connected Apps:** phone ki saari installed apps Connect tab mein connect karo, phir "Open TikTok/Daraz/…" awaz se kholo
- 🧠 **Baghair API khud ka brain:** live mausam (Open-Meteo), currency rates, crypto prices, conversions, capitals, age/date hisab, naam yaad rakhna — koi key nahi chahiye. (AI key optional hai extra guftagu ke liye.)
- 🔄 **Update-over-old:** stable signing — naya APK purane ke upar update hoga (ek dafa v1.0.x uninstall karke v1.1.0 lagao, phir hamesha update)

## 🆕 v1.0.2 — Real working assistant (not just app-opener!)
- 💬 **Asli guftagu:** Connectors mein Groq/Gemini/OpenAI free key lagao → har sawal ka jawab, voice chat (sunna→bolna→sunna loop)
- 💬 **WhatsApp asal send:** Accessibility auto-send (khud type + Send) ya WhatsApp Cloud API connector (server se send)
- 📧 **Gmail asal bhejna/parhna:** Gmail + App Password connector (SMTP/IMAP) — “Check my inbox” asal emails sunayega
- ✈️ **Telegram bot connector:** asal messages kahin se bhi bhejho
- ▶️ **YouTube in-app player:** “Play …” → video HashAsis ke andar full-screen player mein
- 📞 **Asal call/SMS/torch/calendar:** CALL/SMS permissions se asal call mila dega, asal SMS bhejega (SmsManager), torch toggle, device calendar asal parho/likho
- 🔌 **Connectors tab:** har service khud add/configure/test karo — keys sirf device/server par save
- 🎨 **Professional UI + naya icon:** Chat / Voice / Connect / Calendar / Settings, Roman Urdu commands bhi (“kya time hai”, “torch jalao”)
- 🔒 Sensitive kaam (call/SMS/email/bhejma) hamesha aapki confirmation se

## 📱 Get the APK (real Android app)

1. Open this repo's **Actions** tab → **Build HashAsis APK** → latest run.
2. Download the **`HashAsis-APK`** artifact → unzip → install `app-debug.apk`.
3. Allow "install from unknown sources" if Android asks.
4. Open **HashAsis**, grant **Microphone** (+ Contacts for name-based calls/messages), and talk!

> Why GitHub Actions builds it: the APK needs JDK 17 + Android SDK. The workflow
> installs everything, builds the app, and uploads the APK as a downloadable artifact.

Prefer building locally? Open `android/` in **Android Studio** (Ladybug or newer),
let it sync, then **Run ▶** on your phone — or run `./gradlew assembleDebug`
(needs JDK 17 + Android SDK 34; the `web/` UI is copied into `android/app/src/main/assets/`).

## 🌐 Instant web app (no install)
Serve it locally and HashAsis works in your phone browser immediately:

```bash
pip install -r requirements.txt
python3 -m hashassis.server        # → http://127.0.0.1:8765
```

Or `pip install .` then run `hashasis serve`. The web app is a full PWA with an
offline brain, voice (Chrome/Edge) and every feature below. Add to home screen to install it.

## 🎤 Hands-free voice
- **Tap the orb / 🎤** and speak — HashAsis listens, thinks, speaks and acts.
- **Wake word:** turn on **Wake word** and just say **“Hey HashAsis …”** anytime.
  (In the APK this loops the Android speech recogniser natively; in the browser it uses continuous recognition.)

## 🗣 Things to say (English — Urdu/Roman Urdu understanding grows with the cloud brain)
| Say this | HashAsis does |
|---|---|
| “Calculate 45 times 12” · “What is 20 percent of 500?” | 🧮 Instant answer (numbers in words work too) |
| “Add meeting tomorrow at 3 PM” · “Briefing” | 📅 Calendar event + morning digest |
| “WhatsApp Ahmed saying I am on my way” | 💬 Opens WhatsApp chat to Ahmed (contact lookup!) |
| “Email Fatima about the report, saying …” | 📧 Gmail compose, ready to send |
| “Play lo-fi music” · “Play cricket highlights on YouTube” | ▶️ YouTube / YouTube Music |
| “Call mother” · “Call +92 …” | 📞 Dialer (name → number via contacts) |
| “Set a timer for 10 minutes” · “Wake me at 7 AM” | ⏱ Alarm-clock intents in the app |
| “Note this down: buy milk” · “My notes” | 📝 Persistent notes |
| “Open Spotify / Gmail / Maps” · “Where is Faisal Mosque?” | 📱 Apps, sites, search & maps |
| “What is the time?” · “Tell me a joke” | 🕐 Answers, small talk — Jarvis style |

Everything also works by tapping the quick-action chips, the calculator keypad,
or the Calendar panel. Settings let you set your name, honorific (sir/madam),
voice language (UK/US/Pakistan English, Urdu) and voice on/off.

## 🏗 Architecture (OpenJarvis → mobile)
```
hashassis/                 Python brain (local-first server + CLI)
  core/brain.py            Intent router: greetings, calc, calendar, devices…
  core/config.py           Env config (OPENAI_API_KEY / GEMINI_API_KEY optional)
  persona.py               Jarvis persona from OpenJarvis, spoken-optimised
  tools/calculator.py      Safe AST calculator (no eval)
  tools/calendar_tool.py   Briefings + event parsing
  tools/device.py          Timers, clocks, app packages
  connectors/              whatsapp.py · gmail.py · youtube.py · google_calendar.py
  voice/                   stt.py (faster-whisper) · tts.py (pyttsx3) — server side
  memory.py                SQLite-free JSON store: notes/events/history
  server.py                FastAPI: serves web/ + /api/chat
web/                       PWA (index.html, app.js, styles.css) — works offline,
                           mirrors the Python brain in JS, native bridge aware
android/                   Native Kotlin app: WebView + AndroidBridge
                           (SpeechRecognizer, TextToSpeech, contacts,
                           WhatsApp/dial/SMS/Gmail/calendar/timer intents)
```

**Offline-first & private:** the brain runs on-device; no key needed.
Add `OPENAI_API_KEY` or `GEMINI_API_KEY` and unknown questions are answered by
the cloud LLM with the Jarvis persona — device actions always stay local.

## 🧪 Tests & dev
```bash
pip install -r requirements.txt
python3 -m pytest tests -q        # brain + calculator tests
python3 -m hashassis calc 25 times 4
python3 -m hashassis chat "briefing"
node --check web/app.js
```

## 📄 Docs
- [Architecture & roadmap](docs/ARCHITECTURE.md) — how OpenJarvis concepts map to mobile, WhatsApp Business API path, always-on listening notes.
- [User guide (Roman Urdu + English)](docs/USER_GUIDE.md)

Apache-2.0 · Made with ❤️ for HashAsis — *Hash Assistant, at your service, sir.*

## v1.3.0 — Built-in AI inside the app (no API at all)

- **Real on-device LLM bundled in the APK**: SmolLM2-360M-Instruct (`.litertlm`, ~374 MB) runs locally via **LiteRT-LM** (`com.google.ai.edge.litertlm:litertlm-android:0.16.1`). No API key, no internet needed for chat — the model initializes on first launch and answers offline.
- Everything from v1.2.0 remains: offline knowledge brain (facts, currency/language table, average/simple-interest/percent-change, mini-dictionary), live free sources (weather/currency/crypto/Wikipedia/math), agent controls (screen tap/scroll, WhatsApp reading, YouTube like/comment), connected apps.
- Note: the bundled model is small (360M) — great for everyday chat in English/Roman Urdu, best topped up by the live sources for fresh facts.

