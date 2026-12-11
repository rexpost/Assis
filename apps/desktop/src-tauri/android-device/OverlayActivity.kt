package com.forgeai.app

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.LinkedBlockingQueue

/**
 * Relay between this overlay and the JS agent (which owns the model, the tools and the API key).
 * The overlay only collects text/voice requests and shows what comes back.
 */
object OverlayBridge {
    val events = LinkedBlockingQueue<JSONObject>()
    @Volatile var activity: OverlayActivity? = null

    fun post(type: String, text: String = "") { events.offer(JSONObject().put("type", type).put("text", text)) }
    private fun ui(block: OverlayActivity.() -> Unit) { val current = activity ?: return; current.runOnUiThread { current.block() } }
    fun reply(text: String) = ui { showReply(text) }
    fun heard(text: String) = ui { showHeard(text) }
    fun voiceStopped() = ui { setListening(false) }
}

/** Translucent bottom sheet: opens above the current app without bringing ForgeAI to the front. */
class OverlayActivity : Activity() {
    private val fa = Locale.getDefault().language == "fa"
    private lateinit var log: TextView
    private lateinit var scroll: ScrollView
    private lateinit var input: EditText
    private lateinit var mic: Button
    private var listening = false

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        OverlayBridge.activity = this
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE)
        val root = FrameLayout(this).apply { setBackgroundColor(0x66000000); setOnClickListener { finish() } }
        val radius = dp(22).toFloat()
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = if (fa) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
            background = GradientDrawable().apply { setColor(0xFF1B1F2A.toInt()); cornerRadii = floatArrayOf(radius, radius, radius, radius, 0f, 0f, 0f, 0f) }
            setPadding(dp(16), dp(14), dp(16), dp(16))
            isClickable = true
        }
        log = TextView(this).apply { setTextColor(Color.WHITE); textSize = 15f; textDirection = View.TEXT_DIRECTION_FIRST_STRONG; setTextIsSelectable(true) }
        scroll = ScrollView(this).apply { addView(log) }
        card.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) })
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        input = EditText(this).apply {
            hint = if (fa) "بنویس یا بگو…" else "Type or speak…"
            setHintTextColor(0xFF8A93A6.toInt()); setTextColor(Color.WHITE)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            maxLines = 4; textDirection = View.TEXT_DIRECTION_FIRST_STRONG
        }
        mic = Button(this).apply { text = "🎤"; setOnClickListener { toggleVoice() } }
        val send = Button(this).apply { text = if (fa) "ارسال" else "Send"; setOnClickListener { submit() } }
        row.addView(input, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(mic); row.addView(send)
        card.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(card, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        setContentView(root)
        input.requestFocus()
        keepAlive()
    }

    /** A silent foreground service keeps the app process (and its JS agent) running while another app is in front. */
    private fun keepAlive() {
        try {
            if (!AssistantService.running && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                AssistantService.start(this, Locale.getDefault().toLanguageTag(), true)
            }
        } catch (ignored: Exception) { /* Text chat still works while the app process is alive. */ }
    }

    private fun append(prefix: String, text: String) {
        if (text.isBlank()) return
        log.text = (if (log.text.isEmpty()) "" else log.text.toString() + "\n\n") + prefix + text.trim()
        scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
    }

    private fun submit() {
        val text = input.text.toString().trim()
        if (text.isEmpty()) return
        input.setText("")
        append("▸ ", text)
        OverlayBridge.post("prompt", text)
        append("", if (fa) "…" else "…")
    }

    private fun toggleVoice() {
        if (listening) { OverlayBridge.post("voice_stop"); setListening(false); return }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 41); return }
        OverlayBridge.post("voice"); setListening(true)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 41 && grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) { keepAlive(); OverlayBridge.post("voice"); setListening(true) }
    }

    fun setListening(value: Boolean) {
        listening = value
        mic.text = if (value) "⏹" else "🎤"
    }
    fun showHeard(text: String) = append("▸ ", text)
    fun showReply(text: String) {
        // Drop the pending "…" marker before the answer.
        val current = log.text.toString()
        if (current.endsWith("…")) log.text = current.removeSuffix("…").trimEnd()
        append("", if (text.isBlank()) (if (fa) "انجام نشد." else "Could not finish.") else text)
    }

    override fun onDestroy() {
        if (OverlayBridge.activity === this) OverlayBridge.activity = null
        if (listening) OverlayBridge.post("voice_stop")
        AssistantService.stopIfSilent()
        super.onDestroy()
    }
}
