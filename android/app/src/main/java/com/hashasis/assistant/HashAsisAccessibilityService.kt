package com.hashasis.assistant

import android.accessibilityservice.AccessibilityService
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Toast

/**
 * WhatsApp auto-send helper (user-consented).
 *
 * Flow: JS bridge sets [pendingText] and opens the WhatsApp chat via the
 * wa.me deep link (message prefilled). When WhatsApp is in the foreground,
 * this service makes sure the text box contains the message and then taps
 * the Send button — so the user does not have to do it manually.
 *
 * This only ever runs after the user explicitly enables HashAsis in
 * Settings → Accessibility and confirms a send in the app.
 */
class HashAsisAccessibilityService : AccessibilityService() {

    override fun onInterrupt() {}

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg != WHATSAPP_PKG && pkg != WHATSAPP_PKG_BIZ) return
        val text = pendingText ?: return
        if (!armed) return
        try {
            val root = rootInActiveWindow ?: return
            val edit = findEditable(root) ?: return
            val current = edit.text?.toString().orEmpty()
            if (current.isBlank()) {
                val args = Bundle()
                args.putCharSequence(
                    AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text
                )
                val done = edit.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                if (!done) return // try again on next event
            }
            // Give WhatsApp a tick to enable the Send button, then tap it.
            val send = findSendButton(root)
            if (send != null) {
                val clicked = send.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                if (clicked) {
                    armed = false
                    pendingText = null
                    attempts = 0
                    mainHandler.post {
                        Toast.makeText(
                            applicationContext,
                            "✅ HashAsis ne WhatsApp message bhej diya",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                    return
                }
            }
            attempts++
            if (attempts > 40) { // give up gracefully; prefilled text remains for manual send
                armed = false
                pendingText = null
                attempts = 0
            }
        } catch (e: Exception) {
            // Never crash the service; user can still send manually.
        }
    }

    private fun findEditable(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            if (node.isEditable || node.className?.contains("EditText") == true) return node
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return null
    }

    private fun findSendButton(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var best: AccessibilityNodeInfo? = null
        while (queue.isNotEmpty()) {
            val node = queue.removeFirst()
            val desc = node.contentDescription?.toString()?.lowercase().orEmpty()
            val txt = node.text?.toString()?.lowercase().orEmpty()
            val vid = node.viewIdResourceName?.lowercase().orEmpty()
            if (node.isClickable && (desc.contains("send") || txt == "send" || vid.contains("send"))) {
                best = node
                break
            }
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { queue.add(it) }
            }
        }
        return best
    }

    companion object {
        const val WHATSAPP_PKG = "com.whatsapp"
        const val WHATSAPP_PKG_BIZ = "com.whatsapp.w4b"
        @Volatile var pendingText: String? = null
        @Volatile var armed: Boolean = false
        @Volatile private var attempts: Int = 0
        private val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())

        fun arm(text: String) {
            pendingText = text
            armed = true
            attempts = 0
        }
    }
}
