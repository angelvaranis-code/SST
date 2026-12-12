package com.movelpro.sstdatastock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

object SstNotificationHelper {
    const val CHANNEL_VOICE_SERVICE = "sst_voice_service"
    const val CHANNEL_STOCK_ALERTS = "sst_stock_alerts"
    const val CHANNEL_REMINDERS = "sst_reminders"
    const val VOICE_SERVICE_NOTIFICATION_ID = 9001

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val voiceChannel = NotificationChannel(
            CHANNEL_VOICE_SERVICE,
            "Asistente de voz SST AI",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Indica cuándo SST AI está escuchando activamente el comando 'Hola SST'."
            setShowBadge(false)
        }

        val stockChannel = NotificationChannel(
            CHANNEL_STOCK_ALERTS,
            "Alertas de stock y agotados",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Notificaciones automáticas de stock bajo, agotado o entregas insuficientes."
        }

        val reminderChannel = NotificationChannel(
            CHANNEL_REMINDERS,
            "Recordatorios de entregas pendientes",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Avisos programados de entregas y dotaciones en hora Bolivia."
        }

        nm.createNotificationChannel(voiceChannel)
        nm.createNotificationChannel(stockChannel)
        nm.createNotificationChannel(reminderChannel)
    }

    fun buildVoiceForegroundNotification(context: Context, statusText: String): Notification {
        ensureChannels(context)

        val openAppIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            context,
            100,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(context, SstVoiceForegroundService::class.java).apply {
            action = SstVoiceForegroundService.ACTION_STOP_SERVICE
        }
        val stopPending = PendingIntent.getService(
            context,
            101,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(context, CHANNEL_VOICE_SERVICE)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("SST AI · MOVELPRO")
            .setContentText(statusText)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPending)
            .addAction(
                android.R.drawable.ic_media_pause,
                "Detener escucha",
                stopPending
            )
            .build()
    }
}
