package com.movelpro.sstdatastock

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private val allowedHost = "sst-datastock.local" // Reemplazar con el dominio HTTPS oficial en producción

    private val voiceCommandReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val command = intent?.getStringExtra(SstVoiceForegroundService.EXTRA_COMMAND_TEXT) ?: return
            val safeLiteral = JSONObject.quote(command)
            webView.post {
                webView.evaluateJavascript(
                    "window.onSstAndroidVoiceCommand && window.onSstAndroidVoiceCommand($safeLiteral);",
                    null
                )
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SstNotificationHelper.ensureChannels(this)

        webView = WebView(this)
        setContentView(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
        }

        webView.addJavascriptInterface(SstAndroidBridge(), "SstAndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return true
                return uri.scheme != "https" || uri.host != allowedHost
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                val req = request ?: return
                if (req.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) &&
                    SstPermissionsManager.hasAudioPermission(this@MainActivity)
                ) {
                    req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    req.deny()
                }
            }
        }

        val targetUrl = BuildConfig.APP_WEB_URL
        if (targetUrl.startsWith("https://")) {
            webView.loadUrl(targetUrl)
        }
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter(SstVoiceForegroundService.BROADCAST_VOICE_COMMAND)
        ContextCompat.registerReceiver(
            this,
            voiceCommandReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun onStop() {
        unregisterReceiver(voiceCommandReceiver)
        super.onStop()
    }

    inner class SstAndroidBridge {
        @JavascriptInterface
        fun isAndroidApp(): Boolean = true

        @JavascriptInterface
        fun requestVoiceAndNotificationPermissions() {
            runOnUiThread {
                SstPermissionsManager.requestMissingPermissions(this@MainActivity)
            }
        }

        @JavascriptInterface
        fun startWakeWordService() {
            runOnUiThread {
                if (!SstPermissionsManager.hasAudioPermission(this@MainActivity)) {
                    SstPermissionsManager.requestMissingPermissions(this@MainActivity)
                    return@runOnUiThread
                }
                val svcIntent = Intent(this@MainActivity, SstVoiceForegroundService::class.java).apply {
                    action = SstVoiceForegroundService.ACTION_START_SERVICE
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(svcIntent)
                } else {
                    startService(svcIntent)
                }
            }
        }

        @JavascriptInterface
        fun stopWakeWordService() {
            runOnUiThread {
                val svcIntent = Intent(this@MainActivity, SstVoiceForegroundService::class.java).apply {
                    action = SstVoiceForegroundService.ACTION_STOP_SERVICE
                }
                startService(svcIntent)
            }
        }
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
