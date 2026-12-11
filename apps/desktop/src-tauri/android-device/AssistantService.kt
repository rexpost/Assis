package com.forgeai.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.LinkedBlockingQueue

/**
 * Siri-style continuous voice session. A microphone foreground service keeps listening -> (JS asks the model)
 * -> speaking until the user stops it, also while the user is in another app. All state lives on the main looper.
 */
class AssistantService : Service() {
    companion object {
        /** Value of ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE; the constant is declared API 30 but the 3-argument call exists from API 29. */
        private const val FOREGROUND_SERVICE_TYPE_MICROPHONE = 128
        private const val CHANNEL = "assistant_voice"
        private const val NOTIFICATION_ID = 7421
        private const val ACTION_STOP = "com.forgeai.app.ASSISTANT_STOP"
        private const val EXTRA_LANGUAGE = "language"
        private const val EXTRA_SILENT = "silent"
        @Volatile var instance: AssistantService? = null
        @Volatile var running = false
        val events = LinkedBlockingQueue<JSONObject>()

        fun start(context: Context, language: String, silent: Boolean = false) {
            events.clear()
            ContextCompat.startForegroundService(context, Intent(context, AssistantService::class.java).putExtra(EXTRA_LANGUAGE, language).putExtra(EXTRA_SILENT, silent))
        }
        /** Starts listening on an already running (silent) session. */
        fun listenNow() { Handler(Looper.getMainLooper()).post { instance?.beginListening() } }
        /** Ends a keep-alive session that never started listening; a real voice session is left alone. */
        fun stopIfSilent() { Handler(Looper.getMainLooper()).post { instance?.takeIf { it.silent }?.shutdown("stopped") } }
        fun stop(context: Context) {
            val service = instance
            if (service != null) Handler(Looper.getMainLooper()).post { service.shutdown("stopped") }
            else events.offer(JSONObject().put("type", "stopped"))
        }
        fun speak(text: String) {
            Handler(Looper.getMainLooper()).post { instance?.say(text) }
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var queuedText: String? = null
    private var language = "en-US"
    private var busy = false // thinking or speaking: the microphone stays closed
    private var errors = 0
    private var wake: PowerManager.WakeLock? = null
    private var silent = false // keep-alive only: no microphone until beginListening()
    private fun beginListening() {
        if (!running) return
        silent = false
        emit("state", "listening")
        if (!busy) listen()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { shutdown("stopped"); stopSelf(); return START_NOT_STICKY }
        if (running) { if (intent?.getBooleanExtra(EXTRA_SILENT, false) != true) beginListening(); return START_NOT_STICKY }
        language = intent?.getStringExtra(EXTRA_LANGUAGE) ?: "en-US"
        silent = intent?.getBooleanExtra(EXTRA_SILENT, false) == true
        instance = this
        running = true
        promote()
        wake = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "forgeai:assistant").apply { acquire(6 * 60 * 60 * 1000L) }
        tts = TextToSpeech(this) { status ->
            handler.post {
                if (!running) return@post
                ttsReady = status == TextToSpeech.SUCCESS
                if (ttsReady) {
                    val engine = tts!!
                    if (engine.setLanguage(Locale.forLanguageTag(language)) < TextToSpeech.LANG_AVAILABLE) engine.setLanguage(Locale.getDefault())
                    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) = Unit
                        override fun onDone(utteranceId: String?) { if (utteranceId == "last") handler.post { finishSpeaking() } }
                        @Deprecated("Legacy callback required by the Android interface")
                        override fun onError(utteranceId: String?) { if (utteranceId == "last") handler.post { finishSpeaking() } }
                    })
                }
                queuedText?.let { queuedText = null; say(it) }
            }
        }
        if (!silent) {
            emit("state", "listening")
            handler.post { listen() }
        }
        return START_NOT_STICKY
    }

    private fun promote() {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel(CHANNEL, "Voice assistant", NotificationManager.IMPORTANCE_LOW))
        val fa = language.startsWith("fa")
        val open = PendingIntent.getActivity(this, 0, packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, 1, Intent(this, AssistantService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
        val notification = builder.setSmallIcon(applicationInfo.icon).setContentTitle(if (fa) "دستیار صوتی فعال است" else "Voice assistant is active")
            .setContentText(if (fa) "در حال گوش دادن" else "Listening").setContentIntent(open).setOngoing(true)
            .addAction(Notification.Action.Builder(null, if (fa) "توقف" else "Stop", stop).build()).build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, FOREGROUND_SERVICE_TYPE_MICROPHONE)
        else startForeground(NOTIFICATION_ID, notification)
    }

    private fun emit(type: String, value: String) {
        events.offer(JSONObject().put("type", type).put(if (type == "state") "state" else "text", value))
    }

    private fun listen() {
        if (!running || busy) return
        val audio = getSystemService(AudioManager::class.java)
        // Do not fight a phone call (for instance one the assistant just started) for the microphone.
        if (audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION || audio.mode == AudioManager.MODE_RINGTONE) {
            handler.postDelayed({ listen() }, 2000L); return
        }
        try {
            check(SpeechRecognizer.isRecognitionAvailable(this))
            releaseRecognizer()
            val speech = SpeechRecognizer.createSpeechRecognizer(this)
            recognizer = speech
            speech.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) = Unit
                override fun onBeginningOfSpeech() = Unit
                override fun onRmsChanged(rmsdB: Float) = Unit
                override fun onBufferReceived(buffer: ByteArray?) = Unit
                override fun onEndOfSpeech() = Unit
                override fun onPartialResults(partialResults: Bundle?) = Unit
                override fun onEvent(eventType: Int, params: Bundle?) = Unit
                override fun onError(error: Int) {
                    if (recognizer !== speech) return
                    when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> retry(250L)
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> shutdown("voicePermissionDenied")
                        else -> { errors++; if (errors > 20) shutdown("voiceUnavailable") else retry(minOf(errors * 600L, 6000L)) }
                    }
                }
                override fun onResults(results: Bundle?) {
                    if (recognizer !== speech) return
                    val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()
                    if (text.isNullOrEmpty()) { retry(250L); return }
                    errors = 0
                    busy = true
                    releaseRecognizer()
                    emit("transcript", text)
                    OverlayBridge.heard(text)
                }
            })
            speech.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1600L)
            })
        } catch (ignored: Exception) {
            errors++
            if (errors > 20) shutdown("voiceUnavailable") else retry(1500L)
        }
    }

    private fun retry(delay: Long) { releaseRecognizer(); handler.postDelayed({ listen() }, delay) }

    private fun releaseRecognizer() {
        val speech = recognizer; recognizer = null
        try { speech?.cancel() } catch (ignored: Exception) { /* Already released. */ }
        try { speech?.destroy() } catch (ignored: Exception) { /* Already released. */ }
    }

    /** Reads the model reply aloud; an empty reply just resumes listening. */
    fun say(text: String) {
        if (!running) return
        if (text.isBlank()) { busy = false; if (!silent) { emit("state", "listening"); listen() }; return }
        OverlayBridge.reply(text)
        val engine = tts
        if (engine == null || !ttsReady) { queuedText = text; return }
        busy = true
        emit("state", "speaking")
        val chunks = chunk(text.trim(), minOf(TextToSpeech.getMaxSpeechInputLength() - 100, 3500))
        chunks.forEachIndexed { index, part ->
            val id = if (index == chunks.lastIndex) "last" else "part$index"
            if (engine.speak(part, if (index == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, id) != TextToSpeech.SUCCESS && id == "last") finishSpeaking()
        }
    }

    private fun chunk(text: String, size: Int): List<String> {
        val parts = ArrayList<String>()
        var rest = text
        while (rest.length > size) {
            val window = rest.substring(0, size)
            val cut = maxOf(window.lastIndexOf('\n'), window.lastIndexOf(". "), window.lastIndexOf("؟"), window.lastIndexOf("? "), window.lastIndexOf("! "), window.lastIndexOf("。"))
            val end = if (cut > size / 2) cut + 1 else size
            parts.add(rest.substring(0, end).trim()); rest = rest.substring(end).trim()
        }
        if (rest.isNotEmpty()) parts.add(rest)
        return parts
    }

    private fun finishSpeaking() {
        if (!running) return
        busy = false
        if (silent) return
        emit("state", "listening")
        handler.postDelayed({ listen() }, 350L)
    }

    fun shutdown(reason: String) {
        if (!running && instance == null) return
        running = false
        handler.removeCallbacksAndMessages(null)
        releaseRecognizer()
        try { tts?.stop() } catch (ignored: Exception) { /* Shutting down. */ }
        try { tts?.shutdown() } catch (ignored: Exception) { /* Shutting down. */ }
        tts = null
        try { wake?.takeIf { it.isHeld }?.release() } catch (ignored: Exception) { /* Shutting down. */ }
        wake = null
        instance = null
        events.offer(JSONObject().put("type", "stopped").put("text", reason))
        OverlayBridge.voiceStopped()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        if (running) shutdown("stopped")
        super.onDestroy()
    }
}
