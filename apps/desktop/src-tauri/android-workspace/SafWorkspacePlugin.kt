package com.forgeai.app

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.util.AtomicFile
import android.system.Os
import android.system.OsConstants
import java.io.FileDescriptor
import java.io.ByteArrayInputStream
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import org.json.JSONArray
import org.json.JSONObject

@InvokeArg
class SafArgs {
    var rootToken: String = ""
    var path: String = "."
    var start: Int = 1
    var count: Int = 100
    var max: Int = 100
    var knownHash: String? = null
    var needle: String = ""
}

@InvokeArg
class SafAuditArgs {
    var tool: String = ""
    var status: String = ""
    var actionHash: String? = null
}

@InvokeArg
class SafCopyArgs {
    var rootToken: String = ""
    var path: String = ""
    var beforeHash: String = ""
    var afterHash: String = ""
    var text: String = ""
    var ticket: String = ""
    var overwriteOriginal: Boolean = false
}

/** Scoped source browser, copy export, and explicitly selected local document overwrite. */
@TauriPlugin
class SafWorkspacePlugin(private val host: Activity) : Plugin(host) {
    private val worker = Executors.newSingleThreadExecutor()
    private val resolver: ContentResolver get() = host.contentResolver
    private val selected = AtomicFile(File(host.noBackupFilesDir, "workspace-tree-v1"))
    private val audit = File(host.noBackupFilesDir, "workspace-read-audit.jsonl")
    private class Failure(val code: String) : Exception()
    private data class Selection(val uri: Uri, val token: String)
    private data class Entry(val id: String, val name: String, val folder: Boolean, val virtual: Boolean)
    private data class ChildRows(val entries: List<Entry>, val omitted: Boolean)
    private data class SelectedRoot(val selection: Selection, val entry: Entry)
    private data class TextVersion(val text: String, val hash: String, val totalLines: Int)
    private data class CopySource(val authority: String, val id: String, val name: String, val text: String)
    private data class CopyTarget(val uri: Uri, val id: String, val name: String)
    private data class CopyPlan(val ticket: String, val rootToken: String, val path: String,
        val sourceAuthority: String, val sourceId: String, val beforeHash: String, val afterHash: String,
        val text: String, val createdAt: Long, val epoch: Long, val target: CopyTarget? = null, val original: Boolean = false)
    private data class Recovery(val authority: String, val id: String, val text: String, val hash: String)
    private val recoveryDir = File(host.noBackupFilesDir, "workspace-recovery-v1")
    private var copyPlan: CopyPlan? = null // worker thread only
    private var copyPickerTicket: String? = null // worker thread only; do not reuse before callback
    private val copyEpoch = AtomicLong(0)
    private val fileCache = SafVersionCache<TextVersion>(1024 * 1024, 16)
    private val directoryCache = SafVersionCache<List<Entry>>(512 * 1024, 16)
    private fun clearCaches() { fileCache.clear(); directoryCache.clear() }
    private val columns = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_FLAGS)

    private fun present(): Boolean = selected.baseFile.exists() || File(selected.baseFile.path + ".bak").exists()
    private fun saved(): Selection? {
        if (!present()) return null
        val data = selected.readFully()
        require(data.size <= 16384)
        val stored = JSONObject(data.toString(Charsets.UTF_8))
        val token = stored.getString("token")
        require(UUID.fromString(token).toString() == token)
        return Selection(Uri.parse(stored.getString("uri")), token)
    }
    private fun save(selection: Selection) {
        val data = JSONObject().put("uri", selection.uri.toString()).put("token", selection.token).toString().toByteArray(Charsets.UTF_8)
        require(data.size <= 16384)
        val stream = selected.startWrite()
        try { stream.write(data); selected.finishWrite(stream) }
        catch (error: Exception) { selected.failWrite(stream); throw error }
    }
    private fun validate(tree: Uri): String {
        if (tree.scheme != ContentResolver.SCHEME_CONTENT || tree.authority.isNullOrEmpty() || !DocumentsContract.isTreeUri(tree)) throw Failure("safUnavailable")
        if (resolver.persistedUriPermissions.none { it.uri == tree && it.isReadPermission }) throw Failure("safPermissionLost")
        return DocumentsContract.getTreeDocumentId(tree)
    }
    private fun entry(tree: Uri, id: String): Entry {
        val uri = DocumentsContract.buildDocumentUriUsingTree(tree, id)
        return resolver.query(uri, columns, null, null, null)?.use { cursor ->
            if (!cursor.moveToFirst()) throw Failure("safUnavailable")
            val actualId = cursor.getString(0) ?: throw Failure("safUnavailable")
            val name = cursor.getString(1) ?: throw Failure("safUnavailable")
            val result = Entry(actualId, name, cursor.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR,
                (cursor.getInt(3) and DocumentsContract.Document.FLAG_VIRTUAL_DOCUMENT) != 0)
            if (result.id != id || cursor.moveToNext()) throw Failure("safUnavailable")
            result
        } ?: throw Failure("safUnavailable")
    }
    private fun hash(value: String): String = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    private fun state(selection: Selection, entry: Entry) = JSObject().apply { put("name", entry.name.take(1024)); put("token", selection.token) }
    private fun root(expected: String? = null): SelectedRoot {
        val selection = saved() ?: throw Failure("safPermissionLost")
        if (expected != null && expected != selection.token) throw Failure("safPermissionLost")
        val tree = selection.uri
        val root = entry(tree, validate(tree))
        if (!root.folder || root.virtual) throw Failure("safUnavailable")
        return SelectedRoot(selection, root)
    }
    private fun children(tree: Uri, parent: Entry): ChildRows {
        if (!parent.folder || parent.virtual) throw Failure("safUnavailable")
        val uri = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parent.id)
        return resolver.query(uri, columns, null, null, null)?.use { cursor ->
            val rows = mutableListOf<Entry>()
            var scanned = 0
            while (cursor.moveToNext()) {
                if (++scanned > SafPolicy.MAX_DIRECTORY) throw Failure("safDirectoryLimit")
                val name = cursor.getString(1) ?: continue
                if (SafPolicy.validName(name)) {
                    val id = cursor.getString(0) ?: throw Failure("safUnavailable")
                    if (id.isEmpty() || id.length > 2048) throw Failure("safUnavailable")
                    rows.add(Entry(id, name, cursor.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR,
                        (cursor.getInt(3) and DocumentsContract.Document.FLAG_VIRTUAL_DOCUMENT) != 0))
                }
            }
            ChildRows(rows, scanned != rows.size)
        } ?: throw Failure("safUnavailable")
    }
    private fun resolve(tree: Uri, root: Entry, path: String, rootAllowed: Boolean): Entry {
        var current = root
        val ancestors = mutableSetOf(root.id)
        for (part in SafPolicy.segments(path, rootAllowed)) {
            // Names must resolve uniquely in the actual parent query. Tree-scoped URIs
            // also cause Android's DocumentsProvider to enforce descendant membership.
            val matches = children(tree, current).entries.filter { it.name == part }
            if (matches.size != 1) throw Failure("safUnavailable")
            current = matches.single()
            if (!ancestors.add(current.id)) throw Failure("safUnavailable")
        }
        validate(tree)
        return entry(tree, current.id).also { if (it.name != current.name || it.folder != current.folder || it.virtual != current.virtual) throw Failure("safUnavailable") }
    }
    private fun log(action: String, path: String, outcome: String) {
        // Bounded private audit metadata, no file contents or untrusted display names.
        val pathHash = hash(path)
        val row = JSONObject().put("time", System.currentTimeMillis()).put("action", action)
            .put("pathHash", pathHash).put("outcome", outcome).toString() + "\n"
        if (audit.length() + row.toByteArray(Charsets.UTF_8).size > 512 * 1024) {
            val previous = File(audit.parentFile, "workspace-read-audit.previous.jsonl")
            if (previous.exists() && !previous.delete()) throw Failure("safUnavailable")
            if (!audit.renameTo(previous)) throw Failure("safUnavailable")
        }
        audit.appendText(row, Charsets.UTF_8)
    }
    private fun run(invoke: Invoke, action: String, path: String = ".", task: () -> JSObject) {
        worker.execute {
            try {
                log(action, path, "started")
                val result = task()
                log(action, path, "completed")
                invoke.resolve(result)
            } catch (error: Exception) {
                val code = when (error) {
                    is Failure -> error.code
                    is SecurityException -> "safPermissionLost"
                    is IllegalArgumentException -> if (error.message in setOf("safFileLimit", "safCopyChanged")) error.message ?: "safUnavailable" else "safUnavailable"
                    else -> "safUnavailable"
                }
                if (code == "safPermissionLost") clearCaches()
                try { log(action, path, code) } catch (ignored: Exception) { /* Original failure remains visible. */ }
                invoke.reject(code)
            }
        }
    }
    private fun release(uri: Uri) {
        if (resolver.persistedUriPermissions.any { it.uri == uri && it.isReadPermission }) {
            resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }
    @Command
    fun choose(invoke: Invoke) {
        copyEpoch.incrementAndGet()
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        try { startActivityForResult(invoke, intent, "onTreeResult") }
        catch (error: Exception) { run(invoke, "choose") { throw error } }
    }
    @ActivityCallback
    private fun onTreeResult(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            run(invoke, "choose") { throw Failure("safCancelled") }; return
        }
        run(invoke, "choose") {
            if (uri.scheme != ContentResolver.SCHEME_CONTENT || !DocumentsContract.isTreeUri(uri) || ((result.data?.flags ?: 0) and Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) throw Failure("safUnavailable")
            val old = try { saved() } catch (ignored: Exception) { null }
            val selection = Selection(uri, UUID.randomUUID().toString())
            val hadGrant = resolver.persistedUriPermissions.any { it.uri == uri && it.isReadPermission }
            resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            val root = try {
                val candidate = entry(uri, validate(uri))
                if (!candidate.folder || candidate.virtual) throw Failure("safUnavailable")
                save(selection)
                copyPlan = null
                clearCaches()
                candidate
            } catch (error: Exception) {
                if (!hadGrant) release(uri)
                throw error
            }
            // If release fails, the new root remains selected; stale UI tokens cannot
            // read it. An explicit status refresh or re-selection is required.
            if (old != null && old.uri != uri) release(old.uri)
            state(selection, root)
        }
    }
    @Command
    fun status(invoke: Invoke) = run(invoke, "status") {
        if (saved() == null) JSObject().apply { put("name", JSONObject.NULL); put("token", JSONObject.NULL) }
        else root().let { (selection, entry) -> state(selection, entry) }
    }
    @Command
    fun clear(invoke: Invoke) {
        copyEpoch.incrementAndGet()
        // Revocation must remain possible if the audit file is full or corrupt.
        worker.execute {
            try {
                val old = try { saved() } catch (ignored: Exception) { null }
                selected.delete()
                copyPlan = null
                clearCaches()
                if (present()) throw Failure("safUnavailable")
                if (old != null) release(old.uri)
                try { log("clear", ".", "completed") } catch (ignored: Exception) { /* Access is already disabled. */ }
                invoke.resolve(JSObject())
            } catch (ignored: Exception) { invoke.reject("safUnavailable") }
        }
    }
    @Command
    fun list(invoke: Invoke) {
        val args = invoke.parseArgs(SafArgs::class.java)
        run(invoke, "list", args.path) {
            require(args.max in 1..SafPolicy.MAX_LIST)
            val (selection, root) = root(args.rootToken)
            val tree = selection.uri
            val rows = children(tree, resolve(tree, root, args.path, true))
            val key = "${selection.token}:${args.path}"
            // Hash actual provider rows, not just the directory path or timestamp.
            val versionData = JSONArray().put(rows.omitted)
            rows.entries.forEach { versionData.put(JSONArray().put(it.id).put(it.name).put(it.folder).put(it.virtual)) }
            val version = hash(versionData.toString())
            val unique = directoryCache.get(key, version) ?: rows.entries.groupBy { it.name }.values
                .filter { it.size == 1 }.map { it.single() }.filterNot { it.virtual }
                .sortedWith(compareByDescending<Entry> { it.folder }.thenBy { it.name }).also { entries ->
                    directoryCache.set(key, version, entries, entries.sumOf { 128 + 2 * (it.id.length + it.name.length) })
                }
            val items = JSONArray()
            for (item in unique.take(args.max)) items.put(JSONObject().put("name", item.name).put("folder", item.folder))
            JSObject().apply { put("items", items); put("truncated", rows.omitted || rows.entries.size != unique.size || unique.size > args.max) }
        }
    }
    private fun text(path: String, expectedRoot: String): TextVersion {
        val (selection, root) = root(expectedRoot)
        val tree = selection.uri
        val target = resolve(tree, root, path, false)
        if (target.folder || target.virtual) throw Failure("safUnavailable")
        val uri = DocumentsContract.buildDocumentUriUsingTree(tree, target.id)
        val content = resolver.openInputStream(uri)?.use(SafPolicy::boundedText) ?: throw Failure("safUnavailable")
        val version = hash(content)
        val key = "${selection.token}:$path"
        return fileCache.get(key, version) ?: TextVersion(content, version, content.lineSequence().count()).also {
            fileCache.set(key, version, it, 2 * content.length + 128)
        }
    }
    @Command
    fun read(invoke: Invoke) {
        val args = invoke.parseArgs(SafArgs::class.java)
        run(invoke, "read", args.path) {
            require(args.start in 1..SafPolicy.MAX_BYTES && args.count in 1..200)
            require(args.knownHash == null || args.knownHash?.matches(Regex("[a-f0-9]{64}")) == true)
            val content = text(args.path, args.rootToken)
            val digest = content.hash
            JSObject().apply {
                put("hash", digest)
                put("start", args.start)
                put("totalLines", content.totalLines)
                put("unchanged", digest == args.knownHash)
                if (digest != args.knownHash) {
                    val lines = JSONArray()
                    SafPolicy.range(content.text, args.start, args.count).forEach { lines.put(it) }
                    put("lines", lines)
                }
            }
        }
    }
    @Command
    fun search(invoke: Invoke) {
        val args = invoke.parseArgs(SafArgs::class.java)
        run(invoke, "search", args.path) {
            val matches = JSONArray()
            SafPolicy.search(text(args.path, args.rootToken).text, args.needle, args.max).forEach { match -> matches.put(JSONObject().put("line", match.line).put("text", match.text)) }
            JSObject().apply { put("matches", matches) }
        }
    }
    private fun copySource(path: String, token: String): CopySource {
        val (selection, root) = root(token)
        val tree = selection.uri
        val item = resolve(tree, root, path, false)
        if (item.folder || item.virtual) throw Failure("safUnavailable")
        val uri = DocumentsContract.buildDocumentUriUsingTree(tree, item.id)
        val content = resolver.openInputStream(uri)?.use(SafEditPolicy::read) ?: throw Failure("safUnavailable")
        val again = resolve(tree, root, path, false)
        if (again != item) throw Failure("safCopyChanged")
        return CopySource(tree.authority ?: throw Failure("safUnavailable"), item.id, item.name, content)
    }
    @Command
    fun editSnapshot(invoke: Invoke) {
        val args = invoke.parseArgs(SafArgs::class.java)
        run(invoke, "edit_snapshot", args.path) {
            val source = copySource(args.path, args.rootToken)
            JSObject().apply { put("text", source.text); put("hash", SafEditPolicy.hash(source.text)) }
        }
    }
    private fun copyActive(plan: CopyPlan): Boolean = copyEpoch.get() == plan.epoch &&
        SafEditPolicy.live(plan.createdAt, SystemClock.elapsedRealtime()) && !host.isFinishing && !host.isDestroyed
    private fun foregroundCopy(plan: CopyPlan): Boolean {
        if (!copyActive(plan)) return false
        val task = FutureTask<Boolean> { copyActive(plan) && host.hasWindowFocus() }
        host.runOnUiThread(task)
        return task.get(5, TimeUnit.SECONDS)
    }
    private fun verifyCopySource(plan: CopyPlan) {
        val source = copySource(plan.path, plan.rootToken)
        if (source.authority != plan.sourceAuthority || source.id != plan.sourceId) throw Failure("safCopyChanged")
        SafEditPolicy.verifiedChange(source.text, plan.beforeHash, plan.text, plan.afterHash)
    }
    private fun copyTarget(uri: Uri, plan: CopyPlan): CopyTarget {
        // Accept only the local platform provider and a single document from the
        // system Create Document picker, never a caller-selected URI or tree.
        if (uri.scheme != ContentResolver.SCHEME_CONTENT || uri.authority != "com.android.externalstorage.documents" ||
            !DocumentsContract.isDocumentUri(host, uri) || DocumentsContract.isTreeUri(uri)) throw Failure("safCopyDestination")
        val id = DocumentsContract.getDocumentId(uri)
        if (id.isEmpty() || id.length > 2048 || (uri.authority == plan.sourceAuthority && id.equals(plan.sourceId, ignoreCase = true))) throw Failure("safCopyDestination")
        val target = resolver.query(uri, columns, null, null, null)?.use { cursor ->
            if (!cursor.moveToFirst()) throw Failure("safCopyDestination")
            val actualId = cursor.getString(0)
            val name = cursor.getString(1) ?: throw Failure("safCopyDestination")
            val mime = cursor.getString(2)
            val flags = cursor.getInt(3)
            if (actualId != id || !SafPolicy.validName(name) || mime == null || mime == DocumentsContract.Document.MIME_TYPE_DIR ||
                (flags and DocumentsContract.Document.FLAG_VIRTUAL_DOCUMENT) != 0 ||
                (flags and DocumentsContract.Document.FLAG_SUPPORTS_WRITE) == 0 || cursor.moveToNext()) throw Failure("safCopyDestination")
            CopyTarget(uri, id, name)
        } ?: throw Failure("safCopyDestination")
        val empty = resolver.openInputStream(uri)?.use { it.read() == -1 } ?: false
        if (!empty) throw Failure("safCopyDestination")
        return target
    }
    // Only the Android system picker can authorize overwriting the exact
    // selected original. No model-supplied URI or writable tree is accepted.
    private fun originalTarget(uri: Uri, plan: CopyPlan): CopyTarget {
        if (uri.scheme != ContentResolver.SCHEME_CONTENT || uri.authority != "com.android.externalstorage.documents" ||
            uri.authority != plan.sourceAuthority || !DocumentsContract.isDocumentUri(host, uri) ||
            DocumentsContract.isTreeUri(uri) || DocumentsContract.getDocumentId(uri) != plan.sourceId) throw Failure("safCopyDestination")
        return resolver.query(uri, columns, null, null, null)?.use { cursor ->
            if (!cursor.moveToFirst()) throw Failure("safCopyDestination")
            val id = cursor.getString(0)
            val name = cursor.getString(1) ?: throw Failure("safCopyDestination")
            val mime = cursor.getString(2)
            val flags = cursor.getInt(3)
            if (id != plan.sourceId || !SafPolicy.validName(name) || mime == null || mime == DocumentsContract.Document.MIME_TYPE_DIR ||
                (flags and DocumentsContract.Document.FLAG_VIRTUAL_DOCUMENT) != 0 ||
                (flags and DocumentsContract.Document.FLAG_SUPPORTS_WRITE) == 0 || cursor.moveToNext()) throw Failure("safCopyDestination")
            CopyTarget(uri, plan.sourceId, name)
        } ?: throw Failure("safCopyDestination")
    }
    private fun recoveryFile(authority: String, id: String): AtomicFile =
        AtomicFile(File(recoveryDir, hash("$authority:$id") + ".json"))
    private fun recoveryPresent(file: AtomicFile): Boolean = file.baseFile.exists() || File(file.baseFile.path + ".bak").exists()
    private fun loadRecovery(authority: String, id: String): Recovery? {
        val file = recoveryFile(authority, id)
        if (!recoveryPresent(file)) return null
        val bytes = file.readFully()
        require(bytes.size <= 262144)
        val data = JSONObject(bytes.toString(Charsets.UTF_8))
        val value = Recovery(data.getString("authority"), data.getString("id"), data.getString("text"), data.getString("hash"))
        require(value.authority == authority && value.id == id && SafEditPolicy.hash(value.text) == value.hash)
        return value
    }
    private fun keepRecovery(authority: String, id: String, text: String, digest: String) {
        if (!recoveryDir.isDirectory && !recoveryDir.mkdirs()) throw Failure("safUnavailable")
        // Never evict another file's recovery checkpoint automatically.
        val entries = recoveryDir.listFiles() ?: throw Failure("safUnavailable")
        if (entries.count { it.name.endsWith(".json") || it.name.endsWith(".bak") || it.name.endsWith(".new") } >= 32) throw Failure("safRecoveryPending")
        val data = JSONObject().put("authority", authority).put("id", id).put("text", text).put("hash", digest)
            .toString().toByteArray(Charsets.UTF_8)
        require(data.size <= 262144)
        val file = recoveryFile(authority, id)
        if (recoveryPresent(file)) throw Failure("safRecoveryPending")
        val stream = file.startWrite()
        try { stream.write(data); stream.fd.sync(); file.finishWrite(stream) }
        catch (error: Exception) { file.failWrite(stream); throw error }
        val checked = loadRecovery(authority, id)
        if (checked?.hash != digest) throw Failure("safUnavailable")
    }
    private fun recoveryIdentity(rootToken: String, path: String): Pair<String, String> {
        val (selection, root) = root(rootToken)
        val target = resolve(selection.uri, root, path, false)
        if (target.folder || target.virtual || selection.uri.authority != "com.android.externalstorage.documents") throw Failure("safUnavailable")
        return (selection.uri.authority ?: throw Failure("safUnavailable")) to target.id
    }
    private fun recoveryForeground(): Boolean {
        val task = FutureTask<Boolean> { !host.isFinishing && !host.isDestroyed && host.hasWindowFocus() }
        host.runOnUiThread(task)
        return task.get(5, TimeUnit.SECONDS)
    }
    @Command
    fun recoverySnapshot(invoke: Invoke) {
        val args = invoke.parseArgs(SafArgs::class.java)
        run(invoke, "recovery_snapshot", args.path) {
            if (!recoveryForeground()) throw Failure("safCancelled")
            val (authority, id) = recoveryIdentity(args.rootToken, args.path)
            val saved = loadRecovery(authority, id)
            if (saved == null) JSObject().apply { put("available", false) }
            else {
                val current = try {
                    val source = copySource(args.path, args.rootToken)
                    if (source.authority == authority && source.id == id) SafEditPolicy.hash(source.text) else null
                } catch (ignored: Exception) { null }
                if (!recoveryForeground()) throw Failure("safCancelled")
                JSObject().apply { put("available", true); put("text", saved.text); put("hash", saved.hash); put("currentHash", current ?: JSONObject.NULL) }
            }
        }
    }
    @Command
    fun discardRecovery(invoke: Invoke) {
        val args = invoke.parseArgs(SafCopyArgs::class.java)
        run(invoke, "recovery_discard", args.path) {
            if (!recoveryForeground()) throw Failure("safCancelled")
            val (authority, id) = recoveryIdentity(args.rootToken, args.path)
            val checkpoint = loadRecovery(authority, id) ?: throw Failure("safCopyChanged")
            if (checkpoint.hash != args.beforeHash || !recoveryForeground()) throw Failure("safCopyChanged")
            val file = recoveryFile(authority, id)
            file.delete()
            if (recoveryPresent(file)) throw Failure("safUnavailable")
            JSObject()
        }
    }
    private fun descriptorText(fd: FileDescriptor): String {
        val stat = Os.fstat(fd)
        if (!OsConstants.S_ISREG(stat.st_mode) || stat.st_nlink != 1L || stat.st_size !in 0L..SafEditPolicy.MAX_BYTES.toLong()) throw Failure("safCopyDestination")
        val bytes = ByteArray(stat.st_size.toInt())
        var offset = 0
        while (offset < bytes.size) {
            val count = Os.pread(fd, bytes, offset, bytes.size - offset, offset.toLong())
            if (count <= 0) throw Failure("safCopyChanged")
            offset += count
        }
        if (Os.pread(fd, ByteArray(1), 0, 1, bytes.size.toLong()) != 0 || Os.fstat(fd).st_size != stat.st_size) throw Failure("safCopyChanged")
        return SafEditPolicy.read(ByteArrayInputStream(bytes))
    }
    private fun writeOriginal(plan: CopyPlan, selectedTarget: CopyTarget): JSObject {
        val target = originalTarget(selectedTarget.uri, plan)
        if (target != selectedTarget || !foregroundCopy(plan)) throw Failure("safCopyChanged")
        val (selection, root) = root(plan.rootToken)
        val source = resolve(selection.uri, root, plan.path, false)
        if (source.id != plan.sourceId || selection.uri.authority != plan.sourceAuthority) throw Failure("safCopyChanged")
        val sourceUri = DocumentsContract.buildDocumentUriUsingTree(selection.uri, source.id)
        val originalStat = resolver.openFileDescriptor(sourceUri, "r")?.use { Os.fstat(it.fileDescriptor) } ?: throw Failure("safCopyDestination")
        val descriptor = resolver.openFileDescriptor(target.uri, "rw") ?: throw Failure("safCopyDestination")
        var attempted = false
        var restoring = false
        try {
            ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { stream ->
                val fd = descriptor.fileDescriptor
                val stat = Os.fstat(fd)
                if (stat.st_dev != originalStat.st_dev || stat.st_ino != originalStat.st_ino) throw Failure("safCopyChanged")
                val lock = stream.channel.tryLock() ?: throw Failure("safCopyChanged")
                try {
                    val before = descriptorText(fd)
                    SafEditPolicy.verifiedChange(before, plan.beforeHash, plan.text, plan.afterHash)
                    val checkpoint = loadRecovery(plan.sourceAuthority, plan.sourceId)
                    restoring = SafEditPolicy.restoringCheckpoint(checkpoint?.text, checkpoint?.hash, plan.text, plan.afterHash)
                    if (!restoring) keepRecovery(plan.sourceAuthority, plan.sourceId, before, plan.beforeHash)
                    log("overwrite_original", target.id, "approved")
                    if (!foregroundCopy(plan) || SafEditPolicy.hash(descriptorText(fd)) != plan.beforeHash) throw Failure("safCopyChanged")
                    val bytes = SafEditPolicy.encode(plan.text)
                    attempted = true
                    var offset = 0
                    while (offset < bytes.size) {
                        val count = Os.pwrite(fd, bytes, offset, bytes.size - offset, offset.toLong())
                        if (count <= 0) throw Failure("safRecoveryFailed")
                        offset += count
                    }
                    Os.ftruncate(fd, bytes.size.toLong())
                    Os.fsync(fd)
                    if (SafEditPolicy.hash(descriptorText(fd)) != plan.afterHash) throw Failure("safRecoveryFailed")
                } finally { lock.release() }
            }
            val checked = copySource(plan.path, plan.rootToken)
            if (checked.authority != plan.sourceAuthority || checked.id != plan.sourceId || SafEditPolicy.hash(checked.text) != plan.afterHash) throw Failure("safRecoveryFailed")
            if (restoring) recoveryFile(plan.sourceAuthority, plan.sourceId).delete()
            return JSObject().apply { put("name", target.name); put("hash", plan.afterHash); put("original", true) }
        } catch (error: Exception) {
            if (attempted) throw Failure("safRecoveryFailed")
            throw error
        } finally { clearCaches() }
    }
    @Command
    fun chooseCopyDestination(invoke: Invoke) {
        val args = invoke.parseArgs(SafCopyArgs::class.java)
        val epoch = copyEpoch.get()
        worker.execute {
            try {
                // A second picker cannot replace an outstanding result. An expired
                // ticket with a returned target can be discarded safely.
                if (copyPickerTicket != null) throw Failure("safUnavailable")
                copyPlan = null
                log("copy_destination", args.path, "requested")
                val source = copySource(args.path, args.rootToken)
                SafEditPolicy.verifiedChange(source.text, args.beforeHash, args.text, args.afterHash)
                val ticket = UUID.randomUUID()
                val plan = CopyPlan(ticket.toString(), args.rootToken, args.path, source.authority, source.id,
                    args.beforeHash, args.afterHash, args.text, SystemClock.elapsedRealtime(), epoch, original = args.overwriteOriginal)
                if (!foregroundCopy(plan)) throw Failure("safCancelled")
                if (plan.original && source.authority != "com.android.externalstorage.documents") throw Failure("safCopyDestination")
                val intent = Intent(if (plan.original) Intent.ACTION_OPEN_DOCUMENT else Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType(if (plan.original) "*/*" else "application/octet-stream")
                    .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                if (!plan.original) intent.putExtra(Intent.EXTRA_TITLE, SafEditPolicy.suggestedName(source.name, ticket))
                copyPlan = plan
                copyPickerTicket = plan.ticket
                host.runOnUiThread {
                    try {
                        if (!copyActive(plan) || !host.hasWindowFocus()) throw Failure("safCancelled")
                        startActivityForResult(invoke, intent, "onCopyDestination")
                    } catch (error: Exception) {
                        worker.execute {
                            if (copyPlan?.ticket == plan.ticket) copyPlan = null
                            if (copyPickerTicket == plan.ticket) copyPickerTicket = null
                            try { log("copy_destination", args.path, "failed") } catch (ignored: Exception) { /* Original failure remains visible. */ }
                            invoke.reject(if (error is Failure) error.code else "safUnavailable")
                        }
                    }
                }
            } catch (error: Exception) {
                try { log("copy_destination", args.path, "failed") } catch (ignored: Exception) { /* Preserve original failure. */ }
                invoke.reject(when (error) {
                    is Failure -> error.code
                    is SecurityException -> "safPermissionLost"
                    is IllegalArgumentException -> if (error.message == "safCopyChanged") "safCopyChanged" else "safUnavailable"
                    else -> "safUnavailable"
                })
            }
        }
    }
    @ActivityCallback
    private fun onCopyDestination(invoke: Invoke, result: ActivityResult) {
        worker.execute {
            val plan = copyPlan
            val pickerTicket = copyPickerTicket
            copyPickerTicket = null
            copyPlan = null // every callback consumes the pending picker
            try {
                val uri = result.data?.data
                if (result.resultCode != Activity.RESULT_OK || uri == null || plan == null || pickerTicket != plan.ticket || plan.target != null || !copyActive(plan)) throw Failure("safCancelled")
                val grants = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                if ((result.data?.flags ?: 0) and grants != grants) throw Failure("safCopyDestination")
                verifyCopySource(plan)
                val target = if (plan.original) originalTarget(uri, plan) else copyTarget(uri, plan)
                // No data is written in the picker callback. The UI displays the
                // returned destination and requests a separate foreground approval.
                log("copy_destination", target.id, "completed")
                copyPlan = plan.copy(target = target, createdAt = SystemClock.elapsedRealtime())
                invoke.resolve(JSObject().apply { put("ticket", plan.ticket); put("name", target.name); put("location", target.id); put("hash", plan.afterHash); put("original", plan.original) })
            } catch (error: Exception) {
                try { log("copy_destination", plan?.path ?: ".", "failed") } catch (ignored: Exception) { /* Preserve original failure. */ }
                invoke.reject(when (error) {
                    is Failure -> error.code
                    is SecurityException -> "safPermissionLost"
                    is IllegalArgumentException -> if (error.message == "safCopyChanged") "safCopyChanged" else "safCopyDestination"
                    else -> "safCopyDestination"
                })
            }
        }
    }
    @Command
    fun commitCopy(invoke: Invoke) {
        val args = invoke.parseArgs(SafCopyArgs::class.java)
        run(invoke, "export_copy") {
            val plan = copyPlan ?: throw Failure("safCancelled")
            val selectedTarget = plan.target ?: throw Failure("safCancelled")
            copyPlan = null // single use, including a failed or stale approval
            if (args.ticket != plan.ticket || !foregroundCopy(plan)) throw Failure("safCancelled")
            verifyCopySource(plan)
            if (plan.original) return@run writeOriginal(plan, selectedTarget)
            val target = copyTarget(selectedTarget.uri, plan)
            if (target != selectedTarget || !foregroundCopy(plan)) throw Failure("safCopyChanged")
            log("export_copy", target.id, "approved")
            if (!foregroundCopy(plan)) throw Failure("safCancelled")
            val bytes = SafEditPolicy.encode(plan.text)
            // Use a non-truncating, seekable descriptor. The local provider must
            // still report an empty file after opening it; do not overwrite a
            // destination that already received data. This is not a filesystem CAS.
            val descriptor = resolver.openFileDescriptor(target.uri, "rw") ?: throw Failure("safCopyDestination")
            ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { stream ->
                if (descriptor.statSize != 0L || !foregroundCopy(plan)) throw Failure("safCopyChanged")
                stream.write(bytes)
                stream.flush()
            }
            val saved = resolver.openInputStream(target.uri)?.use(SafEditPolicy::read) ?: throw Failure("safCopyDestination")
            if (SafEditPolicy.hash(saved) != plan.afterHash) throw Failure("safCopyChanged")
            clearCaches()
            JSObject().apply { put("name", target.name); put("hash", plan.afterHash) }
        }
    }
    @Command
    fun cancelCopy(invoke: Invoke) {
        copyEpoch.incrementAndGet()
        worker.execute {
            // Keep an outstanding picker marker until its callback is consumed.
            copyPlan = null
            try { log("export_copy", ".", "cancelled") } catch (ignored: Exception) { /* Revocation takes priority. */ }
            invoke.resolve(JSObject())
        }
    }
    @Command
    fun clearCache(invoke: Invoke) {
        worker.execute {
            clearCaches()
            try { log("clearCache", ".", "completed") } catch (ignored: Exception) { /* Cache already cleared. */ }
            invoke.resolve(JSObject())
        }
    }
    @Command
    fun agentAudit(invoke: Invoke) {
        val args = invoke.parseArgs(SafAuditArgs::class.java)
        worker.execute {
            try {
                require(args.tool in setOf("agent", "read_file", "list_directory", "search_file", "stage_edit", "undo"))
                require(args.status in setOf("invalid_or_failed_response", "step_limit", "repeated", "requested", "approval_cancelled", "denied", "approved", "failed", "completed", "hunk_approved", "hunk_denied"))
                require(args.actionHash == null || args.actionHash?.matches(Regex("[a-f0-9]{64}")) == true)
                log("agent:${args.tool}", args.actionHash ?: ".", args.status)
                invoke.resolve(JSObject())
            } catch (ignored: Exception) { invoke.reject("safUnavailable") }
        }
    }

}
