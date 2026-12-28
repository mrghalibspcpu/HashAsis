# HashAsis Architecture

HashAsis adapts [OpenJarvis](https://github.com/open-jarvis/OpenJarvis) (Stanford's
local-first personal-AI framework) to a phone. OpenJarvis itself is a desktop/server
Python+Rust stack (Ollama/vLLM engine, agent loop, MCP tools, Telegram/Gmail/WhatsApp
channels, Google connectors). HashAsis keeps its *ideas* and re-implements them natively:

| OpenJarvis concept | HashAsis implementation |
|---|---|
| Persona `configs/.../jarvis.md` | `hashassis/persona.py` — same loyal, dry-witted, calm British courtesy; spoken-only rules (no markdown, numbers spoken naturally) |
| Agent + tools (`calculator`, `web_search`, …) | `hashassis/core/brain.py` intent router + `tools/` (safe AST calculator, calendar, timers, device) |
| Channels: `whatsapp.py`, `gmail.py` | `connectors/` build the same deep links; the **Android bridge** executes them natively (contact lookup, dialer, SMS, Gmail intent) |
| Connectors: `gcalendar.py`, `gmail.py` | Local JSON calendar now; Google Calendar template links + OAuth-ready `GoogleCalendar` wrapper |
| Engine (Ollama/vLLM/llamacpp) | On-device deterministic brain (instant, offline) + optional OpenAI/Gemini when `OPENAI_API_KEY`/`GEMINI_API_KEY` is set |
| Voice extras (Kokoro TTS, faster-whisper STT) | Android native `TextToSpeech` + `SpeechRecognizer`; browser `speechSynthesis`/`SpeechRecognition`; server `voice/` wrappers |
| Server `127.0.0.1:8000` | FastAPI `hashassis/server.py` on `:8765`, serves the PWA |
| Frontend | Jarvis orb UI (`web/`) — reused as-is inside the APK's WebView |

## How the APK works
`MainActivity.kt` hosts the web UI in a WebView and exposes `AndroidBridge`
(`@JavascriptInterface`): `speak`, `startListening`, `setWakeLoop`, `whatsApp`,
`dial`, `sms`, `gmail`, `openUrl`, `openApp`, `addCalendar`, `setTimer`, `setAlarm`,
`battery`. Contact names are resolved via `ContactsContract` (needs READ_CONTACTS).
Wake-word mode loops `SpeechRecognizer` and forwards utterances containing
“HashAsis/Jarvis” to the JS brain.

## Privacy & offline
- Default: everything on-device; the only network calls are the apps HashAsis opens for you.
- Optional cloud LLM: only for questions the local brain doesn't answer, only if you set a key.
- Notes/events live in `data/hashasis.json` (server) / `localStorage` (web/APK).

## Roadmap (natural next steps)
1. **WhatsApp Business API / Cloud API** server-side sending (needs Meta app + number) — connector stub ready in `connectors/whatsapp.py`.
2. **Full Gmail/Calendar OAuth** (Google Cloud project + `credentials.json`) for read-inbox/real calendar sync; compose/insert already work via intents.
3. **On-device LLM** (e.g. ML Kit / llama.cpp via ONNX) for free-form chat offline — brain interface (`Brain.think`) is the seam.
4. **Foreground-service wake word** for true always-on listening (battery-aware).
