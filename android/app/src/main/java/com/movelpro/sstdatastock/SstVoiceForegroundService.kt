package com.movelpro.sstdatastock

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import androidx.core.app.ServiceCompat
import java.text.Normalizer
import java.util.Locale

class SstVoiceForegroundService : Service(), TextToSpeech.OnInitListener {

    companion object {
        const val ACTION_START_SERVICE = "com.movelpro.sstdatastock.ACTION_START_VOICE"
        const val ACTION_STOP_SERVICE = "com.movelpro.sstdatastock.ACTION_STOP_VOICE"
        const val BROADCAST_VOICE_COMMAND = "com.movelpro.sstdatastock.VOICE_COMMAND"
        const val EXTRA_COMMAND_TEXT = "command_text"
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var speechRecognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var isStopping = false
    private var awaitingCommand = false

    override fun onCreate() {
        super.onCreate()
        tts = TextToSpeech(this, this)
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.language = Locale("es", "BO")
            ttsReady = true
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_SERVICE) {
            isStopping = true
            cleanupAudio()
            stopSelf()
            return START_NOT_STICKY
        }

        if (!SstPermissionsManager.hasAudioPermission(this)) {
            stopSelf()
            return START_NOT_STICKY
        }

        isStopping = false
        val notification = SstNotificationHelper.buildVoiceForegroundNotification(
            this,
            "Escucha activa · Di \"Hola SST\" u \"Oye SST\""
        )

        val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        } else {
            0
        }

        ServiceCompat.startForeground(
            this,
            SstNotificationHelper.VOICE_SERVICE_NOTIFICATION_ID,
            notification,
            fgType
        )

        mainHandler.post { startRecognitionCycle() }
        return START_STICKY
    }

    private fun updateForegroundStatus(text: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(
            SstNotificationHelper.VOICE_SERVICE_NOTIFICATION_ID,
            SstNotificationHelper.buildVoiceForegroundNotification(this, text)
        )
    }

    private fun startRecognitionCycle() {
        if (isStopping || !SpeechRecognizer.isRecognitionAvailable(this)) return

        speechRecognizer?.destroy()
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}

                override fun onError(error: Int) {
                    if (!isStopping) {
                        mainHandler.postDelayed({ startRecognitionCycle() }, 600)
                    }
                }

                override fun onResults(results: Bundle?) {
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val spoken = matches?.firstOrNull()?.trim().orEmpty()
                    if (spoken.isNotEmpty()) {
                        handleSpokenText(spoken)
                    } else if (!isStopping) {
                        mainHandler.postDelayed({ startRecognitionCycle() }, 400)
                    }
                }
            })
        }

        val recIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-BO")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        try {
            speechRecognizer?.startListening(recIntent)
        } catch (_: SecurityException) {
            stopSelf()
        }
    }

    private fun handleSpokenText(rawText: String) {
        val normalized = Normalizer.normalize(rawText, Normalizer.Form.NFD)
            .replace(Regex("[\\p{InCombiningDiacriticalMarks}]"), "")
            .lowercase(Locale.ROOT)
            .trim()

        if (!awaitingCommand) {
            val wakeRegex = Regex("(hola|oye)\\s+(sst|s s t|ese ese te)(?:\\s+(.*))?")
            val match = wakeRegex.find(normalized)
            if (match != null) {
                val remainder = match.groupValues.getOrNull(3)?.trim().orEmpty()
                if (remainder.length >= 3) {
                    dispatchCommandToUi(remainder)
                    awaitingCommand = false
                    updateForegroundStatus("Escucha activa · Di \"Hola SST\" u \"Oye SST\"")
                } else {
                    awaitingCommand = true
                    updateForegroundStatus("Te escucho... pronuncia tu consulta")
                    if (ttsReady) {
                        tts?.speak("Te escucho", TextToSpeech.QUEUE_FLUSH, null, "sst_ack")
                    }
                }
            }
        } else {
            awaitingCommand = false
            updateForegroundStatus("Escucha activa · Di \"Hola SST\" u \"Oye SST\"")
            dispatchCommandToUi(rawText)
        }

        if (!isStopping) {
            mainHandler.postDelayed({ startRecognitionCycle() }, 700)
        }
    }

    private fun dispatchCommandToUi(commandText: String) {
        val intent = Intent(BROADCAST_VOICE_COMMAND).apply {
            setPackage(packageName)
            putExtra(EXTRA_COMMAND_TEXT, commandText)
        }
        sendBroadcast(intent)
    }

    private fun cleanupAudio() {
        mainHandler.removeCallbacksAndMessages(null)
        speechRecognizer?.destroy()
        speechRecognizer = null
        tts?.stop()
        tts?.shutdown()
        tts = null
    }

    override fun onDestroy() {
        isStopping = true
        cleanupAudio()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
