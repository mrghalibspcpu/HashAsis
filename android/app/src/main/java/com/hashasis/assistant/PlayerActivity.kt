package com.hashasis.assistant

import android.app.Activity
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

/** Full-screen YouTube player inside HashAsis. Plays the actual video by ID. */
class PlayerActivity : Activity() {

    private lateinit var player: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(R.layout.activity_player)
        player = findViewById(R.id.playerWebView)

        player.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            builtInZoomControls = false
            displayZoomControls = false
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        player.webChromeClient = WebChromeClient()
        player.webViewClient = WebViewClient()
        player.setBackgroundColor(android.graphics.Color.BLACK)

        val videoId = intent.getStringExtra(EXTRA_VIDEO_ID).orEmpty()
        val query = intent.getStringExtra(EXTRA_QUERY).orEmpty()
        if (videoId.isNotBlank()) {
            player.loadUrl("https://www.youtube.com/embed/$videoId?autoplay=1&playsinline=1&rel=0&modestbranding=1")
        } else if (query.isNotBlank()) {
            player.loadUrl(
                "https://www.youtube.com/results?search_query=" +
                    java.net.URLEncoder.encode(query, "UTF-8")
            )
        }
    }

    override fun onResume() {
        super.onResume()
        try { player.onResume() } catch (e: Exception) {}
    }

    override fun onPause() {
        try { player.onPause() } catch (e: Exception) {}
        super.onPause()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::player.isInitialized && player.canGoBack()) player.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        try {
            player.loadUrl("about:blank")
            player.stopLoading()
            player.destroy()
        } catch (e: Exception) {}
        super.onDestroy()
    }

    companion object {
        const val EXTRA_VIDEO_ID = "video_id"
        const val EXTRA_QUERY = "query"
    }
}
