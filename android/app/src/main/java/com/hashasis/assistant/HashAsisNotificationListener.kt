package com.hashasis.assistant

import android.app.Notification
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

/**
 * Saves incoming notification texts per app (e.g. WhatsApp sender + message)
 * so HashAsis can read them back on command: "mere WhatsApp messages parho".
 * Only runs after the user grants Notification Access in system settings.
 * Stored locally in the app's private prefs; never leaves the phone.
 */
class HashAsisNotificationListener : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        try {
            val notification = sbn?.notification ?: return
            val pkg = sbn.packageName ?: return
            if (pkg == packageName) return
            val extras = notification.extras
            val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
            var text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString().orEmpty()
            if (text.isBlank()) text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
            if (title.isBlank() && text.isBlank()) return

            val prefs = getSharedPreferences("hashasis_notifs", Context.MODE_PRIVATE)
            val arr = try {
                JSONArray(prefs.getString(pkg, "[]") ?: "[]")
            } catch (e: Exception) {
                JSONArray()
            }
            val o = JSONObject()
            o.put("title", title)
            o.put("text", text.take(600))
            o.put("at", sbn.postTime)
            o.put("pkg", pkg)
            arr.put(o)
            while (arr.length() > 25) arr.remove(0)
            prefs.edit().putString(pkg, arr.toString()).apply()
        } catch (e: Exception) {
            // never crash the listener
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {}
}
