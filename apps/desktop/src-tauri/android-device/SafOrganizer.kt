package com.forgeai.app

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.util.AtomicFile
import app.tauri.plugin.JSObject
import java.io.File
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

/** Separate writable SAF selection. No caller-supplied URI or document ID reaches a provider. */
internal class SafOrganizer(private val host: Activity) {
    private val resolver: ContentResolver get() = host.contentResolver
    private val selection = AtomicFile(File(host.noBackupFilesDir, "organizer-tree-v1"))
    private val journalFile = AtomicFile(File(host.noBackupFilesDir, "organizer-moves-v1.json"))
    private val grantFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    private val columns = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE,
        DocumentsContract.Document.COLUMN_FLAGS, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
    private data class Entry(val id: String, val name: String, val mime: String, val flags: Int, val size: Long?, val modified: Long?) {
        val directory get() = mime == DocumentsContract.Document.MIME_TYPE_DIR
        val virtual get() = flags and DocumentsContract.Document.FLAG_VIRTUAL_DOCUMENT != 0
    }
    private data class Root(val uri: Uri, val key: String, val entry: Entry)
    private fun present(file: AtomicFile) = file.baseFile.exists() || File(file.baseFile.path + ".bak").exists()
    private fun read(file: AtomicFile, limit: Int): ByteArray? {
        if (!present(file)) return null
        return file.readFully().also { organizerCheck(it.size <= limit) }
    }
    private fun write(file: AtomicFile, text: String, limit: Int) {
        val bytes = text.toByteArray(Charsets.UTF_8)
        organizerCheck(bytes.size <= limit)
        val stream = file.startWrite()
        try { stream.write(bytes); file.finishWrite(stream) }
        catch (error: Exception) { file.failWrite(stream); throw error }
    }
    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
    private fun key(uri: Uri) = hex(MessageDigest.getInstance("SHA-256").digest(uri.toString().toByteArray(Charsets.UTF_8)))
    private fun stampJson(stamp: OrganizerStamp) = JSONObject().put("id", stamp.id).put("size", stamp.size).put("hash", stamp.hash)
    private fun parseStamp(value: JSONObject): OrganizerStamp {
        val id = value.getString("id"); val size = value.getLong("size"); val hash = value.getString("hash")
        organizerCheck(id.isNotEmpty() && id.length <= 2048 && size in 0..OrganizerPolicy.MAX_BYTES && hash.matches(Regex("[a-f0-9]{64}")))
        return OrganizerStamp(id, size, hash)
    }
    private val journal = object : OrganizerJournal {
        override fun read(): List<OrganizerRecord> {
            val bytes = this@SafOrganizer.read(journalFile, 256 * 1024) ?: return emptyList()
            val data = JSONArray(bytes.toString(Charsets.UTF_8))
            organizerCheck(data.length() <= OrganizerPolicy.MAX_HISTORY)
            return (0 until data.length()).map { index ->
                val row = data.getJSONObject(index)
                val id = row.getString("id"); val root = row.getString("root"); val state = row.getString("state")
                organizerCheck(id.length == 36 && root.matches(Regex("[a-f0-9]{64}")) && state in setOf("pending", "complete", "undo_pending", "undone", "acknowledged"))
                val shape = OrganizerPolicy.shape(row.getString("source"), row.getString("destination"))
                val after = if (row.isNull("after")) null else parseStamp(row.getJSONObject("after"))
                organizerCheck(state !in setOf("complete", "undo_pending", "undone") || after != null)
                OrganizerRecord(id, root, shape.source, shape.destination, parseStamp(row.getJSONObject("before")), after, state, row.getLong("time"))
            }
        }
        override fun write(records: List<OrganizerRecord>) {
            organizerCheck(records.size <= OrganizerPolicy.MAX_HISTORY)
            val data = JSONArray()
            for (record in records) data.put(JSONObject().put("id", record.id).put("root", record.root)
                .put("source", record.source).put("destination", record.destination).put("before", stampJson(record.before))
                .put("after", record.after?.let(::stampJson) ?: JSONObject.NULL).put("state", record.state).put("time", record.time))
            this@SafOrganizer.write(journalFile, data.toString(), 256 * 1024)
        }
    }
    private val coordinator = OrganizerCoordinator(journal)
    private fun saved(): Uri? = read(selection, 16384)?.let { Uri.parse(it.toString(Charsets.UTF_8)) }
    private fun permitted(tree: Uri): Int {
        val grant = resolver.persistedUriPermissions.firstOrNull { it.uri == tree } ?: return 0
        return (if (grant.isReadPermission) Intent.FLAG_GRANT_READ_URI_PERMISSION else 0) or
            (if (grant.isWritePermission) Intent.FLAG_GRANT_WRITE_URI_PERMISSION else 0)
    }
    private fun release(tree: Uri, mask: Int = grantFlags) {
        val actual = permitted(tree) and mask
        if (actual != 0) resolver.releasePersistableUriPermission(tree, actual)
    }
    private fun supported(tree: Uri) {
        // Restrict mutations to the platform local-storage provider; cloud and custom
        // providers can have materially different identity and move semantics.
        organizerCheck(tree.scheme == ContentResolver.SCHEME_CONTENT && tree.authority == "com.android.externalstorage.documents" && DocumentsContract.isTreeUri(tree), "organizerUnsupported")
    }
    private fun validate(tree: Uri): String {
        supported(tree)
        organizerCheck(permitted(tree) and grantFlags == grantFlags, "organizerPermissionLost")
        return DocumentsContract.getTreeDocumentId(tree)
    }
    private fun document(tree: Uri, id: String): Uri = DocumentsContract.buildDocumentUriUsingTree(tree, id)
    private fun row(cursor: Cursor): Entry {
        val id = cursor.getString(0) ?: throw OrganizerFailure("organizerUnavailable")
        val name = cursor.getString(1) ?: throw OrganizerFailure("organizerUnavailable")
        organizerCheck(id.isNotEmpty() && id.length <= 2048 && name.length <= 1024)
        return Entry(id, name, cursor.getString(2) ?: throw OrganizerFailure("organizerUnavailable"), cursor.getInt(3),
            if (cursor.isNull(4)) null else cursor.getLong(4), if (cursor.isNull(5)) null else cursor.getLong(5))
    }
    private fun entry(tree: Uri, id: String): Entry = resolver.query(document(tree, id), columns, null, null, null)?.use { cursor ->
        organizerCheck(cursor.moveToFirst())
        row(cursor).also { organizerCheck(it.id == id && !cursor.moveToNext()) }
    } ?: throw OrganizerFailure("organizerUnavailable")
    private fun parentAndName(root: Root, path: String): Pair<Entry, String> {
        val parts = SafPolicy.segments(path, false)
        organizerCheck(parts.last().none { it in "\"*<>?|" }, "organizerInvalidPath")
        return directory(root, parts.dropLast(1).joinToString("/").ifEmpty { "." }) to parts.last()
    }
    private fun selectedFile(root: Root, path: String): Entry {
        val (parent, name) = parentAndName(root, path)
        val item = find(root, parent, name)
        organizerCheck(!item.directory && !item.virtual, "organizerUnsupported")
        return item
    }
    private fun newDocument(root: Root, parent: Entry, name: String, mime: String, allowed: () -> Boolean): Uri {
        organizerCheck(matching(children(root, parent), name).isEmpty(), "organizerCollision")
        organizerCheck(allowed() && validate(root.uri) == root.entry.id)
        val made = DocumentsContract.createDocument(resolver, document(root.uri, parent.id), mime, name) ?: throw OrganizerFailure("organizerUnavailable")
        val actual = find(root, parent, name)
        organizerCheck(DocumentsContract.getDocumentId(made) == actual.id && actual.directory == (mime == DocumentsContract.Document.MIME_TYPE_DIR), "organizerChanged")
        return document(root.uri, actual.id)
    }
    fun createFile(path: String, text: String, allowed: () -> Boolean) {
        val bytes = SafEditPolicy.encode(text)
        val base = root()
        val (parent, name) = parentAndName(base, path)
        val made = newDocument(base, parent, name, "application/octet-stream", allowed)
        organizerCheck(allowed())
        val descriptor = resolver.openFileDescriptor(made, "rw") ?: throw OrganizerFailure("organizerUnavailable")
        ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { output ->
            organizerCheck(descriptor.statSize == 0L && allowed(), "organizerChanged")
            output.write(bytes)
            output.fd.sync()
        }
        val checked = stamp(base, selectedFile(base, path))
        organizerCheck(checked.size == bytes.size.toLong() && checked.hash == SafEditPolicy.hash(text), "organizerChanged")
    }
    fun createDirectory(path: String, allowed: () -> Boolean) {
        val base = root()
        val (parent, name) = parentAndName(base, path)
        newDocument(base, parent, name, DocumentsContract.Document.MIME_TYPE_DIR, allowed)
    }
    fun fileInfo(path: String): JSObject {
        val base = root()
        val version = stamp(base, selectedFile(base, path))
        return JSObject().apply { put("hash", version.hash); put("size", version.size) }
    }
    fun readFile(path: String): JSObject {
        val base = root()
        val file = selectedFile(base, path)
        val text = resolver.openInputStream(document(base.uri, file.id))?.use(SafEditPolicy::read) ?: throw OrganizerFailure("organizerUnavailable")
        val version = stamp(base, file)
        organizerCheck(version.hash == SafEditPolicy.hash(text), "organizerChanged")
        return JSObject().apply { put("text", text); put("hash", version.hash) }
    }
    fun copyFile(source: String, destination: String, allowed: () -> Boolean) {
        val base = root()
        val file = selectedFile(base, source)
        val before = stamp(base, file)
        val (parent, name) = parentAndName(base, destination)
        val made = newDocument(base, parent, name, file.mime, allowed)
        organizerCheck(allowed())
        val digest = MessageDigest.getInstance("SHA-256")
        var total = 0L
        resolver.openInputStream(document(base.uri, file.id))?.use { input ->
            val descriptor = resolver.openFileDescriptor(made, "rw") ?: throw OrganizerFailure("organizerUnavailable")
            ParcelFileDescriptor.AutoCloseOutputStream(descriptor).use { output ->
                organizerCheck(descriptor.statSize == 0L && allowed(), "organizerChanged")
                val buffer = ByteArray(16384)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    organizerCheck(count > 0 && allowed())
                    total += count
                    organizerCheck(total <= before.size && total <= OrganizerPolicy.MAX_BYTES, "organizerFileLimit")
                    output.write(buffer, 0, count)
                    digest.update(buffer, 0, count)
                }
                output.fd.sync()
            }
        } ?: throw OrganizerFailure("organizerUnavailable")
        val after = stamp(base, selectedFile(base, destination))
        organizerCheck(total == before.size && hex(digest.digest()) == before.hash && after.size == before.size && after.hash == before.hash && stamp(base, selectedFile(base, source)) == before, "organizerChanged")
    }
    fun deleteFile(path: String, expectedHash: String, allowed: () -> Boolean) {
        val base = root()
        val file = selectedFile(base, path)
        if (expectedHash.isNotEmpty()) {
            val before = stamp(base, file)
            organizerCheck(before.hash == expectedHash && allowed() && stamp(base, selectedFile(base, path)) == before, "organizerChanged")
        } else {
            // Legacy manual deletion retains its explicit UI review and file identity check.
            organizerCheck(allowed() && selectedFile(base, path) == file, "organizerChanged")
        }
        organizerCheck(DocumentsContract.deleteDocument(resolver, document(base.uri, file.id)), "organizerUnavailable")
    }
    private fun root(): Root {
        val tree = saved() ?: throw OrganizerFailure("organizerPermissionLost")
        val root = entry(tree, validate(tree))
        organizerCheck(root.directory && !root.virtual)
        return Root(tree, key(tree), root)
    }
    private fun children(root: Root, directory: Entry): List<Entry> {
        organizerCheck(directory.directory && !directory.virtual)
        val uri = DocumentsContract.buildChildDocumentsUriUsingTree(root.uri, directory.id)
        return resolver.query(uri, columns, null, null, null)?.use { cursor ->
            val rows = mutableListOf<Entry>()
            while (cursor.moveToNext()) {
                organizerCheck(rows.size < SafPolicy.MAX_DIRECTORY, "safDirectoryLimit")
                rows.add(row(cursor))
            }
            rows
        } ?: throw OrganizerFailure("organizerUnavailable")
    }
    private fun matching(rows: List<Entry>, name: String): List<Entry> {
        val normalized = OrganizerPolicy.nameKey(name)
        return rows.filter { OrganizerPolicy.nameKey(it.name) == normalized }
    }
    private fun find(root: Root, directory: Entry, name: String): Entry {
        val matches = matching(children(root, directory), name)
        organizerCheck(matches.size == 1 && matches.single().name == name, "organizerChanged")
        val item = matches.single()
        organizerCheck(SafPolicy.validName(item.name) && !item.virtual)
        return entry(root.uri, item.id).also { organizerCheck(it == item, "organizerChanged") }
    }
    private fun directory(root: Root, path: String): Entry {
        var parent = root.entry
        val visited = mutableSetOf(parent.id)
        for (part in SafPolicy.segments(path, true)) {
            parent = find(root, parent, part)
            organizerCheck(parent.directory && visited.add(parent.id))
        }
        return parent
    }
    private fun stamp(root: Root, file: Entry): OrganizerStamp {
        val size = file.size ?: throw OrganizerFailure("organizerFileLimit")
        organizerCheck(!file.directory && !file.virtual && size in 0..OrganizerPolicy.MAX_BYTES, "organizerFileLimit")
        val digest = MessageDigest.getInstance("SHA-256")
        var total = 0L
        resolver.openInputStream(document(root.uri, file.id))?.use { input ->
            val buffer = ByteArray(16384)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                organizerCheck(count > 0)
                total += count
                organizerCheck(total <= OrganizerPolicy.MAX_BYTES, "organizerFileLimit")
                digest.update(buffer, 0, count)
            }
        } ?: throw OrganizerFailure("organizerUnavailable")
        organizerCheck(total == size && entry(root.uri, file.id) == file, "organizerChanged")
        return OrganizerStamp(file.id, size, hex(digest.digest()))
    }
    private inner class Backend(private val root: Root) : OrganizerBackend {
        override fun inspect(shape: OrganizerPolicy.Shape): OrganizerSnapshot {
            validate(root.uri)
            val sourceParent = directory(root, shape.sourceParent)
            val destinationParent = directory(root, shape.destinationParent)
            organizerCheck((sourceParent.id == destinationParent.id) == (shape.kind == "rename"), "organizerChanged")
            val file = find(root, sourceParent, shape.sourceName)
            val required = if (shape.kind == "rename") DocumentsContract.Document.FLAG_SUPPORTS_RENAME else DocumentsContract.Document.FLAG_SUPPORTS_MOVE
            organizerCheck(!file.directory && !file.virtual && file.flags and required != 0, "organizerUnsupported")
            organizerCheck(matching(children(root, destinationParent), shape.destinationName).isEmpty(), "organizerCollision")
            return OrganizerSnapshot(shape, sourceParent.id, destinationParent.id, stamp(root, file))
        }
        override fun move(expected: OrganizerSnapshot, active: () -> Boolean): OrganizerStamp {
            organizerCheck(active() && inspect(expected.shape) == expected, "organizerChanged")
            val shape = expected.shape
            val sourceParent = directory(root, shape.sourceParent)
            val destinationParent = directory(root, shape.destinationParent)
            organizerCheck(sourceParent.id == expected.sourceParentId && destinationParent.id == expected.destinationParentId, "organizerChanged")
            organizerCheck(find(root, sourceParent, shape.sourceName).id == expected.stamp.id, "organizerChanged")
            organizerCheck(matching(children(root, destinationParent), shape.destinationName).isEmpty(), "organizerCollision")
            validate(root.uri)
            organizerCheck(active(), "organizerReviewExpired")
            // The public SAF APIs do not promise atomic no-clobber under external
            // concurrent modifications. The UI discloses this and requires exclusive use.
            val result = if (shape.kind == "rename") DocumentsContract.renameDocument(resolver, document(root.uri, expected.stamp.id), shape.destinationName)
                else DocumentsContract.moveDocument(resolver, document(root.uri, expected.stamp.id), document(root.uri, sourceParent.id), document(root.uri, destinationParent.id))
            organizerCheck(result != null && result.scheme == ContentResolver.SCHEME_CONTENT && result.authority == root.uri.authority)
            val target = find(root, destinationParent, shape.destinationName)
            organizerCheck(DocumentsContract.getDocumentId(checkNotNull(result)) == target.id && matching(children(root, sourceParent), shape.sourceName).isEmpty(), "organizerChanged")
            return stamp(root, target)
        }
    }
    fun choose(tree: Uri, flags: Int): JSObject {
        supported(tree)
        organizerCheck(flags and grantFlags == grantFlags, "organizerPermissionLost")
        coordinator.cancel()
        val old = try { saved() } catch (ignored: Exception) { null }
        val already = permitted(tree)
        resolver.takePersistableUriPermission(tree, grantFlags)
        try {
            val row = entry(tree, validate(tree))
            organizerCheck(row.directory && !row.virtual)
            write(selection, tree.toString(), 16384)
        } catch (error: Exception) { release(tree, grantFlags and already.inv()); throw error }
        if (old != null && old != tree) release(old)
        return status()
    }
    fun clear(): JSObject {
        coordinator.cancel()
        val old = try { saved() } catch (ignored: Exception) { null }
        selection.delete()
        organizerCheck(!present(selection))
        if (old != null) release(old)
        return JSObject()
    }
    fun cancel(): JSObject { coordinator.cancel(); return JSObject() }
    private fun recordJson(record: OrganizerRecord) = JSONObject().put("source", record.source).put("destination", record.destination)
        .put("state", record.state).put("size", record.before.size).put("hash", record.before.hash).put("time", record.time)
    fun status(): JSObject {
        if (saved() == null) return JSObject().apply { put("name", JSONObject.NULL); put("history", JSONArray()); put("canUndo", false); put("recovery", false) }
        val root = root()
        val records = coordinator.history(root.key)
        val recovery = records.any { it.state == "pending" || it.state == "undo_pending" }
        return JSObject().apply {
            put("name", root.entry.name); put("history", JSONArray().also { array -> records.forEach { array.put(recordJson(it)) } })
            put("recovery", recovery); put("canUndo", !recovery && records.any { it.state == "complete" })
        }
    }
    fun list(path: String): JSObject {
        val root = root()
        val rows = children(root, directory(root, path))
        val safe = rows.groupBy { OrganizerPolicy.nameKey(it.name) }.values.filter { it.size == 1 }.map { it.single() }
            .filter { SafPolicy.validName(it.name) && !it.virtual }.sortedWith(compareByDescending<Entry> { it.directory }.thenBy { it.name })
        return JSObject().apply {
            put("items", JSONArray().also { array -> safe.take(SafPolicy.MAX_LIST).forEach { array.put(JSONObject().put("name", it.name).put("folder", it.directory)) } })
            put("truncated", rows.size != safe.size || safe.size > SafPolicy.MAX_LIST)
        }
    }
    /** Bounded breadth-first name search inside the selected tree only. Metadata only; no file content is read. */
    fun search(query: String, allowed: () -> Boolean): JSObject {
        val needle = OrganizerPolicy.nameKey(query.trim())
        organizerCheck(needle.isNotEmpty() && needle.length <= 100, "organizerInvalidPath")
        val root = root()
        val queue = ArrayDeque<Triple<Entry, String, Int>>()
        queue.add(Triple(root.entry, "", 0))
        val found = JSONArray()
        val visited = mutableSetOf(root.entry.id)
        var scanned = 0
        var truncated = false
        while (queue.isNotEmpty() && !truncated) {
            val (dir, prefix, depth) = queue.removeFirst()
            organizerCheck(allowed(), "deviceUnavailable")
            for (item in children(root, dir)) {
                if (++scanned > 5000 || found.length() >= 50) { truncated = true; break }
                if (item.virtual || !SafPolicy.validName(item.name)) continue
                val path = if (prefix.isEmpty()) item.name else prefix + "/" + item.name
                if (OrganizerPolicy.nameKey(item.name).contains(needle) || BilingualMatch.matches(needle, item.name)) found.put(JSONObject().put("path", path).put("folder", item.directory))
                if (item.directory && depth < 8 && visited.add(item.id)) queue.add(Triple(item, path, depth + 1))
            }
        }
        return JSObject().apply { put("items", found); put("truncated", truncated || queue.isNotEmpty()) }
    }
    fun prepare(source: String, destination: String, undo: Boolean, epoch: Long, now: Long): JSObject {
        val root = root()
        val plan = coordinator.prepare(Backend(root), root.key, epoch, now, source, destination, undo)
        return JSObject().apply {
            put("ticket", plan.ticket); put("root", root.entry.name); put("source", plan.snapshot.shape.source); put("destination", plan.snapshot.shape.destination)
            put("kind", plan.snapshot.shape.kind); put("size", plan.snapshot.stamp.size); put("hash", plan.snapshot.stamp.hash); put("undo", undo)
        }
    }
    fun apply(ticket: String, epoch: Long, now: Long, wallTime: Long, active: () -> Boolean): JSObject {
        val root = root()
        coordinator.apply(Backend(root), root.key, epoch, now, ticket, wallTime, active)
        return status()
    }
    fun acknowledge(): JSObject { coordinator.acknowledge(root().key); return status() }
}
