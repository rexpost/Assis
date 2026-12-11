package com.forgeai.app

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import android.app.Application
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.util.Locale

/** One foreground operation at a time; all state and recognizer methods on the main looper. */
class ForegroundVoice(private val host: Activity, private val active: () -> Boolean, private val audit: (String, String) -> Unit) {
    private val handler = Handler(Looper.getMainLooper())
    private var sequence = 0L
    private var pending: Invoke? = null
    private var action = ""
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var timeout: Runnable? = null
    private var pushToken = ""
    private var endRequested = false
    private val releases = PushReleasePolicy()
    val busy: Boolean get() = pending != null
    private val lifecycle = object : Application.ActivityLifecycleCallbacks {
        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
        override fun onActivityStarted(activity: Activity) = Unit
        override fun onActivityResumed(activity: Activity) = Unit
        override fun onActivityPaused(activity: Activity) {
            // A permission dialog can pause the Activity before any engine is started.
            if (activity === host && (recognizer != null || tts != null)) cancel()
        }
        override fun onActivityStopped(activity: Activity) { if (activity === host) cancel() }
        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
        override fun onActivityDestroyed(activity: Activity) {
            if (activity === host) { cancel(); host.application.unregisterActivityLifecycleCallbacks(this) }
        }
    }
    init { host.application.registerActivityLifecycleCallbacks(lifecycle) }
    private var focusCheck: Runnable? = null
    private fun watchForeground(id: Long) {
        val task = object : Runnable {
            override fun run() {
                if (!current(id)) return
                if (!active()) finish(id, "voiceCancelled") else handler.postDelayed(this, 250L)
            }
        }
        focusCheck = task
        handler.postDelayed(task, 250L)
    }

    fun begin(invoke: Invoke, kind: String, milliseconds: Long, token: String = ""): Long {
        check(!busy && active() && (token.isEmpty() || releases.canStart(token)))
        audit(kind, "approved")
        val id = ++sequence
        pending = invoke
        action = kind
        pushToken = token
        endRequested = false
        val task = Runnable { finish(id, "voiceTimeout") }
        timeout = task
        handler.postDelayed(task, milliseconds)
        return id
    }
    fun current(id: Long): Boolean = pending != null && id == sequence
    fun cancel() { if (busy) finish(sequence, "voiceCancelled") }
    fun endPush(token: String, cancelled: Boolean) {
        releases.remember(token)
        if (!busy || token != pushToken) return
        if (cancelled || !active()) { cancel(); return }
        if (endRequested) return
        val speech = recognizer
        if (speech == null) { cancel(); return }
        endRequested = true
        try { speech.stopListening() } catch (ignored: Exception) { finish(sequence, "voiceUnavailable") }
    }
    fun finish(id: Long, error: String? = null, text: String? = null) {
        if (!current(id)) return
        val request = pending ?: return
        val kind = action
        pending = null
        if (pushToken.isNotEmpty()) releases.remember(pushToken)
        pushToken = ""
        endRequested = false
        ++sequence // Reject synchronous or queued callbacks from disposed engines.
        timeout?.let { handler.removeCallbacks(it) }; timeout = null
        focusCheck?.let { handler.removeCallbacks(it) }; focusCheck = null
        val speech = recognizer; recognizer = null
        val engine = tts; tts = null
        try { speech?.cancel() } catch (ignored: Exception) { /* Destroy below. */ }
        try { speech?.destroy() } catch (ignored: Exception) { /* Session already invalidated. */ }
        try { engine?.stop() } catch (ignored: Exception) { /* Shutdown below. */ }
        try { engine?.shutdown() } catch (ignored: Exception) { /* Session already invalidated. */ }
        val outcome = error ?: if (active()) "completed" else "voiceCancelled"
        try { audit(kind, outcome) } catch (ignored: Exception) { request.reject("deviceUnavailable"); return }
        if (outcome != "completed") request.reject(outcome)
        else request.resolve(JSObject().apply { if (text != null) put("text", text) })
    }
    fun listen(id: Long, language: String) {
        if (!current(id)) return
        try {
            check(active() && SpeechRecognizer.isRecognitionAvailable(host))
            val speech = SpeechRecognizer.createSpeechRecognizer(host)
            recognizer = speech
            speech.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) = Unit
                override fun onBeginningOfSpeech() = Unit
                override fun onRmsChanged(rmsdB: Float) = Unit
                override fun onBufferReceived(buffer: ByteArray?) = Unit
                override fun onEndOfSpeech() { if (current(id)) endRequested = true }
                override fun onError(error: Int) { finish(id, "voiceUnavailable") }
                override fun onResults(results: Bundle?) {
                    val transcript = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    val valid = transcript?.let { runCatching { VoicePolicy.speechText(it) }.getOrNull() }
                    if (valid == null) finish(id, "voiceUnavailable") else finish(id, text = valid)
                }
                override fun onPartialResults(partialResults: Bundle?) = Unit
                override fun onEvent(eventType: Int, params: Bundle?) = Unit
            })
            watchForeground(id)
            if (ContextCompat.checkSelfPermission(host, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                finish(id, "voicePermissionDenied"); return
            }
            speech.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            })
        } catch (ignored: Exception) { finish(id, "voiceUnavailable") }
    }
    fun speak(id: Long, language: String, text: String) {
        try {
            check(current(id) && active())
            // Post initialization: even a synchronous failure callback must see the assigned engine.
            watchForeground(id)
            tts = TextToSpeech(host) { status -> handler.post {
                if (!current(id)) return@post
                try {
                    val engine = checkNotNull(tts)
                    check(active() && status == TextToSpeech.SUCCESS)
                    check(engine.setLanguage(Locale.forLanguageTag(language)) >= TextToSpeech.LANG_AVAILABLE)
                    check(text.length <= TextToSpeech.getMaxSpeechInputLength())
                    check(engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) = Unit
                        override fun onDone(utteranceId: String?) { handler.post { finish(id) } }
                        @Deprecated("Legacy callback required by the Android interface")
                        override fun onError(utteranceId: String?) { handler.post { finish(id, "voiceUnavailable") } }
                    }) == TextToSpeech.SUCCESS)
                    check(engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, id.toString()) == TextToSpeech.SUCCESS)
                } catch (ignored: Exception) { finish(id, "voiceUnavailable") }
            } }
        } catch (ignored: Exception) { finish(id, "voiceUnavailable") }
    }
}
