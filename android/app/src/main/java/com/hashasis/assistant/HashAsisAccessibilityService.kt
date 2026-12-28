package com.hashasis.assistant

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Toast
import org.json.JSONObject

/**
 * HashAsis Agent (user-consented Accessibility automation).
 *
 * Jobs: wa_send, wa_read, screen_read, tap_text, scroll,
 *       yt_like, yt_comments, yt_comment.
 * The JS brain starts a job via the bridge; this service works on the
 * foreground app's view tree and writes the result to SharedPreferences
 * ("hashasis_agent" / "job_result") which the bridge polls back to JS.
 * Only ever active after the user enables HashAsis in
 * Settings -> Accessibility and confirms an action in the app.
 */
class HashAsisAccessibilityService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    private var lastTryAt = 0L

    private val ticker = object : Runnable {
        override fun run() {
            if (job != null) {
                tryStep()
                handler.postDelayed(this, 700)
            }
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        handler.removeCallbacks(ticker)
        handler.postDelayed(ticker, 600)
    }

    override fun onUnbind(intent: Intent?): Boolean {
        if (instance === this) instance = null
        handler.removeCallbacks(ticker)
        return super.onUnbind(intent)
    }

    override fun onInterrupt() {}

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val now = System.currentTimeMillis()
        if (now - lastTryAt < 300) return
        lastTryAt = now
        tryStep()
    }

    private fun tryStep() {
        val j = job ?: return
        j.tries++
        if (System.currentTimeMillis() > j.deadline) {
            finish("failed", "Timeout — screen par wo option nahi mila. App ka design badla ho sakta hai, ya Accessibility ON nahi hai.")
            return
        }
        val root = try { rootInActiveWindow } catch (e: Exception) { null } ?: return
        val pkg = root.packageName?.toString().orEmpty()
        try {
            when (j.type) {
                "wa_send" -> stepWaSend(j, root, pkg)
                "wa_read", "screen_read" -> stepRead(root)
                "tap_text" -> {
                    val node = findByText(root, j.payload.lowercase())
                    if (node != null && clickNode(node)) finish("ok", "Tap kar diya: " + j.payload)
                }
                "scroll" -> {
                    if (scrollForward(root)) finish("ok", "Scroll kar diya.")
                    else if (j.tries > 6) finish("failed", "Scroll karne wali jagah nahi mili.")
                }
                "yt_like" -> stepYtLike(j, root, pkg)
                "yt_comments" -> stepYtComments(j, root, pkg)
                "yt_comment" -> stepYtComment(j, root, pkg)
            }
        } catch (e: Exception) {
            // never crash the service
        }
    }

    private fun stepWaSend(j: Job, root: AccessibilityNodeInfo, pkg: String) {
        if (pkg != WHATSAPP_PKG && pkg != WHATSAPP_PKG_BIZ) return
        val edit = findEditable(root) ?: return
        val current = edit.text?.toString().orEmpty()
        val want = j.payload
        if (current.isBlank() || !current.contains(want.take(12))) {
            val args = Bundle()
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, want)
            if (!edit.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return
        }
        val send = findSendButton(root) ?: return
        if (clickNode(send)) finish("ok", "Message bhej diya gaya.")
    }

    private fun stepRead(root: AccessibilityNodeInfo) {
        val texts = collectTexts(root)
        if (texts.size >= 2) finish("ok", texts.joinToString("||").take(1800))
    }

    private fun stepYtLike(j: Job, root: AccessibilityNodeInfo, pkg: String) {
        if (pkg != YOUTUBE_PKG) return
        val like = findLike(root)
        if (like != null) {
            if (clickNode(like)) finish("ok", "Video like kar diya gaya.")
            return
        }
        if (j.step == 0 && j.tries > 3) {
            if (clickFirstVideo(root)) j.step = 1
        }
    }

    private fun stepYtComments(j: Job, root: AccessibilityNodeInfo, pkg: String) {
        if (pkg != YOUTUBE_PKG) return
        when (j.step) {
            0 -> {
                if (findLike(root) != null) { j.step = 1; j.tries = 0 }
                else if (j.tries > 3 && clickFirstVideo(root)) { j.step = 1; j.tries = 0 }
            }
            1 -> { if (scrollForward(root)) { j.step = 2; j.tries = 0 } }
            else -> {
                if (j.tries == 2) scrollForward(root)
                if (j.tries >= 4) {
                    val texts = collectTexts(root).filter { it.length > 3 }
                    if (texts.size >= 3) finish("ok", texts.take(25).joinToString("||").take(1800))
                    else finish("failed", "Comments screen par nahi mile. Video khuli hui ho to dobara try karo.")
                }
            }
        }
    }

    private fun stepYtComment(j: Job, root: AccessibilityNodeInfo, pkg: String) {
        if (pkg != YOUTUBE_PKG) return
        when (j.step) {
            0 -> {
                if (findLike(root) != null) { j.step = 1; j.tries = 0 }
                else if (j.tries > 3 && clickFirstVideo(root)) { j.step = 1; j.tries = 0 }
            }
            1 -> {
                val entry = findByText(root, "add a comment")
                if (entry != null && clickNode(entry)) { j.step = 2; j.tries = 0 }
                else if (j.tries > 8) finish("failed", "Comment box nahi mila.")
            }
            2 -> {
                val edit = findEditable(root)
                if (edit != null) {
                    val args = Bundle()
                    args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, j.payload)
                    if (edit.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) { j.step = 3; j.tries = 0 }
                } else if (j.tries > 8) finish("failed", "Comment likhne ki jagah nahi mili.")
            }
            else -> {
                val btn = findCommentPost(root)
                if (btn != null && clickNode(btn)) finish("ok", "Comment post kar diya gaya.")
                else if (j.tries > 8) finish("failed", "Comment wala button nahi mila.")
            }
        }
    }

    private fun finish(status: String, detail: String) {
        try {
            val prefs = applicationContext.getSharedPreferences("hashasis_agent", Context.MODE_PRIVATE)
            val o = JSONObject()
            o.put("status", status)
            o.put("detail", detail)
            o.put("at", System.currentTimeMillis())
            prefs.edit().putString("job_result", o.toString()).apply()
        } catch (e: Exception) {}
        job = null
        handler.post {
            try {
                val msg = if (detail.length < 80) "HashAsis Agent: $detail" else "HashAsis Agent: kaam mukammal ✅"
                Toast.makeText(applicationContext, msg, Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {}
        }
    }

    /* ---------- view-tree helpers ---------- */

    private fun collectTexts(root: AccessibilityNodeInfo): List<String> {
        val out = LinkedHashSet<String>()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty() && out.size < 60) {
            val node = queue.removeFirst()
            val t = node.text?.toString()?.trim().orEmpty()
            if (t.length in 2..180) out.add(t)
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return out.toList()
    }

    private fun findEditable(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isEditable || node.className?.contains("EditText") == true) return node
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return null
    }

    private fun findSendButton(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            val desc = node.contentDescription?.toString()?.lowercase().orEmpty()
            val txt = node.text?.toString()?.lowercase().orEmpty()
            val vid = node.viewIdResourceName?.lowercase().orEmpty()
            if (desc.contains("send") || txt == "send" || vid.contains("send")) return node
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return null
    }

    private fun findLike(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            val desc = node.contentDescription?.toString()?.lowercase().orEmpty()
            if (desc.startsWith("dislike") || desc.contains("dislike")) {
                // skip dislike buttons entirely
            } else if (desc.contains("like this video") || desc == "like" || desc.startsWith("like ")) {
                return node
            }
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return null
    }

    private fun findCommentPost(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            val desc = node.contentDescription?.toString()?.lowercase().orEmpty()
            val txt = node.text?.toString()?.lowercase().orEmpty()
            if (desc == "comment" || txt == "comment") return node
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return null
    }

    private fun findByText(root: AccessibilityNodeInfo, needle: String): AccessibilityNodeInfo? {
        if (needle.isBlank()) return null
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            val txt = node.text?.toString()?.lowercase().orEmpty()
            val desc = node.contentDescription?.toString()?.lowercase().orEmpty()
            if (txt.contains(needle) || desc.contains(needle)) return node
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return null
    }

    private fun clickNode(node: AccessibilityNodeInfo): Boolean {
        var cur: AccessibilityNodeInfo? = node
        var guard = 0
        while (cur != null && guard < 8) {
            if (cur.isClickable && cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
            cur = cur.parent
            guard++
        }
        return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    private fun scrollForward(root: AccessibilityNodeInfo): Boolean {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isScrollable && node.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) return true
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return false
    }

    private fun clickFirstVideo(root: AccessibilityNodeInfo): Boolean {
        val screen = android.graphics.Rect()
        root.getBoundsInScreen(screen)
        val minW = (screen.width() * 0.55).toInt()
        val minH = (screen.height() * 0.07).toInt()
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isClickable) {
                val b = android.graphics.Rect()
                node.getBoundsInScreen(b)
                if (b.width() >= minW && b.height() >= minH) return clickNode(node)
            }
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return false
    }

    data class Job(
        val type: String,
        val payload: String = "",
        var step: Int = 0,
        var tries: Int = 0,
        val deadline: Long = System.currentTimeMillis() + 28000
    )

    companion object {
        const val WHATSAPP_PKG = "com.whatsapp"
        const val WHATSAPP_PKG_BIZ = "com.whatsapp.w4b"
        const val YOUTUBE_PKG = "com.google.android.youtube"

        @Volatile var instance: HashAsisAccessibilityService? = null
        @Volatile var job: Job? = null

        fun startJob(type: String, payload: String = "") {
            job = Job(type, payload)
        }

        /** Back-compat with the old WhatsApp auto-send entry point. */
        fun arm(text: String) {
            startJob("wa_send", text)
        }

        fun clearJob() {
            job = null
        }
    }
}
