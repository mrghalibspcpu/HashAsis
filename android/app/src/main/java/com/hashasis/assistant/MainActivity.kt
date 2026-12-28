package com.hashasis.assistant

import android.Manifest
import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.hardware.camera2.CameraManager
import android.telephony.SmsManager
import android.provider.Settings
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONArray
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONObject
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.SamplerConfig
import java.net.URLEncoder
import java.util.Calendar
import java.util.Locale

/**
 * HashAsis — Hash Assistant (Android app).
 *
 * A Jarvis-style shell: the beautiful web UI runs in a WebView, while this
 * activity provides the real phone superpowers through a JS bridge:
 * native speech-to-text, text-to-speech, contacts lookup, WhatsApp deep
 * links, dialer, SMS, Gmail, calendar insert, timers, alarms and app launch.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeak: String? = null
    private var recognizer: SpeechRecognizer? = null
    private var listening = false
    private var wakeLoop = false
    @Volatile private var litertEngine: Engine? = null
    @Volatile private var llmReady = false
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        webView = findViewById(R.id.webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            builtInZoomControls = false
            displayZoomControls = false
        }
        webView.webViewClient = object : WebViewClient() {
            override fun onReceivedError(
                view: WebView?, request: android.webkit.WebResourceRequest?,
                error: android.webkit.WebResourceError?
            ) {
                // Offline-first app: local assets should always load. Nothing to do.
                super.onReceivedError(view, request, error)
            }
        }
        webView.webChromeClient = WebChromeClient()
        webView.addJavascriptInterface(Bridge(), "AndroidBridge")
        webView.loadUrl("file:///android_asset/index.html")

        initTts()
        initLlm()
        requestNeededPermissions()
    }

    private fun requestNeededPermissions() {
        val wanted = mutableListOf<String>()
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
            wanted.add(Manifest.permission.RECORD_AUDIO)
        if (checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED)
            wanted.add(Manifest.permission.READ_CONTACTS)
        if (wanted.isNotEmpty()) requestPermissions(wanted.toTypedArray(), 7)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int, permissions: Array<out String>, grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 7 && grantResults.isNotEmpty() && grantResults[0] != PackageManager.PERMISSION_GRANTED) {
            toast("🎤 Microphone permission helps HashAsis hear you hands-free")
        }
    }

    /* ---------------- TTS ---------------- */
    private fun initTts() {
        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val ok = tts?.setLanguage(Locale.UK) == TextToSpeech.LANG_AVAILABLE ||
                    tts?.setLanguage(Locale.US) == TextToSpeech.LANG_AVAILABLE ||
                    tts?.setLanguage(Locale.getDefault()) == TextToSpeech.LANG_AVAILABLE
                ttsReady = ok
                try {
                    tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}
                        override fun onDone(utteranceId: String?) {
                            evalJs("window.__hashasisSpeakDone && window.__hashasisSpeakDone()")
                        }
                        @Deprecated("deprecated")
                        override fun onError(utteranceId: String?) {
                            evalJs("window.__hashasisSpeakDone && window.__hashasisSpeakDone()")
                        }
                        override fun onError(utteranceId: String?, errorCode: Int) {
                            evalJs("window.__hashasisSpeakDone && window.__hashasisSpeakDone()")
                        }
                    })
                } catch (e: Exception) {}
                pendingSpeak?.let { speakNow(it) }
                pendingSpeak = null
            }
        }
    }

    private fun speakNow(text: String) {
        try {
            tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "hashasis-utterance")
        } catch (e: Exception) {
            // Speech fell back silently; the text is already on screen.
        }
    }

    /* ---------------- Speech recognition ---------------- */
    private fun ensureRecognizer(): SpeechRecognizer? {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            toast("🎤 Speech recognition isn't available on this device — you can type instead")
            return null
        }
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this)
            recognizer?.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
                override fun onResults(results: Bundle?) {
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val text = matches?.firstOrNull().orEmpty()
                    listening = false
                    deliverVoiceResult(text)
                    if (wakeLoop) restartWakeSoon()
                }
                override fun onError(error: Int) {
                    listening = false
                    evalJs("window.__hashasisSetListening && window.__hashasisSetListening(false)")
                    if (wakeLoop) restartWakeSoon()
                }
            })
        }
        return recognizer
    }

    private fun restartWakeSoon() {
        mainHandler.postDelayed({ if (wakeLoop) startRecognitionInternal() }, 700)
    }

    private fun startRecognitionInternal() {
        val rec = ensureRecognizer() ?: return
        if (listening) return
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag())
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
        }
        try {
            listening = true
            evalJs("window.__hashasisSetListening && window.__hashasisSetListening(true)")
            rec.startListening(intent)
        } catch (e: Exception) {
            listening = false
            if (wakeLoop) restartWakeSoon()
        }
    }

    private fun deliverVoiceResult(text: String) {
        val quoted = JSONObject.quote(text)
        evalJs("window.__hashasisVoiceResult && window.__hashasisVoiceResult($quoted)")
    }

    private fun evalJs(js: String) {
        runOnUiThread {
            try { webView.evaluateJavascript(js) { } } catch (e: Exception) { /* view gone */ }
        }
    }

    private fun toast(msg: String) {
        runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_SHORT).show() }
    }

    /* ---------------- Contacts ---------------- */
    private fun lookupContactPhone(name: String): String {
        if (name.isBlank()) return ""
        if (checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) return ""
        val queryName = name.trim()
        val uri = ContactsContract.CommonDataKinds.Phone.CONTENT_URI
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.NUMBER,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME
        )
        try {
            contentResolver.query(
                uri, projection,
                "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?",
                arrayOf("%$queryName%"), null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                    )
                    if (idx >= 0) return cursor.getString(idx)?.replace(Regex("[^\\d+]"), "") ?: ""
                }
            }
        } catch (e: Exception) {
            // Fall through: caller degrades gracefully to name-only deep links.
        }
        return ""
    }


    /** All launchable apps on the device as (label, package), sorted by label. */
    @Suppress("DEPRECATION")
    private fun launchableApps(): List<Pair<String, String>> {
        return try {
            val pm = packageManager
            val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val infos = pm.queryIntentActivities(intent, 0)
            val map = LinkedHashMap<String, String>()
            for (r in infos) {
                val pkg = r.activityInfo.packageName
                if (pkg == packageName) continue
                if (!map.containsKey(pkg)) map[pkg] = r.loadLabel(pm).toString()
            }
            map.entries.map { it.value to it.key }.sortedBy { it.first.lowercase() }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun resolvePhoneOuter(nameOrPhone: String): String {
        val raw = nameOrPhone.trim()
        val digits = raw.replace(Regex("[^\\d+]"), "")
        if (digits.count { it.isDigit() } >= 7) {
            return if (digits.startsWith("+")) digits.substring(1) else digits
        }
        val fromContacts = lookupContactPhone(raw)
        return if (fromContacts.isNotEmpty()) {
            if (fromContacts.startsWith("+")) fromContacts.substring(1) else fromContacts
        } else digits
    }

    private fun startView(url: String, pkg: String? = null): Boolean {
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            if (!pkg.isNullOrBlank()) intent.setPackage(pkg)
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
            true
        } catch (e: Exception) {
            false
        }
    }

    /* ---------------- The JavaScript bridge ---------------- */
    inner class Bridge {

        @JavascriptInterface
        fun speak(text: String) {
            runOnUiThread {
                if (ttsReady) speakNow(text) else pendingSpeak = text
            }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            runOnUiThread { try { tts?.stop() } catch (e: Exception) {} }
        }

        @JavascriptInterface
        fun startListening() {
            runOnUiThread { startRecognitionInternal() }
        }

        @JavascriptInterface
        fun stopListening() {
            runOnUiThread {
                try { recognizer?.stopListening(); recognizer?.cancel() } catch (e: Exception) {}
                listening = false
            }
        }

        @JavascriptInterface
        fun setWakeLoop(on: Boolean) {
            runOnUiThread {
                wakeLoop = on
                if (on) startRecognitionInternal()
                else {
                    try { recognizer?.stopListening(); recognizer?.cancel() } catch (e: Exception) {}
                    listening = false
                }
            }
        }

        @JavascriptInterface
        fun whatsApp(contactName: String, phone: String, text: String): Boolean {
            val resolved = resolvePhone(phone.ifBlank { contactName })
            val encoded = URLEncoder.encode(text ?: "", "UTF-8").replace("+", "%20")
            val url = if (resolved.isNotBlank()) "https://wa.me/$resolved?text=$encoded"
                      else "https://wa.me/?text=$encoded"
            return startView(url)
        }

        @JavascriptInterface
        fun dial(dest: String): Boolean {
            val resolved = resolvePhone(dest)
            val target = resolved.ifBlank { dest.trim() }
            return try {
                val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$target"))
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun sms(dest: String, body: String): Boolean {
            val resolved = resolvePhone(dest)
            return try {
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$resolved"))
                intent.putExtra("sms_body", body ?: "")
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun gmail(to: String, subject: String, body: String): Boolean {
            val uri = Uri.Builder().scheme("mailto").path(to ?: "").build()
            val intent = Intent(Intent.ACTION_SENDTO, uri).apply {
                putExtra(Intent.EXTRA_SUBJECT, subject ?: "")
                putExtra(Intent.EXTRA_TEXT, body ?: "")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            return try {
                startActivity(intent)
                true
            } catch (e: Exception) {
                val fallback = Intent(Intent.ACTION_VIEW, Uri.parse("https://mail.google.com/mail/?view=cm&fs=1"))
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try { startActivity(fallback); true } catch (e2: Exception) { false }
            }
        }

        @JavascriptInterface
        fun openUrl(url: String): Boolean = startView(url)

        @JavascriptInterface
        fun openApp(pkg: String, appName: String): Boolean {
            if (!pkg.isNullOrBlank()) {
                try {
                    val launch = packageManager.getLaunchIntentForPackage(pkg)
                    if (launch != null) {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(launch)
                        return true
                    }
                } catch (e: Exception) { /* fall through */ }
            }
            return false
        }

        @JavascriptInterface
        fun addCalendar(
            title: String, beginMillis: Long, endMillis: Long,
            description: String, location: String
        ): Boolean {
            return try {
                val intent = Intent(Intent.ACTION_INSERT)
                    .setData(CalendarContract.Events.CONTENT_URI)
                    .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, beginMillis)
                    .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endMillis)
                    .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, false)
                    .putExtra(CalendarContract.Events.TITLE, title ?: "Appointment")
                    .putExtra(CalendarContract.Events.DESCRIPTION, description ?: "")
                    .putExtra(CalendarContract.Events.EVENT_LOCATION, location ?: "")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun setTimer(seconds: Int, label: String): Boolean {
            return try {
                val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                    putExtra(AlarmClock.EXTRA_LENGTH, seconds)
                    putExtra(AlarmClock.EXTRA_MESSAGE, label ?: "Timer")
                    putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun setAlarm(hour: Int, minute: Int, label: String): Boolean {
            return try {
                val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                    putExtra(AlarmClock.EXTRA_HOUR, hour)
                    putExtra(AlarmClock.EXTRA_MINUTES, minute)
                    putExtra(AlarmClock.EXTRA_MESSAGE, label ?: "Wake up")
                    putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }


        /** Resolve a contact name (or raw number) to international digits. */
        @JavascriptInterface
        fun resolvePhone(nameOrPhone: String): String {
            return resolvePhoneOuter(nameOrPhone)
        }

        /** Real in-app YouTube playback: search (no key, feeds endpoint) -> PlayerActivity. */
        @JavascriptInterface
        fun youtubePlay(query: String): Boolean {
            val q = query.trim()
            Thread {
                var videoId = ""
                var title = q
                try {
                    val url = URL(
                        "https://www.youtube.com/feeds/videos.xml?search_query=" +
                            URLEncoder.encode(q, "UTF-8")
                    )
                    val conn = (url.openConnection() as HttpURLConnection).apply {
                        connectTimeout = 12000
                        readTimeout = 12000
                        setRequestProperty("User-Agent", "HashAsis/1.0.2 Android")
                    }
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    videoId = Regex("<yt:videoId>([^<]+)</yt:videoId>").find(body)?.groupValues?.get(1).orEmpty()
                    val titles = Regex("<title>([^<]+)</title>").findAll(body).map { it.groupValues[1] }.toList()
                    if (titles.size > 1) title = titles[1]
                } catch (e: Exception) {
                    // fall through to results page
                }
                runOnUiThread {
                    try {
                        val intent = Intent(this@MainActivity, PlayerActivity::class.java).apply {
                            putExtra(PlayerActivity.EXTRA_VIDEO_ID, videoId)
                            putExtra(PlayerActivity.EXTRA_QUERY, q)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                    } catch (e: Exception) {
                        startView("https://www.youtube.com/results?search_query=" + URLEncoder.encode(q, "UTF-8"))
                    }
                }
            }.start()
            return q.isNotBlank()
        }

        /** Upcoming device calendar events as JSON [{title,begin,location}]. */
        @JavascriptInterface
        fun listCalendar(): String {
            val out = JSONArray()
            if (checkSelfPermission(Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED) {
                // Fall back to querying anyway for the intent-insert path; returns empty if denied.
            }
            try {
                val now = System.currentTimeMillis()
                val projection = arrayOf(
                    CalendarContract.Events.TITLE,
                    CalendarContract.Events.DTSTART,
                    CalendarContract.Events.EVENT_LOCATION
                )
                contentResolver.query(
                    CalendarContract.Events.CONTENT_URI, projection,
                    "${CalendarContract.Events.DTSTART} >= ?",
                    arrayOf(now.toString()),
                    "${CalendarContract.Events.DTSTART} ASC"
                )?.use { cursor ->
                    var count = 0
                    while (cursor.moveToNext() && count < 20) {
                        val o = JSONObject()
                        o.put("title", cursor.getString(0) ?: "Event")
                        o.put("begin", cursor.getLong(1))
                        o.put("location", cursor.getString(2) ?: "")
                        out.put(o); count++
                    }
                }
            } catch (e: Exception) {
                // permission denied etc. -> empty list, JS keeps local calendar
            }
            return out.toString()
        }

        /** Insert directly into device calendar (needs WRITE_CALENDAR). */
        @JavascriptInterface
        fun insertCalendarDirect(
            title: String, beginMillis: Long, endMillis: Long,
            description: String, location: String
        ): Boolean {
            if (checkSelfPermission(Manifest.permission.WRITE_CALENDAR) != PackageManager.PERMISSION_GRANTED) return false
            return try {
                var calId = -1L
                contentResolver.query(
                    CalendarContract.Calendars.CONTENT_URI,
                    arrayOf(CalendarContract.Calendars._ID), null, null, null
                )?.use { c -> if (c.moveToFirst()) calId = c.getLong(0) }
                if (calId < 0) return false
                val values = ContentValues().apply {
                    put(CalendarContract.Events.CALENDAR_ID, calId)
                    put(CalendarContract.Events.TITLE, title ?: "Appointment")
                    put(CalendarContract.Events.DESCRIPTION, description ?: "")
                    put(CalendarContract.Events.EVENT_LOCATION, location ?: "")
                    put(CalendarContract.Events.DTSTART, beginMillis)
                    put(CalendarContract.Events.DTEND, endMillis)
                    put(CalendarContract.Events.EVENT_TIMEZONE, java.util.TimeZone.getDefault().id)
                    put(CalendarContract.Events.ALL_DAY, 0)
                }
                val uri = contentResolver.insert(CalendarContract.Events.CONTENT_URI, values)
                uri != null
            } catch (e: Exception) { false }
        }

        /** Real torch toggle via CameraManager (no camera permission needed). */
        @JavascriptInterface
        fun setTorch(on: Boolean): Boolean {
            return try {
                val cm = getSystemService(CAMERA_SERVICE) as? CameraManager ?: return false
                var done = false
                for (id in cm.cameraIdList) {
                    val hasFlash = try {
                        cm.getCameraCharacteristics(id).get(
                            android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE
                        ) == true
                    } catch (e: Exception) { false }
                    if (hasFlash) { cm.setTorchMode(id, on); done = true; break }
                }
                done
            } catch (e: Exception) { false }
        }

        /** Real call (needs CALL_PHONE) else dialer UI. */
        @JavascriptInterface
        fun callDirect(dest: String): Boolean {
            val resolved = resolvePhoneOuter(dest)
            val target = resolved.ifBlank { dest.trim() }
            if (target.isBlank()) return false
            return try {
                val intent = if (checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED) {
                    Intent(Intent.ACTION_CALL, Uri.parse("tel:$target"))
                } else {
                    Intent(Intent.ACTION_DIAL, Uri.parse("tel:$target"))
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        /** Real SMS via SmsManager (needs SEND_SMS) else composer UI. */
        @JavascriptInterface
        fun smsDirect(dest: String, body: String): Boolean {
            val resolved = resolvePhoneOuter(dest)
            if (resolved.isBlank()) return false
            if (checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED) {
                return try {
                    val sm: SmsManager = if (Build.VERSION.SDK_INT >= 31) {
                        getSystemService(SmsManager::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        SmsManager.getDefault()
                    }
                    val parts = sm.divideMessage(body ?: "")
                    if (parts.size > 1) sm.sendMultipartTextMessage(resolved, null, parts, null, null)
                    else sm.sendTextMessage(resolved, null, body ?: "", null, null)
                    true
                } catch (e: Exception) { false }
            }
            return try {
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$resolved"))
                intent.putExtra("sms_body", body ?: "")
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        /** WhatsApp auto-send: arm accessibility service, open chat (text prefilled). */
        @JavascriptInterface
        fun whatsappAutoSend(contactName: String, phone: String, text: String): Boolean {
            val resolved = resolvePhoneOuter(phone.ifBlank { contactName })
            val msg = text ?: ""
            HashAsisAccessibilityService.startJob("wa_send", msg)
            val encoded = URLEncoder.encode(msg, "UTF-8").replace("+", "%20")
            val url = if (resolved.isNotBlank()) "https://wa.me/$resolved?text=$encoded"
                      else "https://wa.me/?text=$encoded"
            val opened = startView(url)
            if (!opened) { HashAsisAccessibilityService.clearJob() }
            return opened
        }

        @JavascriptInterface
        fun accessibilityEnabled(): Boolean {
            return try {
                val enabled = Settings.Secure.getString(
                    contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                ).orEmpty()
                val mine = "${packageName}/${HashAsisAccessibilityService::class.java.name}"
                enabled.contains(mine)
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun openAccessibility(): Boolean {
            return try {
                val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        /** Request a runtime permission by name. Returns true if already granted. */
        @JavascriptInterface
        fun requestPerm(name: String): Boolean {
            val perm = when (name) {
                "CALL_PHONE" -> Manifest.permission.CALL_PHONE
                "SEND_SMS" -> Manifest.permission.SEND_SMS
                "WRITE_CALENDAR" -> Manifest.permission.WRITE_CALENDAR
                "READ_CALENDAR" -> Manifest.permission.READ_CALENDAR
                "RECORD_AUDIO" -> Manifest.permission.RECORD_AUDIO
                "READ_CONTACTS" -> Manifest.permission.READ_CONTACTS
                else -> name
            }
            return if (checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED) {
                true
            } else {
                runOnUiThread { requestPermissions(arrayOf(perm), 9) }
                false
            }
        }


        /* ---------- 1.1.0 Agent bridge ---------- */

        @JavascriptInterface
        fun getInstalledApps(): String {
            val arr = JSONArray()
            for ((label, pkg) in launchableApps()) {
                val o = JSONObject()
                o.put("name", label)
                o.put("pkg", pkg)
                arr.put(o)
            }
            return arr.toString()
        }

        @JavascriptInterface
        fun openNamedApp(name: String): String {
            val q = name.trim().lowercase()
            if (q.isBlank()) return ""
            val apps = launchableApps()
            val match = apps.firstOrNull { it.first.lowercase() == q }
                ?: apps.firstOrNull { it.first.lowercase().startsWith(q) }
                ?: apps.firstOrNull { it.first.lowercase().contains(q) || it.second.lowercase().contains(q) }
                ?: return ""
            return try {
                val launch = packageManager.getLaunchIntentForPackage(match.second)
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    startActivity(launch)
                    match.first
                } else ""
            } catch (e: Exception) { "" }
        }

        @JavascriptInterface
        fun notifAccessEnabled(): Boolean {
            return try {
                val enabled = Settings.Secure.getString(
                    contentResolver, "enabled_notification_listeners"  // Settings.Secure hidden constant
                ).orEmpty()
                enabled.contains(packageName)
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun openNotificationAccess(): Boolean {
            return try {
                val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun getNotifications(pkg: String): String {
            return try {
                val prefs = getSharedPreferences("hashasis_notifs", MODE_PRIVATE)
                val want = pkg.trim()
                if (want.isNotBlank()) {
                    prefs.getString(want, "[]") ?: "[]"
                } else {
                    val all = mutableListOf<JSONObject>()
                    for ((_, v) in prefs.all) {
                        if (v !is String) continue
                        try {
                            val arr = JSONArray(v)
                            for (i in 0 until arr.length()) all.add(arr.optJSONObject(i) ?: continue)
                        } catch (e: Exception) {}
                    }
                    all.sortByDescending { it.optLong("at", 0) }
                    val out = JSONArray()
                    all.take(20).forEach { out.put(it) }
                    out.toString()
                }
            } catch (e: Exception) { "[]" }
        }

        @JavascriptInterface
        fun startAgentJob(type: String, payload: String): Boolean {
            HashAsisAccessibilityService.startJob(type ?: "", payload ?: "")
            return true
        }

        @JavascriptInterface
        fun jobResult(): String {
            return try {
                val prefs = getSharedPreferences("hashasis_agent", MODE_PRIVATE)
                prefs.getString("job_result", "{}") ?: "{}"
            } catch (e: Exception) { "{}" }
        }

        @JavascriptInterface
        fun waReadChat(contactName: String, phone: String): Boolean {
            val resolved = resolvePhoneOuter(phone.ifBlank { contactName })
            HashAsisAccessibilityService.startJob("wa_read", "")
            val url = if (resolved.isNotBlank()) "https://wa.me/$resolved" else "https://wa.me/"
            return startView(url)
        }

        @JavascriptInterface
        fun screenRead(): Boolean {
            HashAsisAccessibilityService.startJob("screen_read", "")
            return true
        }

        @JavascriptInterface
        fun tapText(text: String): Boolean {
            HashAsisAccessibilityService.startJob("tap_text", text ?: "")
            return true
        }

        @JavascriptInterface
        fun doScroll(): Boolean {
            HashAsisAccessibilityService.startJob("scroll", "")
            return true
        }

        @JavascriptInterface
        fun globalAction(action: String): Boolean {
            val svc = HashAsisAccessibilityService.instance ?: return false
            return try {
                when (action) {
                    "back" -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
                    "home" -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME)
                    "recents" -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS)
                    "notifications" -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS)
                    else -> false
                }
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun ytTask(action: String, query: String, text: String): Boolean {
            val type = when (action) {
                "like" -> "yt_like"
                "comments" -> "yt_comments"
                else -> "yt_comment"
            }
            HashAsisAccessibilityService.startJob(type, text ?: "")
            val url = "https://www.youtube.com/results?search_query=" +
                URLEncoder.encode(query.ifBlank { "trending" }, "UTF-8")
            return try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                intent.setPackage("com.google.android.youtube")
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try {
                    startActivity(intent)
                    true
                } catch (e: Exception) {
                    startView(url)
                }
            } catch (e: Exception) { startView(url) }
        }


        /* ---------- Built-in AI bridge (on-device model, no API) ---------- */

        @JavascriptInterface
        fun llmAvailable(): Boolean = llmReady && litertEngine != null

        @JavascriptInterface
        fun llmChatAsync(id: Int, prompt: String): Boolean {
            val engine = litertEngine ?: return false
            Thread {
                var ans = ""
                try {
                    val conversation = engine.createConversation(
                        ConversationConfig(
                            systemInstruction = Contents.of(
                                "You are HashAsis, a friendly Jarvis assistant on the user's phone. " +
                                    "Reply shortly and clearly. Use the user's language: English or Roman Urdu. No markdown."
                            ),
                            samplerConfig = SamplerConfig(topK = 40, topP = 0.95, temperature = 0.8)
                        )
                    )
                    var acc = ""
                    kotlinx.coroutines.runBlocking {
                        conversation.sendMessageStream(prompt ?: "").collect { partial ->
                            val t = extractMessageText(partial)
                            acc = if (t.startsWith(acc)) t else acc + t
                        }
                    }
                    ans = acc.trim()
                    try { conversation.close() } catch (e: Exception) {}
                } catch (e: Exception) {
                    ans = ""
                }
                val quoted = JSONObject.quote(ans)
                runOnUiThread {
                    try {
                        webView.evaluateJavascript(
                            "window.__hashasisLlmResult && window.__hashasisLlmResult($id, $quoted)", null
                        )
                    } catch (e: Exception) {}
                }
            }.start()
            return true
        }

        @JavascriptInterface
        fun battery(): Int {
            return try {
                val bm = getSystemService(BATTERY_SERVICE) as? BatteryManager
                bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
            } catch (e: Exception) { -1 }
        }
    }


    /* ---------------- Built-in on-device AI (no API) ---------------- */
    private fun initLlm() {
        Thread {
            try {
                val modelFile = java.io.File(cacheDir, "model.litertlm")
                if (!modelFile.exists()) {
                    assets.open("model.litertlm").use { input ->
                        modelFile.outputStream().use { out -> input.copyTo(out) }
                    }
                }
                if (modelFile.length() > 1024 * 1024) {
                    val engine = Engine(
                        EngineConfig(modelPath = modelFile.absolutePath, backend = Backend.CPU(), cacheDir = cacheDir.absolutePath)
                    )
                    engine.initialize()
                    litertEngine = engine
                    llmReady = true
                }
            } catch (e: Exception) {
                litertEngine = null
                llmReady = false
            }
        }.start()
    }

    /** Pull plain text out of a LiteRT-LM Message (current API + tolerant fallbacks). */
    private fun extractMessageText(msg: Any): String {
        try {
            val contents = msg.javaClass.getMethod("getContents").invoke(msg) ?: return msg.toString()
            val list = contents.javaClass.getMethod("getContents").invoke(contents) as? Iterable<*>
            if (list != null) {
                val sb = StringBuilder()
                for (item in list) {
                    if (item == null) continue
                    val t = try {
                        val cls = item.javaClass
                        val textVal = try {
                            val f = cls.getField("text")
                            f.get(item)?.toString()
                        } catch (e: Exception) {
                            try { cls.getMethod("getText").invoke(item)?.toString() } catch (e2: Exception) { null }
                        }
                        textVal ?: item.toString()
                    } catch (e: Exception) { item.toString() }
                    sb.append(t)
                }
                return sb.toString()
            }
            return contents.toString()
        } catch (e: Exception) {
            return msg.toString()
        }
    }

    @Suppress("DEPRECATION")
    private fun launchableApps(): List<Pair<String, String>> {
        return try {
            val pm = packageManager
            val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val infos = pm.queryIntentActivities(intent, 0)
            val map = LinkedHashMap<String, String>()
            for (r in infos) {
                val pkg = r.activityInfo.packageName
                if (pkg == packageName) continue
                if (!map.containsKey(pkg)) map[pkg] = r.loadLabel(pm).toString()
            }
            map.entries.map { it.value to it.key }.sortedBy { it.first.lowercase() }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun resolvePhoneOuter(nameOrPhone: String): String {
        val raw = nameOrPhone.trim()
        val digits = raw.replace(Regex("[^\\d+]"), "")
        if (digits.count { it.isDigit() } >= 7) {
            return if (digits.startsWith("+")) digits.substring(1) else digits
        }
        val fromContacts = lookupContactPhone(raw)
        return if (fromContacts.isNotEmpty()) {
            if (fromContacts.startsWith("+")) fromContacts.substring(1) else fromContacts
        } else digits
    }

    private fun startView(url: String, pkg: String? = null): Boolean {
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            if (!pkg.isNullOrBlank()) intent.setPackage(pkg)
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
            true
        } catch (e: Exception) {
            false
        }
    }

    /* ---------------- The JavaScript bridge ---------------- */
    inner class Bridge {

        @JavascriptInterface
        fun speak(text: String) {
            runOnUiThread {
                if (ttsReady) speakNow(text) else pendingSpeak = text
            }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            runOnUiThread { try { tts?.stop() } catch (e: Exception) {} }
        }

        @JavascriptInterface
        fun startListening() {
            runOnUiThread { startRecognitionInternal() }
        }

        @JavascriptInterface
        fun stopListening() {
            runOnUiThread {
                try { recognizer?.stopListening(); recognizer?.cancel() } catch (e: Exception) {}
                listening = false
            }
        }

        @JavascriptInterface
        fun setWakeLoop(on: Boolean) {
            runOnUiThread {
                wakeLoop = on
                if (on) startRecognitionInternal()
                else {
                    try { recognizer?.stopListening(); recognizer?.cancel() } catch (e: Exception) {}
                    listening = false
                }
            }
        }

        @JavascriptInterface
        fun whatsApp(contactName: String, phone: String, text: String): Boolean {
            val resolved = resolvePhone(phone.ifBlank { contactName })
            val encoded = URLEncoder.encode(text ?: "", "UTF-8").replace("+", "%20")
            val url = if (resolved.isNotBlank()) "https://wa.me/$resolved?text=$encoded"
                      else "https://wa.me/?text=$encoded"
            return startView(url)
        }

        @JavascriptInterface
        fun dial(dest: String): Boolean {
            val resolved = resolvePhone(dest)
            val target = resolved.ifBlank { dest.trim() }
            return try {
                val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$target"))
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun sms(dest: String, body: String): Boolean {
            val resolved = resolvePhone(dest)
            return try {
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$resolved"))
                intent.putExtra("sms_body", body ?: "")
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun gmail(to: String, subject: String, body: String): Boolean {
            val uri = Uri.Builder().scheme("mailto").path(to ?: "").build()
            val intent = Intent(Intent.ACTION_SENDTO, uri).apply {
                putExtra(Intent.EXTRA_SUBJECT, subject ?: "")
                putExtra(Intent.EXTRA_TEXT, body ?: "")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            return try {
                startActivity(intent)
                true
            } catch (e: Exception) {
                val fallback = Intent(Intent.ACTION_VIEW, Uri.parse("https://mail.google.com/mail/?view=cm&fs=1"))
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try { startActivity(fallback); true } catch (e2: Exception) { false }
            }
        }

        @JavascriptInterface
        fun openUrl(url: String): Boolean = startView(url)

        @JavascriptInterface
        fun openApp(pkg: String, appName: String): Boolean {
            if (!pkg.isNullOrBlank()) {
                try {
                    val launch = packageManager.getLaunchIntentForPackage(pkg)
                    if (launch != null) {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(launch)
                        return true
                    }
                } catch (e: Exception) { /* fall through */ }
            }
            return false
        }

        @JavascriptInterface
        fun addCalendar(
            title: String, beginMillis: Long, endMillis: Long,
            description: String, location: String
        ): Boolean {
            return try {
                val intent = Intent(Intent.ACTION_INSERT)
                    .setData(CalendarContract.Events.CONTENT_URI)
                    .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, beginMillis)
                    .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, endMillis)
                    .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, false)
                    .putExtra(CalendarContract.Events.TITLE, title ?: "Appointment")
                    .putExtra(CalendarContract.Events.DESCRIPTION, description ?: "")
                    .putExtra(CalendarContract.Events.EVENT_LOCATION, location ?: "")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun setTimer(seconds: Int, label: String): Boolean {
            return try {
                val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                    putExtra(AlarmClock.EXTRA_LENGTH, seconds)
                    putExtra(AlarmClock.EXTRA_MESSAGE, label ?: "Timer")
                    putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun setAlarm(hour: Int, minute: Int, label: String): Boolean {
            return try {
                val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                    putExtra(AlarmClock.EXTRA_HOUR, hour)
                    putExtra(AlarmClock.EXTRA_MINUTES, minute)
                    putExtra(AlarmClock.EXTRA_MESSAGE, label ?: "Wake up")
                    putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }


        /** Resolve a contact name (or raw number) to international digits. */
        @JavascriptInterface
        fun resolvePhone(nameOrPhone: String): String {
            return resolvePhoneOuter(nameOrPhone)
        }

        /** Real in-app YouTube playback: search (no key, feeds endpoint) -> PlayerActivity. */
        @JavascriptInterface
        fun youtubePlay(query: String): Boolean {
            val q = query.trim()
            Thread {
                var videoId = ""
                var title = q
                try {
                    val url = URL(
                        "https://www.youtube.com/feeds/videos.xml?search_query=" +
                            URLEncoder.encode(q, "UTF-8")
                    )
                    val conn = (url.openConnection() as HttpURLConnection).apply {
                        connectTimeout = 12000
                        readTimeout = 12000
                        setRequestProperty("User-Agent", "HashAsis/1.0.2 Android")
                    }
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    videoId = Regex("<yt:videoId>([^<]+)</yt:videoId>").find(body)?.groupValues?.get(1).orEmpty()
                    val titles = Regex("<title>([^<]+)</title>").findAll(body).map { it.groupValues[1] }.toList()
                    if (titles.size > 1) title = titles[1]
                } catch (e: Exception) {
                    // fall through to results page
                }
                runOnUiThread {
                    try {
                        val intent = Intent(this@MainActivity, PlayerActivity::class.java).apply {
                            putExtra(PlayerActivity.EXTRA_VIDEO_ID, videoId)
                            putExtra(PlayerActivity.EXTRA_QUERY, q)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                    } catch (e: Exception) {
                        startView("https://www.youtube.com/results?search_query=" + URLEncoder.encode(q, "UTF-8"))
                    }
                }
            }.start()
            return q.isNotBlank()
        }

        /** Upcoming device calendar events as JSON [{title,begin,location}]. */
        @JavascriptInterface
        fun listCalendar(): String {
            val out = JSONArray()
            if (checkSelfPermission(Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED) {
                // Fall back to querying anyway for the intent-insert path; returns empty if denied.
            }
            try {
                val now = System.currentTimeMillis()
                val projection = arrayOf(
                    CalendarContract.Events.TITLE,
                    CalendarContract.Events.DTSTART,
                    CalendarContract.Events.EVENT_LOCATION
                )
                contentResolver.query(
                    CalendarContract.Events.CONTENT_URI, projection,
                    "${CalendarContract.Events.DTSTART} >= ?",
                    arrayOf(now.toString()),
                    "${CalendarContract.Events.DTSTART} ASC"
                )?.use { cursor ->
                    var count = 0
                    while (cursor.moveToNext() && count < 20) {
                        val o = JSONObject()
                        o.put("title", cursor.getString(0) ?: "Event")
                        o.put("begin", cursor.getLong(1))
                        o.put("location", cursor.getString(2) ?: "")
                        out.put(o); count++
                    }
                }
            } catch (e: Exception) {
                // permission denied etc. -> empty list, JS keeps local calendar
            }
            return out.toString()
        }

        /** Insert directly into device calendar (needs WRITE_CALENDAR). */
        @JavascriptInterface
        fun insertCalendarDirect(
            title: String, beginMillis: Long, endMillis: Long,
            description: String, location: String
        ): Boolean {
            if (checkSelfPermission(Manifest.permission.WRITE_CALENDAR) != PackageManager.PERMISSION_GRANTED) return false
            return try {
                var calId = -1L
                contentResolver.query(
                    CalendarContract.Calendars.CONTENT_URI,
                    arrayOf(CalendarContract.Calendars._ID), null, null, null
                )?.use { c -> if (c.moveToFirst()) calId = c.getLong(0) }
                if (calId < 0) return false
                val values = ContentValues().apply {
                    put(CalendarContract.Events.CALENDAR_ID, calId)
                    put(CalendarContract.Events.TITLE, title ?: "Appointment")
                    put(CalendarContract.Events.DESCRIPTION, description ?: "")
                    put(CalendarContract.Events.EVENT_LOCATION, location ?: "")
                    put(CalendarContract.Events.DTSTART, beginMillis)
                    put(CalendarContract.Events.DTEND, endMillis)
                    put(CalendarContract.Events.EVENT_TIMEZONE, java.util.TimeZone.getDefault().id)
                    put(CalendarContract.Events.ALL_DAY, 0)
                }
                val uri = contentResolver.insert(CalendarContract.Events.CONTENT_URI, values)
                uri != null
            } catch (e: Exception) { false }
        }

        /** Real torch toggle via CameraManager (no camera permission needed). */
        @JavascriptInterface
        fun setTorch(on: Boolean): Boolean {
            return try {
                val cm = getSystemService(CAMERA_SERVICE) as? CameraManager ?: return false
                var done = false
                for (id in cm.cameraIdList) {
                    val hasFlash = try {
                        cm.getCameraCharacteristics(id).get(
                            android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE
                        ) == true
                    } catch (e: Exception) { false }
                    if (hasFlash) { cm.setTorchMode(id, on); done = true; break }
                }
                done
            } catch (e: Exception) { false }
        }

        /** Real call (needs CALL_PHONE) else dialer UI. */
        @JavascriptInterface
        fun callDirect(dest: String): Boolean {
            val resolved = resolvePhoneOuter(dest)
            val target = resolved.ifBlank { dest.trim() }
            if (target.isBlank()) return false
            return try {
                val intent = if (checkSelfPermission(Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED) {
                    Intent(Intent.ACTION_CALL, Uri.parse("tel:$target"))
                } else {
                    Intent(Intent.ACTION_DIAL, Uri.parse("tel:$target"))
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        /** Real SMS via SmsManager (needs SEND_SMS) else composer UI. */
        @JavascriptInterface
        fun smsDirect(dest: String, body: String): Boolean {
            val resolved = resolvePhoneOuter(dest)
            if (resolved.isBlank()) return false
            if (checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED) {
                return try {
                    val sm: SmsManager = if (Build.VERSION.SDK_INT >= 31) {
                        getSystemService(SmsManager::class.java)
                    } else {
                        @Suppress("DEPRECATION")
                        SmsManager.getDefault()
                    }
                    val parts = sm.divideMessage(body ?: "")
                    if (parts.size > 1) sm.sendMultipartTextMessage(resolved, null, parts, null, null)
                    else sm.sendTextMessage(resolved, null, body ?: "", null, null)
                    true
                } catch (e: Exception) { false }
            }
            return try {
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$resolved"))
                intent.putExtra("sms_body", body ?: "")
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        /** WhatsApp auto-send: arm accessibility service, open chat (text prefilled). */
        @JavascriptInterface
        fun whatsappAutoSend(contactName: String, phone: String, text: String): Boolean {
            val resolved = resolvePhoneOuter(phone.ifBlank { contactName })
            val msg = text ?: ""
            HashAsisAccessibilityService.startJob("wa_send", msg)
            val encoded = URLEncoder.encode(msg, "UTF-8").replace("+", "%20")
            val url = if (resolved.isNotBlank()) "https://wa.me/$resolved?text=$encoded"
                      else "https://wa.me/?text=$encoded"
            val opened = startView(url)
            if (!opened) { HashAsisAccessibilityService.clearJob() }
            return opened
        }

        @JavascriptInterface
        fun accessibilityEnabled(): Boolean {
            return try {
                val enabled = Settings.Secure.getString(
                    contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                ).orEmpty()
                val mine = "${packageName}/${HashAsisAccessibilityService::class.java.name}"
                enabled.contains(mine)
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun openAccessibility(): Boolean {
            return try {
                val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        /** Request a runtime permission by name. Returns true if already granted. */
        @JavascriptInterface
        fun requestPerm(name: String): Boolean {
            val perm = when (name) {
                "CALL_PHONE" -> Manifest.permission.CALL_PHONE
                "SEND_SMS" -> Manifest.permission.SEND_SMS
                "WRITE_CALENDAR" -> Manifest.permission.WRITE_CALENDAR
                "READ_CALENDAR" -> Manifest.permission.READ_CALENDAR
                "RECORD_AUDIO" -> Manifest.permission.RECORD_AUDIO
                "READ_CONTACTS" -> Manifest.permission.READ_CONTACTS
                else -> name
            }
            return if (checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED) {
                true
            } else {
                runOnUiThread { requestPermissions(arrayOf(perm), 9) }
                false
            }
        }


        /* ---------- 1.1.0 Agent bridge ---------- */

        @JavascriptInterface
        fun getInstalledApps(): String {
            val arr = JSONArray()
            for ((label, pkg) in launchableApps()) {
                val o = JSONObject()
                o.put("name", label)
                o.put("pkg", pkg)
                arr.put(o)
            }
            return arr.toString()
        }

        @JavascriptInterface
        fun openNamedApp(name: String): String {
            val q = name.trim().lowercase()
            if (q.isBlank()) return ""
            val apps = launchableApps()
            val match = apps.firstOrNull { it.first.lowercase() == q }
                ?: apps.firstOrNull { it.first.lowercase().startsWith(q) }
                ?: apps.firstOrNull { it.first.lowercase().contains(q) || it.second.lowercase().contains(q) }
                ?: return ""
            return try {
                val launch = packageManager.getLaunchIntentForPackage(match.second)
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    startActivity(launch)
                    match.first
                } else ""
            } catch (e: Exception) { "" }
        }

        @JavascriptInterface
        fun notifAccessEnabled(): Boolean {
            return try {
                val enabled = Settings.Secure.getString(
                    contentResolver, "enabled_notification_listeners"  // Settings.Secure hidden constant
                ).orEmpty()
                enabled.contains(packageName)
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun openNotificationAccess(): Boolean {
            return try {
                val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                true
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun getNotifications(pkg: String): String {
            return try {
                val prefs = getSharedPreferences("hashasis_notifs", MODE_PRIVATE)
                val want = pkg.trim()
                if (want.isNotBlank()) {
                    prefs.getString(want, "[]") ?: "[]"
                } else {
                    val all = mutableListOf<JSONObject>()
                    for ((_, v) in prefs.all) {
                        if (v !is String) continue
                        try {
                            val arr = JSONArray(v)
                            for (i in 0 until arr.length()) all.add(arr.optJSONObject(i) ?: continue)
                        } catch (e: Exception) {}
                    }
                    all.sortByDescending { it.optLong("at", 0) }
                    val out = JSONArray()
                    all.take(20).forEach { out.put(it) }
                    out.toString()
                }
            } catch (e: Exception) { "[]" }
        }

        @JavascriptInterface
        fun startAgentJob(type: String, payload: String): Boolean {
            HashAsisAccessibilityService.startJob(type ?: "", payload ?: "")
            return true
        }

        @JavascriptInterface
        fun jobResult(): String {
            return try {
                val prefs = getSharedPreferences("hashasis_agent", MODE_PRIVATE)
                prefs.getString("job_result", "{}") ?: "{}"
            } catch (e: Exception) { "{}" }
        }

        @JavascriptInterface
        fun waReadChat(contactName: String, phone: String): Boolean {
            val resolved = resolvePhoneOuter(phone.ifBlank { contactName })
            HashAsisAccessibilityService.startJob("wa_read", "")
            val url = if (resolved.isNotBlank()) "https://wa.me/$resolved" else "https://wa.me/"
            return startView(url)
        }

        @JavascriptInterface
        fun screenRead(): Boolean {
            HashAsisAccessibilityService.startJob("screen_read", "")
            return true
        }

        @JavascriptInterface
        fun tapText(text: String): Boolean {
            HashAsisAccessibilityService.startJob("tap_text", text ?: "")
            return true
        }

        @JavascriptInterface
        fun doScroll(): Boolean {
            HashAsisAccessibilityService.startJob("scroll", "")
            return true
        }

        @JavascriptInterface
        fun globalAction(action: String): Boolean {
            val svc = HashAsisAccessibilityService.instance ?: return false
            return try {
                when (action) {
                    "back" -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
                    "home" -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME)
                    "recents" -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS)
                    "notifications" -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS)
                    else -> false
                }
            } catch (e: Exception) { false }
        }

        @JavascriptInterface
        fun ytTask(action: String, query: String, text: String): Boolean {
            val type = when (action) {
                "like" -> "yt_like"
                "comments" -> "yt_comments"
                else -> "yt_comment"
            }
            HashAsisAccessibilityService.startJob(type, text ?: "")
            val url = "https://www.youtube.com/results?search_query=" +
                URLEncoder.encode(query.ifBlank { "trending" }, "UTF-8")
            return try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                intent.setPackage("com.google.android.youtube")
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try {
                    startActivity(intent)
                    true
                } catch (e: Exception) {
                    startView(url)
                }
            } catch (e: Exception) { startView(url) }
        }


        /* ---------- Built-in AI bridge (on-device model, no API) ---------- */

        @JavascriptInterface
        fun llmAvailable(): Boolean = llmReady && litertEngine != null

        @JavascriptInterface
        fun llmChatAsync(id: Int, prompt: String): Boolean {
            val engine = litertEngine ?: return false
            Thread {
                var ans = ""
                try {
                    val conversation = engine.createConversation(
                        ConversationConfig(
                            systemInstruction = Contents.of(
                                "You are HashAsis, a friendly Jarvis assistant on the user's phone. " +
                                    "Reply shortly and clearly. Use the user's language: English or Roman Urdu. No markdown."
                            ),
                            samplerConfig = SamplerConfig(topK = 40, topP = 0.95, temperature = 0.8)
                        )
                    )
                    var acc = ""
                    kotlinx.coroutines.runBlocking {
                        conversation.sendMessageStream(prompt ?: "").collect { partial ->
                            val t = extractMessageText(partial)
                            acc = if (t.startsWith(acc)) t else acc + t
                        }
                    }
                    ans = acc.trim()
                    try { conversation.close() } catch (e: Exception) {}
                } catch (e: Exception) {
                    ans = ""
                }
                val quoted = JSONObject.quote(ans)
                runOnUiThread {
                    try {
                        webView.evaluateJavascript(
                            "window.__hashasisLlmResult && window.__hashasisLlmResult($id, $quoted)", null
                        )
                    } catch (e: Exception) {}
                }
            }.start()
            return true
        }

        @JavascriptInterface
        fun battery(): Int {
            return try {
                val bm = getSystemService(BATTERY_SERVICE) as? BatteryManager
                bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
            } catch (e: Exception) { -1 }
        }
    }


    /* ---------------- Built-in on-device AI (no API) ---------------- */
    private fun initLlm() {
        Thread {
            try {
                val modelFile = java.io.File(cacheDir, "model.litertlm")
                if (!modelFile.exists()) {
                    assets.open("model.litertlm").use { input ->
                        modelFile.outputStream().use { out -> input.copyTo(out) }
                    }
                }
                if (modelFile.length() > 1024 * 1024) {
                    val engine = Engine(
                        EngineConfig(modelPath = modelFile.absolutePath, backend = Backend.CPU(), cacheDir = cacheDir.absolutePath)
                    )
                    engine.initialize()
                    litertEngine = engine
                    llmReady = true
                }
            } catch (e: Exception) {
                litertEngine = null
                llmReady = false
            }
        }.start()
    }

    /** Reflectively pull plain text out of a LiteRT-LM Message (shape-tolerant). */
    private fun extractMessageText(msg: Any): String {
        try {
            val content = msg.javaClass.getMethod("getContent").invoke(msg)
            if (content is String) return content
            if (content is Iterable<*>) {
                val sb = StringBuilder()
                for (item in content) {
                    if (item == null) continue
                    val t = try {
                        item.javaClass.getMethod("getText").invoke(item)?.toString()
                    } catch (e: Exception) { null }
                    sb.append(t ?: item.toString())
                }
                return sb.toString()
            }
            if (content != null) {
                val t = try {
                    content.javaClass.getMethod("getText").invoke(content)?.toString()
                } catch (e: Exception) { null }
                if (!t.isNullOrBlank()) return t
                return content.toString()
            }
        } catch (e: Exception) {}
        return msg.toString()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack()
        else super.onBackPressed()
    }

    override fun onDestroy() {
        wakeLoop = false
        try { recognizer?.destroy() } catch (e: Exception) {}
        recognizer = null
        try { tts?.stop(); tts?.shutdown() } catch (e: Exception) {}
        llm = null; llmReady = false
        tts = null
        try {
            webView.removeJavascriptInterface("AndroidBridge")
            webView.destroy()
        } catch (e: Exception) {}
        super.onDestroy()
    }
}
