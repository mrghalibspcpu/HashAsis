# HashAsis User Guide — Roman Urdu + English

Salam dost! Ye guide tumhen HashAsis ko bilkul asaan tareeqe se chalana sikhati hai.

## Shuru karna (2 minute)
1. **APK install karo:** GitHub repo ke **Actions** tab mein jaao → **Build HashAsis APK** ki latest run kholo → `HashAsis-APK` artifact download karo → `app-debug.apk` install karo.
2. App kholo aur **Microphone** ki permission dedo (bolne ke liye). **Contacts** permission bhi dedo taake "WhatsApp Ahmed" jaisi commands naam se chalain.
3. **Orb (gola) par tap karo** aur bolo — HashAsis sunega, jawab dega, aur kaam bhi karega!

## Hands-free: Wake Word
Upar **🎙 Wake word** button dabao. Ab jab chaaho bas bolo: **"Hey HashAsis, …"** — phone sunta rahega. Band karne ke liye dobara dabao.

## Kya bolo? (Misalein)
- 🧮 **Hisab:** "Calculate 45 times 12" — jawab milega. Aam alfaaz mein bhi chalega: "fifteen plus twenty".
- 📅 **Calendar:** "Add meeting tomorrow at 3 PM" · Subah ka plan: "Briefing"
- 💬 **WhatsApp:** "WhatsApp Ahmed saying main raste mein hoon" (English mein likho)
- 📧 **Gmail:** "Email ali@example.com saying hello there"
- ▶️ **YouTube:** "Play lo-fi music" ya "Play cricket highlights"
- 📞 **Call:** "Call mother" (Contacts mein naam hona chahiye)
- ⏱ **Timer/Alarm:** "Set a timer for 10 minutes" · "Wake me at 7 AM"
- 📝 **Notes:** "Note this down: dentist Friday ko hai"
- 🕐 **Time/Date/Joke:** bas pooch lo!

## Settings (⚙)
Apna **naam**, **sir/madam** bolne ka andaz, **voice ki language** (UK/US English, Urdu), aur **hands-free wake word** yahan set karo.

## Web version bhi hai
Agar APK abhi install na ho, browser mein bhi HashAsis chalega (voice ke liye Chrome behtar hai). Server chalane ke liye: `python3 -m hashassis.server` phir `http://127.0.0.1:8765`.

*HashAsis hamesha tumhari khidmat mein, dost. Koi masla ho to bas bolo: "Help".*

## v1.0.2 — Connectors lagao, asal kaam karao
1. **AI Brain (2 minute, free):** Connect tab → Groq (console.groq.com) ya Gemini (aistudio.google.com) free key banao → paste karke **Save** → **Test**. Ab HashAsis har sawal ka jawab dega aur voice chat karega.
2. **WhatsApp auto-send:** Connect tab → "WhatsApp Auto-Send" → Accessibility ON karo (Settings mein HashAsis select karke on). Phir bolo: "WhatsApp Ahmed saying main pohanch gaya" — HashAsis khud type karke Send dila dega. (Bina iske message type hota hai, Send aap dabate ho — Android ki had hai.)
3. **Gmail asal email:** myaccount.google.com → Security → 2-Step ON → App passwords → 16-char password banao → Connect tab mein Gmail + wo password save karo (server chal raha ho to). Phir "Check my inbox" asal emails parhega.
4. **Telegram:** @BotFather se bot banao → token + chat_id save karo → test message jayega.
5. Bolo: "Play Coke Studio" — video HashAsis player mein chalega. "Torch jalao", "Call mother", "Kya time hai" — sab asal mein hoga (permissions Settings se dedo).
