package com.forgeai.app

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.CancellationSignal
import android.os.SystemClock
import android.provider.ContactsContract.CommonDataKinds.Phone
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONArray
import org.json.JSONObject

@InvokeArg
class DeviceArgs {
    var enabled: Boolean = false
    var query: String = ""
    var number: String = ""
    var name: String = ""
    var ticket: String = ""
    var action: String = ""
    var language: String = ""
    var handsFree: Boolean = false
    var pushToken: String = ""
    var cancelPush: Boolean = false
    var text: String = ""
    var commandId: String = ""
    var source: String = ""
    var destination: String = ""
    var path: String = "."
    var undo: Boolean = false
    var sort: Boolean = false
}

/** Foreground manual controls only. Never callable from the model tool protocol. */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.READ_CONTACTS], alias = "contacts"), Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone"), Permission(strings = [Manifest.permission.CALL_PHONE], alias = "phone"), Permission(strings = [TermuxPolicy.PERMISSION], alias = "termux")])
class DeviceToolsPlugin(private val host: Activity) : Plugin(host) {
    private val enabled = AtomicBoolean(false)
    private val generation = AtomicLong(0)
    private val busy = AtomicBoolean(false)
    private val runningQuery = AtomicReference<CancellationSignal?>(null)
    private val worker = Executors.newSingleThreadExecutor()
    private val organizer = SafOrganizer(host)
    private val organizerEpoch = AtomicLong(0)
    private var organizerPicker = false
    private val audit = File(host.noBackupFilesDir, "device-tools-audit.jsonl")
    private var searchGeneration = 0L // main thread only
    private var voicePermissionId: Long? = null
    private var termuxPermissionPending = false
    // Main-thread state. Direct calling is never enabled persistently.
    private var directEnabled = false
    private var directGeneration = 0L
    private var directPermission: Long? = null
    private val directReview = DirectCallReview()
    private val voice = ForegroundVoice(host, { enabled.get() && foreground() }, ::log)

    @Synchronized private fun log(action: String, outcome: String) {
        val row = JSONObject().put("time", System.currentTimeMillis()).put("action", action).put("outcome", outcome).toString() + "\n"
        if (audit.length() + row.toByteArray(Charsets.UTF_8).size > 512 * 1024) {
            val previous = File(audit.parentFile, "device-tools-audit.previous.jsonl")
            check(!previous.exists() || previous.delete())
            check(audit.renameTo(previous))
        }
        audit.appendText(row, Charsets.UTF_8)
    }
    private fun foreground(): Boolean = !host.isFinishing && !host.isDestroyed && host.hasWindowFocus()
    private fun granted(): Boolean = ContextCompat.checkSelfPermission(host, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
    private fun active(epoch: Long): Boolean = enabled.get() && generation.get() == epoch
    private fun revoke() {
        enabled.set(false)
        revokeDirect()
        generation.incrementAndGet()
        organizerEpoch.incrementAndGet()
        voice.cancel()
        try { runningQuery.get()?.cancel() } catch (ignored: Exception) { /* Stale results are still rejected by generation. */ }
    }
    private fun failure(invoke: Invoke, action: String, code: String) {
        try { log(action, code) } catch (ignored: Exception) { /* Preserve original failure. */ }
        invoke.reject(code)
    }
    override fun onStop(activity: AppCompatActivity) {
        if (enabled.get()) {
            revoke()
            try { log("switch", "disabled_on_stop") } catch (ignored: Exception) { /* Access is already disabled. */ }
        }
    }
    private fun revokeDirect() {
        directEnabled = false
        directGeneration++
        directReview.clear()
    }
    private fun phoneGranted(): Boolean = ContextCompat.checkSelfPermission(host, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
    private fun directState() = JSObject().apply { put("enabled", enabled.get()); put("directEnabled", directEnabled) }
    @Command
    fun status(invoke: Invoke) { host.runOnUiThread { invoke.resolve(directState()) } }
    @Command
    fun setDirectEnabled(invoke: Invoke) {
        host.runOnUiThread {
            try {
                val value = invoke.parseArgs(DeviceArgs::class.java).enabled
                if (!value) {
                    revokeDirect()
                    try { log("direct_switch", "disabled") } catch (ignored: Exception) { /* Revocation takes priority. */ }
                } else {
                    check(enabled.get() && foreground() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending)
                    log("direct_switch", "enabled")
                    directGeneration++
                    directReview.clear()
                    directEnabled = true
                }
                invoke.resolve(directState())
            } catch (ignored: Exception) { failure(invoke, "direct_switch", "deviceUnavailable") }
        }
    }
    private fun issueDirectReview(invoke: Invoke, epoch: Long) {
        check(enabled.get() && directEnabled && epoch == directGeneration && foreground() && phoneGranted())
        val args = invoke.parseArgs(DeviceArgs::class.java)
        val target = DevicePolicy.directTarget(args.name, args.number)
        log("direct_call", "review_ready")
        val review = directReview.issue(target, epoch, SystemClock.elapsedRealtime())
        invoke.resolve(JSObject().apply { put("ticket", review.token); put("name", target.name); put("number", target.number) })
    }
    @Command
    fun prepareDirectCall(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(enabled.get() && directEnabled && foreground() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending)
                directReview.clear()
                val epoch = ++directGeneration
                val args = invoke.parseArgs(DeviceArgs::class.java)
                DevicePolicy.directTarget(args.name, args.number)
                log("direct_call", "permission_review_approved")
                if (phoneGranted()) issueDirectReview(invoke, epoch)
                else {
                    directPermission = epoch
                    try { requestPermissionForAlias("phone", invoke, "onPhonePermission") }
                    catch (error: Exception) { directPermission = null; throw error }
                }
            } catch (ignored: Exception) { failure(invoke, "direct_call", "deviceUnavailable") }
        }
    }
    @PermissionCallback
    private fun onPhonePermission(invoke: Invoke) {
        host.runOnUiThread {
            val epoch = directPermission
            directPermission = null
            if (epoch == null || !phoneGranted()) failure(invoke, "direct_call", "devicePermissionDenied")
            else {
                try { issueDirectReview(invoke, epoch) }
                catch (ignored: Exception) { failure(invoke, "direct_call", "deviceUnavailable") }
            }
        }
    }
    @Command
    fun cancelDirectCall(invoke: Invoke) {
        host.runOnUiThread {
            directGeneration++
            directReview.clear()
            try { log("direct_call", "cancelled"); invoke.resolve(JSObject()) }
            catch (ignored: Exception) { invoke.reject("deviceUnavailable") }
        }
    }
    @Command
    fun confirmDirectCall(invoke: Invoke) {
        host.runOnUiThread {
            // Consume even on failure. No automatic retries or call after OS permission grant.
            try {
                val target = directReview.consume(invoke.parseArgs(DeviceArgs::class.java).ticket, directGeneration, SystemClock.elapsedRealtime())
                check(target != null && enabled.get() && directEnabled && foreground() && phoneGranted() && !voice.busy && !busy.get() && directPermission == null && !termuxPermissionPending)
                log("direct_call", "approved")
                // Check the actual grant again immediately before dispatch (also visible to Android lint).
                if (ContextCompat.checkSelfPermission(host, Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
                    failure(invoke, "direct_call", "devicePermissionDenied")
                    return@runOnUiThread
                }
                // OS may reject emergency/non-telephony requests. Never fall back to another call mechanism.
                host.startActivity(Intent(Intent.ACTION_CALL, Uri.fromParts("tel", target.number, null)))
                // An audit storage failure after dispatch must not suggest a call should be retried.
                try { log("direct_call", "intent_dispatched") } catch (ignored: Exception) { /* Pre-dispatch approval was recorded. */ }
                invoke.resolve(JSObject())
            } catch (ignored: Exception) { directReview.clear(); failure(invoke, "direct_call", "deviceUnavailable") }
        }
    }

    @Command
    fun setEnabled(invoke: Invoke) {
        val args = invoke.parseArgs(DeviceArgs::class.java)
        host.runOnUiThread {
            if (!args.enabled) {
                revoke()
                try { log("switch", "disabled") } catch (ignored: Exception) { /* Revocation takes priority. */ }
                invoke.resolve(JSObject().apply { put("enabled", false) })
            } else if (!foreground()) failure(invoke, "switch", "deviceUnavailable")
            else {
                try {
                    log("switch", "enabled")
                    enabled.set(true)
                    invoke.resolve(JSObject().apply { put("enabled", true) })
                } catch (ignored: Exception) { failure(invoke, "switch", "deviceUnavailable") }
            }
        }
    }
    @Command
    fun denied(invoke: Invoke) {
        val action = invoke.parseArgs(DeviceArgs::class.java).action
        if (action !in setOf("search_contacts", "dial", "voice_listen", "voice_hands_free", "voice_push_to_talk", "voice_speak", "direct_call", "termux_run")) { invoke.reject("deviceUnavailable"); return }
        try { log(action, "denied"); invoke.resolve(JSObject()) }
        catch (ignored: Exception) { invoke.reject("deviceUnavailable") }
    }
    private fun termuxIntent() = Intent("com.termux.RUN_COMMAND").apply {
        component = ComponentName(TermuxPolicy.PACKAGE, TermuxPolicy.SERVICE)
    }
    @Suppress("DEPRECATION") // int-flags overload is public on minSdk 24.
    private fun termuxAvailable(): Boolean = try {
        val service = host.packageManager.getServiceInfo(ComponentName(TermuxPolicy.PACKAGE, TermuxPolicy.SERVICE), 0)
        service.exported && service.enabled && service.applicationInfo.enabled && service.permission == TermuxPolicy.PERMISSION
    } catch (ignored: PackageManager.NameNotFoundException) { false }
    private fun termuxGranted(): Boolean = ContextCompat.checkSelfPermission(host, TermuxPolicy.PERMISSION) == PackageManager.PERMISSION_GRANTED
    private fun termuxState() = JSObject().apply {
        val available = termuxAvailable()
        put("available", available)
        put("granted", available && termuxGranted())
    }
    @Command
    fun termuxStatus(invoke: Invoke) {
        host.runOnUiThread {
            try { invoke.resolve(termuxState()) }
            catch (ignored: Exception) { invoke.reject("deviceUnavailable") }
        }
    }
    @Command
    fun termuxRequestPermission(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(enabled.get() && foreground() && termuxAvailable() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending)
                log("termux_permission", "approved")
                if (termuxGranted()) invoke.resolve(termuxState())
                else {
                    termuxPermissionPending = true
                    try { requestPermissionForAlias("termux", invoke, "onTermuxPermission") }
                    catch (error: Exception) { termuxPermissionPending = false; throw error }
                }
            } catch (ignored: Exception) { failure(invoke, "termux_permission", "deviceUnavailable") }
        }
    }
    @PermissionCallback
    private fun onTermuxPermission(invoke: Invoke) {
        host.runOnUiThread {
            termuxPermissionPending = false
            try {
                log("termux_permission", if (termuxGranted()) "granted" else "denied")
                // Permission results never dispatch a command. A new review is required.
                invoke.resolve(termuxState())
            } catch (ignored: Exception) { invoke.reject("deviceUnavailable") }
        }
    }
    @Command
    fun termuxRun(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(enabled.get() && foreground() && termuxAvailable() && termuxGranted() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending)
                val id = invoke.parseArgs(DeviceArgs::class.java).commandId
                val command = TermuxPolicy.command(id)
                log("termux_run", "approved_$id")
                val intent = termuxIntent().apply {
                    putExtra("com.termux.RUN_COMMAND_PATH", command.executable)
                    putExtra("com.termux.RUN_COMMAND_ARGUMENTS", command.args.toTypedArray())
                    putExtra("com.termux.RUN_COMMAND_WORKDIR", TermuxPolicy.HOME)
                    putExtra("com.termux.RUN_COMMAND_BACKGROUND", false)
                    putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0")
                }
                check(host.startService(intent) != null)
                try { log("termux_run", "intent_dispatched_$id") } catch (ignored: Exception) { /* Approval already recorded. */ }
                // This is a handoff, not proof of execution or a successful exit.
                invoke.resolve(JSObject())
            } catch (ignored: Exception) { failure(invoke, "termux_run", "deviceUnavailable") }
        }
    }
    // Check focus on the main looper immediately before a worker mutation.
    private fun organizerActive(global: Long, local: Long): Boolean {
        if (!active(global) || organizerEpoch.get() != local) return false
        val task = FutureTask<Boolean> { active(global) && organizerEpoch.get() == local && foreground() }
        host.runOnUiThread(task)
        return try { task.get(2, TimeUnit.SECONDS) } catch (ignored: Exception) { task.cancel(false); false }
    }
    private fun organizerError(error: Exception): String = when (error) {
        is OrganizerFailure -> error.code
        is SecurityException -> "organizerPermissionLost"
        is IllegalArgumentException -> "organizerInvalidPath"
        else -> "organizerUnavailable"
    }
    private fun organizerRun(invoke: Invoke, action: String, work: (Long, () -> Boolean) -> JSObject) {
        host.runOnUiThread {
            if (!enabled.get() || !foreground() || voice.busy || directPermission != null || termuxPermissionPending || !busy.compareAndSet(false, true)) {
                failure(invoke, action, "deviceUnavailable"); return@runOnUiThread
            }
            val global = generation.get()
            val local = organizerEpoch.get()
            val allowed = { organizerActive(global, local) }
            worker.execute {
                try {
                    check(allowed())
                    log(action, "approved")
                    val result = work(local, allowed)
                    log(action, "completed")
                    if (allowed()) invoke.resolve(result) else invoke.reject("deviceUnavailable")
                } catch (error: Exception) { failure(invoke, action, organizerError(error)) }
                finally { busy.set(false) }
            }
        }
    }
    @Command
    fun organizerChoose(invoke: Invoke) {
        host.runOnUiThread {
            if (!enabled.get() || !foreground() || voice.busy || directPermission != null || termuxPermissionPending || !busy.compareAndSet(false, true)) {
                failure(invoke, "organizer_choose", "deviceUnavailable"); return@runOnUiThread
            }
            try {
                log("organizer_choose", "approved")
                organizerEpoch.incrementAndGet()
                organizerPicker = true
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
                startActivityForResult(invoke, intent, "onOrganizerTree")
            } catch (error: Exception) {
                organizerPicker = false; busy.set(false); failure(invoke, "organizer_choose", organizerError(error))
            }
        }
    }
    @ActivityCallback
    private fun onOrganizerTree(invoke: Invoke, result: ActivityResult) {
        host.runOnUiThread {
            if (!organizerPicker) { invoke.reject("organizerUnavailable"); return@runOnUiThread }
            organizerPicker = false
            val uri = result.data?.data
            val flags = result.data?.flags ?: 0
            if (result.resultCode != Activity.RESULT_OK || uri == null) {
                busy.set(false); failure(invoke, "organizer_choose", "safCancelled"); return@runOnUiThread
            }
            // Picker consent is explicit even if the global switch was reset when
            // the Activity stopped. No file mutation happens in this callback.
            worker.execute {
                try {
                    val state = organizer.choose(uri, flags)
                    log("organizer_choose", "completed")
                    invoke.resolve(state)
                } catch (error: Exception) { failure(invoke, "organizer_choose", organizerError(error)) }
                finally { busy.set(false) }
            }
        }
    }
    @Command
    fun organizerStatus(invoke: Invoke) = organizerRun(invoke, "organizer_status") { _, _ -> organizer.status() }
    @Command
    fun organizerList(invoke: Invoke) = organizerRun(invoke, "organizer_list") { _, _ -> organizer.list(invoke.parseArgs(DeviceArgs::class.java).path) }
    @Command
    fun organizerPrepare(invoke: Invoke) = organizerRun(invoke, "organizer_plan") { epoch, _ ->
        val args = invoke.parseArgs(DeviceArgs::class.java)
        check(!args.undo || !args.sort)
        val destination = if (args.sort) OrganizerPolicy.sortDestination(args.source) else args.destination
        organizer.prepare(args.source, destination, args.undo, epoch, SystemClock.elapsedRealtime())
    }
    @Command
    fun organizerApply(invoke: Invoke) = organizerRun(invoke, "organizer_apply") { epoch, allowed ->
        organizer.apply(invoke.parseArgs(DeviceArgs::class.java).ticket, epoch, SystemClock.elapsedRealtime(), System.currentTimeMillis(), allowed)
    }
    @Command
    fun organizerAcknowledge(invoke: Invoke) = organizerRun(invoke, "organizer_recovery_ack") { _, _ -> organizer.acknowledge() }
    @Command
    fun organizerCancel(invoke: Invoke) {
        organizerEpoch.incrementAndGet()
        worker.execute {
            try { val result = organizer.cancel(); log("organizer_plan", "cancelled"); invoke.resolve(result) }
            catch (error: Exception) { failure(invoke, "organizer_plan", organizerError(error)) }
        }
    }
    @Command
    fun organizerClear(invoke: Invoke) {
        organizerEpoch.incrementAndGet()
        worker.execute {
            try {
                val result = organizer.clear()
                try { log("organizer_clear", "completed") } catch (ignored: Exception) { /* Revocation takes priority. */ }
                invoke.resolve(result)
            } catch (error: Exception) { failure(invoke, "organizer_clear", organizerError(error)) }
        }
    }
    @Command
    fun searchContacts(invoke: Invoke) {
        host.runOnUiThread {
            if (!enabled.get() || !foreground() || voice.busy || directPermission != null || termuxPermissionPending || !busy.compareAndSet(false, true)) {
                failure(invoke, "search_contacts", "deviceUnavailable"); return@runOnUiThread
            }
            try {
                DevicePolicy.query(invoke.parseArgs(DeviceArgs::class.java).query)
                log("search_contacts", "approved")
                searchGeneration = generation.get()
                if (granted()) performSearch(invoke, searchGeneration)
                else requestPermissionForAlias("contacts", invoke, "onContactsPermission")
            } catch (ignored: Exception) {
                busy.set(false); failure(invoke, "search_contacts", "deviceUnavailable")
            }
        }
    }
    @PermissionCallback
    private fun onContactsPermission(invoke: Invoke) {
        host.runOnUiThread {
            if (!granted() || !active(searchGeneration) || !foreground()) {
                busy.set(false); failure(invoke, "search_contacts", "devicePermissionDenied")
            } else {
                try { performSearch(invoke, searchGeneration) }
                catch (ignored: Exception) { busy.set(false); failure(invoke, "search_contacts", "deviceUnavailable") }
            }
        }
    }
    private fun performSearch(invoke: Invoke, epoch: Long) {
        val query = DevicePolicy.query(invoke.parseArgs(DeviceArgs::class.java).query)
        val signal = CancellationSignal()
        runningQuery.set(signal)
        worker.execute {
            try {
                check(active(epoch) && granted())
                signal.throwIfCanceled()
                val result = JSONArray()
                val uri = Uri.withAppendedPath(Phone.CONTENT_FILTER_URI, Uri.encode(query))
                val columns = arrayOf(Phone.DISPLAY_NAME, Phone.NUMBER)
                var scanned = 0
                val seen = mutableSetOf<Pair<String, String>>()
                if (ContextCompat.checkSelfPermission(host, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) throw SecurityException("contacts permission lost")
                val cursor = host.contentResolver.query(uri, columns, null, null, null, signal) ?: error("contacts unavailable")
                cursor.use {
                    while (scanned < 100 && result.length() < 30 && it.moveToNext()) {
                        check(active(epoch) && granted())
                        signal.throwIfCanceled()
                        scanned++
                        val name = it.getString(0)?.take(120) ?: ""
                        val number = try { DevicePolicy.dialNumber(it.getString(1) ?: "") } catch (ignored: IllegalArgumentException) { continue }
                        if (seen.add(name to number)) result.put(JSONObject().put("name", name).put("number", number))
                    }
                }
                host.runOnUiThread {
                    try {
                        check(active(epoch) && granted() && foreground())
                        log("search_contacts", "completed")
                        invoke.resolve(JSObject().apply { put("items", result); put("limited", scanned >= 100 || result.length() >= 30) })
                    } catch (ignored: Exception) { failure(invoke, "search_contacts", "deviceUnavailable") }
                    finally { runningQuery.compareAndSet(signal, null); busy.set(false) }
                }
            } catch (ignored: Exception) {
                runningQuery.compareAndSet(signal, null); busy.set(false); failure(invoke, "search_contacts", "deviceUnavailable")
            }
        }
    }
    @Command
    fun dial(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(enabled.get() && foreground() && !voice.busy && !busy.get() && directPermission == null && !termuxPermissionPending)
                val number = DevicePolicy.dialNumber(invoke.parseArgs(DeviceArgs::class.java).number)
                log("dial", "approved")
                // Default dialer path never uses CALL_PHONE or ACTION_CALL.
                host.startActivity(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null)))
                log("dial", "opened")
                invoke.resolve(JSObject())
            } catch (ignored: Exception) { failure(invoke, "dial", "deviceUnavailable") }
        }
    }
    private fun microphoneGranted(): Boolean = ContextCompat.checkSelfPermission(host, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    @Command
    fun voiceListen(invoke: Invoke) {
        host.runOnUiThread {
            var id: Long? = null
            var kind = "voice_listen"
            try {
                check(enabled.get() && foreground() && !busy.get() && voicePermissionId == null && directPermission == null && !termuxPermissionPending)
                val args = invoke.parseArgs(DeviceArgs::class.java)
                check(!args.handsFree || args.pushToken.isEmpty())
                if (args.handsFree) kind = "voice_hands_free"
                if (args.pushToken.isNotEmpty()) kind = "voice_push_to_talk"
                val language = VoicePolicy.language(args.language)
                // A permission dialog must never extend a held-button grant.
                if (args.pushToken.isNotEmpty() && !microphoneGranted()) {
                    failure(invoke, kind, "voicePermissionDenied"); return@runOnUiThread
                }
                val ticket = voice.begin(invoke, kind, VoicePolicy.LISTEN_TIMEOUT_MS, args.pushToken)
                id = ticket
                if (microphoneGranted()) voice.listen(ticket, language)
                else {
                    voicePermissionId = ticket
                    try { requestPermissionForAlias("microphone", invoke, "onMicrophonePermission") }
                    catch (error: Exception) { voicePermissionId = null; throw error }
                }
            } catch (ignored: Exception) {
                if (id != null) voice.finish(id, "voiceUnavailable") else failure(invoke, kind, "voiceUnavailable")
            }
        }
    }
    @PermissionCallback
    private fun onMicrophonePermission(invoke: Invoke) {
        host.runOnUiThread {
            val ticket = voicePermissionId ?: return@runOnUiThread
            voicePermissionId = null
            if (!voice.current(ticket)) return@runOnUiThread
            if (!microphoneGranted()) voice.finish(ticket, "voicePermissionDenied")
            else {
                try { voice.listen(ticket, VoicePolicy.language(invoke.parseArgs(DeviceArgs::class.java).language)) }
                catch (ignored: Exception) { voice.finish(ticket, "voiceUnavailable") }
            }
        }
    }
    @Command
    fun voiceSpeak(invoke: Invoke) {
        host.runOnUiThread {
            var id: Long? = null
            try {
                check(enabled.get() && foreground() && !busy.get() && voicePermissionId == null && directPermission == null && !termuxPermissionPending)
                val args = invoke.parseArgs(DeviceArgs::class.java)
                val language = VoicePolicy.language(args.language)
                val text = VoicePolicy.speechText(args.text)
                val ticket = voice.begin(invoke, "voice_speak", VoicePolicy.SPEAK_TIMEOUT_MS)
                id = ticket
                voice.speak(ticket, language, text)
            } catch (ignored: Exception) {
                if (id != null) voice.finish(id, "voiceUnavailable") else failure(invoke, "voice_speak", "voiceUnavailable")
            }
        }
    }
    @Command
    fun voiceEndPush(invoke: Invoke) {
        host.runOnUiThread {
            try {
                val args = invoke.parseArgs(DeviceArgs::class.java)
                voice.endPush(args.pushToken, args.cancelPush)
                invoke.resolve(JSObject())
            } catch (ignored: Exception) { invoke.reject("voiceUnavailable") }
        }
    }
    @Command
    fun voiceCancel(invoke: Invoke) {
        host.runOnUiThread { voice.cancel(); invoke.resolve(JSObject()) }
    }

}
