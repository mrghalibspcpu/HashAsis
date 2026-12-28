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

## v1.1.0 Agent — naye tareeqe
- **Update:** Puraana v1.0.x uninstall karke v1.1.0 lagao (signing key pehli dafa badli hai). Uske baad har naya version purane par update hoga. Permanent pakka karne ke liye repo Settings → Secrets mein `_SIGNING_SECRETS_DO_NOT_COMMIT.txt` wali 4 values laga kar file delete kar do.
- **Screen parho:** Voice tab → Agent Control → Accessibility ON karo. Phir bolo "Screen parho", "Back jao", "Home jao", "Scroll karo", "WhatsApp par tap karo" (jis cheez ka naam screen par likha ho).
- **WhatsApp parho:** Connect → WhatsApp Reading → Notification Access ON karo. Phir "Mere WhatsApp messages parho".
- **YouTube agent:** "Video like karo", "Comments parho" (analysis milega), "Comment karo: zabardast video".
- **Baghair API live jawab:** "Mausam kaisa hai Lahore mein?", "100 dollar kitne rupay?", "Bitcoin ki price?", "5 km kitne miles?", "Japan ka capital?", "Main 2005 mein paida hua, umar kitni?"
- **Connected Apps:** Connect tab → Connected Apps → Refresh → jis app ko awaz se kholna hai us par Connect.

## v1.2.0 — Koi API nahi chahiye
- App mein **built-in AI** hai (phone ke andar hi chalta hai, offline). Settings mein "Built-in AI: ready" nazar aye to samjho model load hai.
- Agar "lite mode" likha ho to samjho is build mein model bundle nahi hua — phir bhi offline brain, mausam/currency (internet par) sab chalega. Dono surat mein **koi API key lazmi nahi**.
- Try karo: "Pakistan kab bana?", "Islam ke 5 rukn?", "Japan ki currency?", "Average of 10, 20, 30", "50000 par 5 percent 3 saal simple interest", "Success ka matlab?", "Ek nazm likho dosti par", "Mausam kaisa hai?"

## v1.3.0 — Built-in AI (app ke andar)

- **Android APK mein asal on-device AI model hai** (SmolLM2-360M, LiteRT-LM). Chat ke liye **koi API key nahi chahiye**, internet bhi nahi chahiye — model phone ke andar hi jawab deta hai.
- Pehli dafa app khule to model load hone mein kuch seconds lag sakte hain.
- Fresh maloomat (mausam, currency, crypto) ke liye app free live sources bhi use karta hai; baqi sab offline brain se.
- Apk ka size bare (~375 MB) model ki wajah se hai — ye normal hai.

