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
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONObject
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

    private fun resolvePhone(nameOrPhone: String): String {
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

        @JavascriptInterface
        fun battery(): Int {
            return try {
                val bm = getSystemService(BATTERY_SERVICE) as? BatteryManager
                bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
            } catch (e: Exception) { -1 }
        }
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
        tts = null
        try {
            webView.removeJavascriptInterface("AndroidBridge")
            webView.destroy()
        } catch (e: Exception) {}
        super.onDestroy()
    }
}
