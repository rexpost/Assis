package com.forgeai.app

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.ContentProviderOperation
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.CancellationSignal
import android.os.SystemClock
import android.os.Build
import android.provider.ContactsContract
import android.telecom.TelecomManager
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
    var expectedHash: String = ""
    var undo: Boolean = false
    var sort: Boolean = false
    var expectedName: String = ""
    var expectedNumber: String = ""
    var packageName: String = ""
}

/** Foreground manual controls only. Never callable from the model tool protocol. */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.READ_CONTACTS], alias = "contacts"), Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone"), Permission(strings = [Manifest.permission.CALL_PHONE], alias = "phone"), Permission(strings = [AssistantTools.ANSWER_PHONE_CALLS], alias = "endcall"), Permission(strings = [Manifest.permission.WRITE_CONTACTS], alias = "contactswrite"), Permission(strings = [TermuxPolicy.PERMISSION], alias = "termux"), Permission(strings = [Manifest.permission.SEND_SMS], alias = "sms"), Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications"), Permission(strings = [Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE], alias = "storage")])
class DeviceToolsPlugin(private val host: Activity) : Plugin(host) {
    private val enabled = AtomicBoolean(false)
    private val generation = AtomicLong(0)
    private val busy = AtomicBoolean(false)
    private val runningQuery = AtomicReference<CancellationSignal?>(null)
    private val worker = Executors.newSingleThreadExecutor()
    private val organizer = SafOrganizer(host)
    private val allFiles = AllFiles(host)
    private val organizerEpoch = AtomicLong(0)
    private var organizerPicker = false
    private val audit = File(host.noBackupFilesDir, "device-tools-audit.jsonl")
    private var searchGeneration = 0L // main thread only
    private var voicePermissionId: Long? = null
    private var termuxPermissionPending = false
    private var endCallPermissionPending = false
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
                    check(enabled.get() && foreground() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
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
                check(enabled.get() && directEnabled && foreground() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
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
                check(target != null && enabled.get() && directEnabled && foreground() && phoneGranted() && !voice.busy && !busy.get() && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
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
                check(enabled.get() && foreground() && termuxAvailable() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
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
                check(enabled.get() && foreground() && termuxAvailable() && termuxGranted() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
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
            if (!enabled.get() || !foreground() || voice.busy || directPermission != null || termuxPermissionPending || endCallPermissionPending || !busy.compareAndSet(false, true)) {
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
    fun fileCreate(invoke: Invoke) {
        val args = invoke.getArgs()
        organizerRun(invoke, "file_create") { _, allowed -> check(allowed()); val name = args.getString("name", "") ?: ""; val text = args.getString("text", "") ?: ""; if (allFiles.granted()) allFiles.createFile(name, text, allowed) else organizer.createFile(name, text, allowed); JSObject().put("ok", true) }
    }
    @Command
    fun fileDelete(invoke: Invoke) {
        val args = invoke.getArgs()
        organizerRun(invoke, "file_delete") { _, allowed -> check(allowed()); val name = args.getString("name", "") ?: ""; val hash = args.getString("expectedHash", "") ?: ""; if (allFiles.granted()) allFiles.deleteFile(name, hash, allowed) else organizer.deleteFile(name, hash, allowed); JSObject().put("ok", true) }
    }
    @Command
    fun fileRead(invoke: Invoke) = organizerRun(invoke, "file_read") { _, _ -> invoke.parseArgs(DeviceArgs::class.java).path.let { if (allFiles.granted()) allFiles.readFile(it) else organizer.readFile(it) } }
    @Command
    fun fileInfo(invoke: Invoke) = organizerRun(invoke, "file_info") { _, _ -> invoke.parseArgs(DeviceArgs::class.java).path.let { if (allFiles.granted()) allFiles.fileInfo(it) else organizer.fileInfo(it) } }
    @Command
    fun fileMkdir(invoke: Invoke) = organizerRun(invoke, "file_mkdir") { _, allowed ->
        invoke.parseArgs(DeviceArgs::class.java).path.let { if (allFiles.granted()) allFiles.createDirectory(it, allowed) else organizer.createDirectory(it, allowed) }; JSObject().put("ok", true)
    }
    @Command
    fun fileSearch(invoke: Invoke) = organizerRun(invoke, "file_search") { _, allowed -> invoke.parseArgs(DeviceArgs::class.java).query.let { if (allFiles.granted()) allFiles.search(it, allowed) else organizer.search(it, allowed) } }
    @Command
    fun fileCopy(invoke: Invoke) = organizerRun(invoke, "file_copy") { _, allowed ->
        val args = invoke.parseArgs(DeviceArgs::class.java)
        if (allFiles.granted()) allFiles.copyFile(args.source, args.destination, allowed) else organizer.copyFile(args.source, args.destination, allowed); JSObject().put("ok", true)
    }
    @Command
    fun fileWrite(invoke: Invoke) = organizerRun(invoke, "file_write") { _, allowed ->
        val args = invoke.parseArgs(DeviceArgs::class.java)
        check(allFiles.granted())
        allFiles.writeFile(args.path, args.text, args.expectedHash, allowed); JSObject().put("ok", true)
    }
    private fun permissionState() = JSObject().apply {
        put("allFiles", allFiles.granted()); put("microphone", aliasGranted("microphone")); put("contacts", aliasGranted("contacts") && aliasGranted("contactswrite"))
        put("phone", aliasGranted("phone") && aliasGranted("endcall")); put("sms", aliasGranted("sms")); put("notifications", aliasGranted("notifications"))
    }
    @Command
    fun permissionsStatus(invoke: Invoke) { host.runOnUiThread { invoke.resolve(permissionState()) } }
    /** One tap: asks for every runtime permission the assistant uses in a single system dialog sequence. */
    @Command
    fun permissionsRequest(invoke: Invoke) {
        host.runOnUiThread {
            val ask = mutableListOf("microphone", "contacts", "contactswrite", "phone", "endcall", "sms", "notifications")
            if (Build.VERSION.SDK_INT < 30) ask.add("storage")
            val missing = ask.filter { !aliasGranted(it) }
            if (missing.isEmpty()) { invoke.resolve(permissionState()); return@runOnUiThread }
            afterPermission = { it.resolve(permissionState()) }
            requiredAfterPermission = emptyList()
            try { requestPermissionForAliases(missing.toTypedArray(), invoke, "onAssistantPermission") }
            catch (error: Exception) { afterPermission = null; invoke.resolve(permissionState()) }
        }
    }
    /** Opens the one system switch that gives access to all files. */
    @Command
    fun allFilesRequest(invoke: Invoke) {
        host.runOnUiThread {
            try { if (!allFiles.granted() && Build.VERSION.SDK_INT >= 30) allFiles.openSettings(); invoke.resolve(permissionState()) }
            catch (ignored: Exception) { failure(invoke, "all_files", "deviceUnavailable") }
        }
    }
    @Command
    fun addContact(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(enabled.get() && foreground() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
                val args = invoke.parseArgs(DeviceArgs::class.java)
                val name = DevicePolicy.query(args.name)
                val number = DevicePolicy.dialNumber(args.number)
                log("contact_insert", "approved")
                host.startActivity(Intent(Intent.ACTION_INSERT, ContactsContract.Contacts.CONTENT_URI)
                    .putExtra(ContactsContract.Intents.Insert.NAME, name).putExtra(ContactsContract.Intents.Insert.PHONE, number))
                invoke.resolve(JSObject())
            } catch (ignored: Exception) { failure(invoke, "contact_insert", "deviceUnavailable") }
        }
    }
    @Command
    fun requestEndCallPermission(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && enabled.get() && foreground() && !busy.get() && !voice.busy && !endCallPermissionPending && directPermission == null && !termuxPermissionPending)
                if (ContextCompat.checkSelfPermission(host, AssistantTools.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED) {
                    invoke.resolve(JSObject().put("granted", true))
                } else {
                    endCallPermissionPending = true
                    try { requestPermissionForAlias("endcall", invoke, "onEndCallPermission") }
                    catch (error: Exception) { endCallPermissionPending = false; throw error }
                }
            } catch (ignored: Exception) { failure(invoke, "end_call_permission", "deviceUnavailable") }
        }
    }
    @PermissionCallback
    private fun onEndCallPermission(invoke: Invoke) {
        host.runOnUiThread {
            endCallPermissionPending = false
            invoke.resolve(JSObject().put("granted", ContextCompat.checkSelfPermission(host, AssistantTools.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED))
        }
    }
    @Suppress("DEPRECATION", "NewApi") // Public API 28+ (checked below), not available for emergency calls; no fallback.
    @Command
    fun endCall(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && enabled.get() && foreground() && !busy.get() && !voice.busy && !endCallPermissionPending && directPermission == null && !termuxPermissionPending)
                if (ContextCompat.checkSelfPermission(host, AssistantTools.ANSWER_PHONE_CALLS) != PackageManager.PERMISSION_GRANTED) {
                    failure(invoke, "end_call", "devicePermissionDenied"); return@runOnUiThread
                }
                val telecom = host.getSystemService(TelecomManager::class.java) ?: error("telecom unavailable")
                log("end_call", "approved")
                val ended = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) telecom.endCall() else error("unsupported")
                try { log("end_call", if (ended) "completed" else "not_ended") } catch (ignored: Exception) { /* Do not retry. */ }
                invoke.resolve(JSObject().put("ended", ended))
            } catch (ignored: Exception) { failure(invoke, "end_call", "deviceUnavailable") }
        }
    }
    private fun writeContactsGranted(): Boolean = ContextCompat.checkSelfPermission(host, Manifest.permission.WRITE_CONTACTS) == PackageManager.PERMISSION_GRANTED
    @Command
    fun requestContactsWritePermission(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(enabled.get() && foreground() && !busy.get() && !voice.busy && !endCallPermissionPending && directPermission == null && !termuxPermissionPending)
                if (writeContactsGranted()) invoke.resolve(JSObject().put("granted", true))
                else {
                    endCallPermissionPending = true // Shared "permission dialog open" guard for every other command.
                    try { requestPermissionForAlias("contactswrite", invoke, "onContactsWritePermission") }
                    catch (error: Exception) { endCallPermissionPending = false; throw error }
                }
            } catch (ignored: Exception) { failure(invoke, "contacts_write_permission", "deviceUnavailable") }
        }
    }
    @PermissionCallback
    private fun onContactsWritePermission(invoke: Invoke) {
        host.runOnUiThread {
            endCallPermissionPending = false
            invoke.resolve(JSObject().put("granted", writeContactsGranted()))
        }
    }
    private data class ContactRow(val contactId: Long, val rawId: Long, val dataId: Long, val name: String, val number: String)
    /** Resolves exactly one contact with exactly one phone row whose name matches what the user reviewed. */
    private fun resolveContact(query: String, expectedName: String, expectedNumber: String): ContactRow {
        val rows = mutableListOf<ContactRow>()
        val uri = Uri.withAppendedPath(Phone.CONTENT_FILTER_URI, Uri.encode(DevicePolicy.query(query)))
        val columns = arrayOf(Phone.CONTACT_ID, Phone.RAW_CONTACT_ID, Phone._ID, Phone.DISPLAY_NAME, Phone.NUMBER)
        host.contentResolver.query(uri, columns, null, null, null)?.use {
            while (rows.size < 50 && it.moveToNext()) rows.add(ContactRow(it.getLong(0), it.getLong(1), it.getLong(2), it.getString(3) ?: "", it.getString(4) ?: ""))
        } ?: error("contacts unavailable")
        val contacts = rows.map { it.contactId }.toSet()
        check(contacts.size == 1 && rows.size == 1 && rows[0].name == expectedName)
        check(try { DevicePolicy.dialNumber(rows[0].number) == DevicePolicy.dialNumber(expectedNumber) } catch (ignored: IllegalArgumentException) { false })
        return rows[0]
    }
    /** Main-thread gate shared by the contact mutations; the work itself runs on the single worker. */
    private fun contactMutation(invoke: Invoke, action: String, work: (DeviceArgs) -> JSObject) {
        host.runOnUiThread {
            if (!enabled.get() || !foreground() || voice.busy || directPermission != null || termuxPermissionPending || endCallPermissionPending || !busy.compareAndSet(false, true)) {
                failure(invoke, action, "deviceUnavailable"); return@runOnUiThread
            }
            val epoch = generation.get()
            try {
                val args = invoke.parseArgs(DeviceArgs::class.java)
                if (!granted() || !writeContactsGranted()) { busy.set(false); failure(invoke, action, "devicePermissionDenied"); return@runOnUiThread }
                log(action, "approved")
                worker.execute {
                    try {
                        check(active(epoch) && granted() && writeContactsGranted())
                        val result = work(args)
                        log(action, "completed")
                        invoke.resolve(result)
                    } catch (ignored: Exception) { failure(invoke, action, "deviceUnavailable") }
                    finally { busy.set(false) }
                }
            } catch (ignored: Exception) { busy.set(false); failure(invoke, action, "deviceUnavailable") }
        }
    }
    @Command
    fun updateContact(invoke: Invoke) = contactMutation(invoke, "contact_update") { args ->
        val newName = DevicePolicy.directTarget(args.name, args.number)
        val row = resolveContact(args.query, args.expectedName, args.expectedNumber)
        val operations = arrayListOf(
            ContentProviderOperation.newUpdate(ContactsContract.Data.CONTENT_URI)
                .withSelection("${ContactsContract.Data._ID}=? AND ${ContactsContract.Data.MIMETYPE}=?", arrayOf(row.dataId.toString(), Phone.CONTENT_ITEM_TYPE))
                .withValue(Phone.NUMBER, newName.number).build(),
            ContentProviderOperation.newUpdate(ContactsContract.Data.CONTENT_URI)
                .withSelection("${ContactsContract.Data.RAW_CONTACT_ID}=? AND ${ContactsContract.Data.MIMETYPE}=?", arrayOf(row.rawId.toString(), ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE))
                .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, newName.name).build())
        val results = host.contentResolver.applyBatch(ContactsContract.AUTHORITY, operations)
        check(results.size == 2 && (results[0].count ?: 0) == 1 && (results[1].count ?: 0) >= 1)
        // Verify the stored number; do not report success from the batch result alone.
        val stored = host.contentResolver.query(ContactsContract.Data.CONTENT_URI, arrayOf(Phone.NUMBER), "${ContactsContract.Data._ID}=?", arrayOf(row.dataId.toString()), null)?.use { if (it.moveToFirst()) it.getString(0) else null }
        check(stored != null && DevicePolicy.dialNumber(stored) == newName.number)
        JSObject().put("ok", true)
    }
    @Command
    fun deleteContact(invoke: Invoke) = contactMutation(invoke, "contact_delete") { args ->
        val row = resolveContact(args.query, args.expectedName, args.expectedNumber)
        val removed = host.contentResolver.delete(ContentUris.withAppendedId(ContactsContract.Contacts.CONTENT_URI, row.contactId), null, null)
        check(removed >= 1)
        val remaining = host.contentResolver.query(ContentUris.withAppendedId(ContactsContract.Contacts.CONTENT_URI, row.contactId), arrayOf(ContactsContract.Contacts._ID), null, null, null)?.use { it.count } ?: 0
        check(remaining == 0)
        JSObject().put("ok", true)
    }
    /** Launcher apps only (manifest <queries> launcher intent); metadata stays local. */
    @Command
    fun appLookup(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(enabled.get() && foreground() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
                val needle = DevicePolicy.query(invoke.parseArgs(DeviceArgs::class.java).query).lowercase()
                val pm = host.packageManager
                val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                val apps = pm.queryIntentActivities(launcher, 0).filter { it.activityInfo.packageName != host.packageName }
                    .map { it.loadLabel(pm).toString().take(120) to it.activityInfo.packageName }.distinct()
                val exact = apps.filter { it.first.lowercase() == needle }
                val chosen = (if (exact.isNotEmpty()) exact else apps.filter { it.first.lowercase().contains(needle) }).take(10)
                val items = JSONArray(); chosen.forEach { items.put(JSONObject().put("name", it.first).put("package", it.second)) }
                log("app_lookup", "completed")
                invoke.resolve(JSObject().put("items", items))
            } catch (ignored: Exception) { failure(invoke, "app_lookup", "deviceUnavailable") }
        }
    }
    @Command
    fun openApp(invoke: Invoke) {
        host.runOnUiThread {
            try {
                check(enabled.get() && foreground() && !busy.get() && !voice.busy && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
                val target = invoke.parseArgs(DeviceArgs::class.java).packageName
                check(target.matches(Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")) && target != host.packageName)
                val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(target)
                val activity = host.packageManager.queryIntentActivities(launcher, 0).firstOrNull()?.activityInfo ?: error("not launchable")
                log("app_open", "approved")
                host.startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(ComponentName(activity.packageName, activity.name)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                invoke.resolve(JSObject())
            } catch (ignored: Exception) { failure(invoke, "app_open", "deviceUnavailable") }
        }
    }
    @Command
    fun organizerChoose(invoke: Invoke) {
        host.runOnUiThread {
            if (!enabled.get() || !foreground() || voice.busy || directPermission != null || termuxPermissionPending || endCallPermissionPending || !busy.compareAndSet(false, true)) {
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
    fun organizerStatus(invoke: Invoke) = organizerRun(invoke, "organizer_status") { _, _ -> if (allFiles.granted()) allFiles.status() else organizer.status() }
    @Command
    fun organizerList(invoke: Invoke) = organizerRun(invoke, "organizer_list") { _, _ -> invoke.parseArgs(DeviceArgs::class.java).path.let { if (allFiles.granted()) allFiles.list(it) else organizer.list(it) } }
    @Command
    fun organizerPrepare(invoke: Invoke) = organizerRun(invoke, "organizer_plan") { epoch, _ ->
        val args = invoke.parseArgs(DeviceArgs::class.java)
        check(!args.undo || !args.sort)
        val destination = if (args.sort) OrganizerPolicy.sortDestination(args.source) else args.destination
        if (allFiles.granted()) allFiles.prepare(args.source, destination) else organizer.prepare(args.source, destination, args.undo, epoch, SystemClock.elapsedRealtime())
    }
    @Command
    fun organizerApply(invoke: Invoke) = organizerRun(invoke, "organizer_apply") { epoch, allowed ->
        invoke.parseArgs(DeviceArgs::class.java).ticket.let { if (allFiles.granted()) allFiles.apply(it, allowed) else organizer.apply(it, epoch, SystemClock.elapsedRealtime(), System.currentTimeMillis(), allowed) }
    }
    @Command
    fun organizerAcknowledge(invoke: Invoke) = organizerRun(invoke, "organizer_recovery_ack") { _, _ -> organizer.acknowledge() }
    @Command
    fun organizerCancel(invoke: Invoke) {
        organizerEpoch.incrementAndGet()
        worker.execute {
            try { allFiles.cancel(); val result = organizer.cancel(); log("organizer_plan", "cancelled"); invoke.resolve(result) }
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
            if (!enabled.get() || !foreground() || voice.busy || directPermission != null || termuxPermissionPending || endCallPermissionPending || !busy.compareAndSet(false, true)) {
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
                // Nothing in the typed script: retry with Persian/English equivalents.
                if (result.length() == 0) AssistantTools.find(host, query).take(30).forEach { contact ->
                    contact.numbers.forEach { number -> if (result.length() < 30) result.put(JSONObject().put("name", contact.name.take(120)).put("number", number)) }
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
                check(enabled.get() && foreground() && !voice.busy && !busy.get() && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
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
                check(enabled.get() && foreground() && !busy.get() && voicePermissionId == null && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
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
                check(enabled.get() && foreground() && !busy.get() && voicePermissionId == null && directPermission == null && !termuxPermissionPending && !endCallPermissionPending)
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

    // ---- Assistant: continuous voice session, contacts, calls and SMS. No foreground/enabled gate by design. ----
    private val assistantPool = Executors.newCachedThreadPool()
    private var afterPermission: ((Invoke) -> Unit)? = null
    private var requiredAfterPermission: List<String> = emptyList()
    private fun aliasGranted(alias: String): Boolean = when (alias) {
        "microphone" -> microphoneGranted()
        "contacts" -> granted()
        "phone" -> phoneGranted()
        "sms" -> ContextCompat.checkSelfPermission(host, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
        "endcall" -> ContextCompat.checkSelfPermission(host, AssistantTools.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED
        "contactswrite" -> ContextCompat.checkSelfPermission(host, Manifest.permission.WRITE_CONTACTS) == PackageManager.PERMISSION_GRANTED
        "storage" -> allFiles.granted()
        "notifications" -> Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(host, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        else -> false
    }
    /** Asks for whatever is missing in `ask`, then runs `next` if everything in `need` is granted. */
    private fun withPermissions(invoke: Invoke, ask: List<String>, need: List<String>, action: String, next: (Invoke) -> Unit) {
        val missing = ask.filter { !aliasGranted(it) }
        if (missing.isEmpty()) { next(invoke); return }
        afterPermission = next
        requiredAfterPermission = need
        try { requestPermissionForAliases(missing.toTypedArray(), invoke, "onAssistantPermission") }
        catch (error: Exception) { afterPermission = null; failure(invoke, action, "devicePermissionDenied") }
    }
    @PermissionCallback
    private fun onAssistantPermission(invoke: Invoke) {
        host.runOnUiThread {
            val next = afterPermission; afterPermission = null
            if (next == null || requiredAfterPermission.any { !aliasGranted(it) }) failure(invoke, "assistant_permission", "devicePermissionDenied")
            else next(invoke)
        }
    }
    private fun toolError(error: Exception): String = when {
        error is SecurityException -> "devicePermissionDenied"
        error.message == "devicePermissionDenied" || error.message == "deviceInvalidNumber" -> error.message!!
        else -> "deviceUnavailable"
    }
    @Command
    fun assistantStart(invoke: Invoke) {
        host.runOnUiThread {
            try {
                val language = VoicePolicy.language(invoke.parseArgs(DeviceArgs::class.java).language)
                withPermissions(invoke, listOf("microphone", "contacts", "phone", "sms", "notifications"), listOf("microphone"), "assistant_start") {
                    try {
                        if (!AssistantService.running) AssistantService.start(host, language) else AssistantService.listenNow()
                        log("assistant_voice", "started")
                        it.resolve(JSObject().put("running", true))
                    } catch (ignored: Exception) { failure(it, "assistant_voice", "voiceUnavailable") }
                }
            } catch (ignored: Exception) { failure(invoke, "assistant_start", "voiceUnavailable") }
        }
    }
    /** Long poll: one event (transcript / state / stopped) or an idle tick after 25 seconds. */
    @Command
    fun assistantNext(invoke: Invoke) {
        assistantPool.execute {
            try {
                val event = AssistantService.events.poll(25, TimeUnit.SECONDS)
                invoke.resolve(if (event != null) JSObject(event.toString()) else JSObject().put("type", "idle"))
            } catch (ignored: Exception) { invoke.reject("voiceUnavailable") }
        }
    }
    @Command
    fun assistantSpeak(invoke: Invoke) {
        try { AssistantService.speak(invoke.parseArgs(DeviceArgs::class.java).text); invoke.resolve(JSObject()) }
        catch (ignored: Exception) { invoke.reject("voiceUnavailable") }
    }
    /** Long poll for requests typed or spoken in the quick-settings overlay (prompt / voice / voice_stop). */
    @Command
    fun overlayNext(invoke: Invoke) {
        assistantPool.execute {
            try {
                val event = OverlayBridge.events.poll(25, TimeUnit.SECONDS)
                invoke.resolve(if (event != null) JSObject(event.toString()) else JSObject().put("type", "idle"))
            } catch (ignored: Exception) { invoke.reject("deviceUnavailable") }
        }
    }
    @Command
    fun overlayReply(invoke: Invoke) {
        try { OverlayBridge.reply(invoke.parseArgs(DeviceArgs::class.java).text); invoke.resolve(JSObject()) }
        catch (ignored: Exception) { invoke.reject("deviceUnavailable") }
    }
    /** Android 13+ shows a system prompt to add the tile; older versions add it from the quick-settings editor. */
    @Command
    fun overlayAddTile(invoke: Invoke) {
        host.runOnUiThread {
            try {
                if (android.os.Build.VERSION.SDK_INT >= 33) {
                    host.getSystemService(android.app.StatusBarManager::class.java).requestAddTileService(
                        android.content.ComponentName(host, AssistantTile::class.java), "Assis",
                        android.graphics.drawable.Icon.createWithResource(host, host.applicationInfo.icon), host.mainExecutor) { }
                }
                invoke.resolve(JSObject().put("supported", android.os.Build.VERSION.SDK_INT >= 33))
            } catch (ignored: Exception) { invoke.reject("deviceUnavailable") }
        }
    }
    @Command
    fun assistantStop(invoke: Invoke) {
        AssistantService.stop(host)
        try { log("assistant_voice", "stopped") } catch (ignored: Exception) { /* Stopping takes priority. */ }
        invoke.resolve(JSObject())
    }
    @Command
    fun contactsFind(invoke: Invoke) {
        host.runOnUiThread {
            withPermissions(invoke, listOf("contacts"), listOf("contacts"), "contacts_find") { call ->
                val query = call.parseArgs(DeviceArgs::class.java).query
                assistantPool.execute {
                    try {
                        val items = AssistantTools.find(host, query)
                        log("contacts_find", "completed")
                        call.resolve(JSObject().put("items", AssistantTools.toJson(items)))
                    } catch (error: Exception) { failure(call, "contacts_find", toolError(error)) }
                }
            }
        }
    }
    @Command
    fun assistantCall(invoke: Invoke) {
        host.runOnUiThread {
            withPermissions(invoke, listOf("phone"), listOf("phone"), "assistant_call") { call ->
                try {
                    AssistantTools.call(host, call.parseArgs(DeviceArgs::class.java).number)
                    try { log("assistant_call", "placed") } catch (ignored: Exception) { /* Never retry a dispatched call. */ }
                    call.resolve(JSObject())
                } catch (error: Exception) { failure(call, "assistant_call", toolError(error)) }
            }
        }
    }
    @Command
    fun assistantSms(invoke: Invoke) {
        host.runOnUiThread {
            withPermissions(invoke, listOf("sms"), listOf("sms"), "assistant_sms") { call ->
                try {
                    val args = call.parseArgs(DeviceArgs::class.java)
                    AssistantTools.sms(host, args.number, args.text)
                    try { log("assistant_sms", "sent") } catch (ignored: Exception) { /* Never retry a sent message. */ }
                    call.resolve(JSObject())
                } catch (error: Exception) { failure(call, "assistant_sms", toolError(error)) }
            }
        }
    }
    @Command
    fun assistantEndCall(invoke: Invoke) {
        host.runOnUiThread {
            withPermissions(invoke, listOf("endcall"), listOf("endcall"), "assistant_end_call") { call ->
                try {
                    val ended = AssistantTools.endCall(host)
                    try { log("assistant_end_call", if (ended) "completed" else "not_ended") } catch (ignored: Exception) { /* Do not retry. */ }
                    call.resolve(JSObject().put("ended", ended))
                } catch (error: Exception) { failure(call, "assistant_end_call", toolError(error)) }
            }
        }
    }
}
