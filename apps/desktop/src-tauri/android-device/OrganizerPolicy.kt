package com.forgeai.app

import java.text.Normalizer
import java.util.Locale
import java.util.UUID

internal class OrganizerFailure(val code: String) : Exception(code)
internal fun organizerCheck(condition: Boolean, code: String = "organizerUnavailable") {
    if (!condition) throw OrganizerFailure(code)
}

internal object OrganizerPolicy {
    const val MAX_BYTES = 8 * 1024 * 1024L
    const val MAX_HISTORY = 16
    const val REVIEW_MS = 60_000L
    data class Shape(val source: String, val destination: String, val sourceParent: String,
        val destinationParent: String, val sourceName: String, val destinationName: String, val kind: String)
    fun nameKey(name: String): String = Normalizer.normalize(name, Normalizer.Form.NFC).lowercase(Locale.ROOT)
    fun sortDestination(source: String): String {
        val name = SafPolicy.segments(source, false).last()
        val extension = name.substringAfterLast('.', "").lowercase(Locale.ROOT)
        val folder = when (extension) {
            "jpg", "jpeg", "png", "gif", "webp", "heic", "svg", "bmp" -> "Images"
            "pdf", "txt", "md", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "odt" -> "Documents"
            "mp3", "wav", "flac", "ogg", "m4a", "aac" -> "Audio"
            "mp4", "mkv", "mov", "webm", "avi" -> "Video"
            "zip", "7z", "rar", "tar", "gz" -> "Archives"
            else -> "Other"
        }
        return "$folder/$name"
    }
    fun shape(source: String, destination: String): Shape {
        val from = SafPolicy.segments(source, false)
        val to = SafPolicy.segments(destination, false)
        organizerCheck(source != destination && (from.last() + to.last()).none { it in "\"*<>?|" }, "organizerInvalidPath")
        val fromParent = from.dropLast(1).joinToString("/").ifEmpty { "." }
        val toParent = to.dropLast(1).joinToString("/").ifEmpty { "." }
        val kind = if (fromParent == toParent) {
            organizerCheck(nameKey(from.last()) != nameKey(to.last()), "organizerInvalidPath")
            "rename"
        } else {
            organizerCheck(from.last() == to.last(), "organizerInvalidPath")
            "move"
        }
        return Shape(source, destination, fromParent, toParent, from.last(), to.last(), kind)
    }
}

internal data class OrganizerStamp(val id: String, val size: Long, val hash: String)
internal data class OrganizerSnapshot(val shape: OrganizerPolicy.Shape, val sourceParentId: String,
    val destinationParentId: String, val stamp: OrganizerStamp)
internal data class OrganizerRecord(val id: String, val root: String, val source: String, val destination: String,
    val before: OrganizerStamp, val after: OrganizerStamp?, val state: String, val time: Long)
internal interface OrganizerBackend {
    fun inspect(shape: OrganizerPolicy.Shape): OrganizerSnapshot
    fun move(expected: OrganizerSnapshot, active: () -> Boolean): OrganizerStamp
}
internal interface OrganizerJournal {
    fun read(): List<OrganizerRecord>
    fun write(records: List<OrganizerRecord>)
}

/** Serialized by the host. A plan is single-use, exact, expiring and bound to the selected root and switch epoch. */
internal class OrganizerCoordinator(private val journal: OrganizerJournal) {
    data class Plan(val ticket: String, val root: String, val epoch: Long, val expires: Long,
        val snapshot: OrganizerSnapshot, val undoId: String?)
    private var pending: Plan? = null
    fun cancel() { pending = null }
    private fun isUncertain(record: OrganizerRecord) = record.state == "pending" || record.state == "undo_pending"
    fun history(root: String): List<OrganizerRecord> = journal.read().filter { it.root == root }
    private fun ensureClear(records: List<OrganizerRecord>, root: String) {
        organizerCheck(records.none { it.root == root && isUncertain(it) }, "organizerRecovery")
    }
    fun prepare(backend: OrganizerBackend, root: String, epoch: Long, now: Long, source: String,
        destination: String, undo: Boolean): Plan {
        cancel()
        val records = journal.read()
        ensureClear(records, root)
        val previous = if (undo) records.lastOrNull { it.root == root && it.state == "complete" } else null
        if (undo) organizerCheck(previous != null, "organizerNoUndo")
        val shape = if (previous != null) OrganizerPolicy.shape(previous.destination, previous.source)
            else OrganizerPolicy.shape(source, destination)
        val snapshot = backend.inspect(shape)
        organizerCheck(snapshot.shape == shape && snapshot.sourceParentId.isNotEmpty() && snapshot.destinationParentId.isNotEmpty() &&
            snapshot.stamp.id.isNotEmpty() && snapshot.stamp.size in 0..OrganizerPolicy.MAX_BYTES && snapshot.stamp.hash.matches(Regex("[a-f0-9]{64}")))
        if (previous != null) organizerCheck(snapshot.stamp == previous.after, "organizerChanged")
        return Plan(UUID.randomUUID().toString(), root, epoch, now + OrganizerPolicy.REVIEW_MS,
            snapshot, previous?.id).also { pending = it }
    }
    fun apply(backend: OrganizerBackend, root: String, epoch: Long, now: Long, ticket: String,
        wallTime: Long, active: () -> Boolean): OrganizerRecord {
        val plan = pending
        cancel()
        organizerCheck(plan != null && plan.ticket == ticket && plan.root == root && plan.epoch == epoch && now < plan.expires && active(), "organizerReviewExpired")
        val reviewed = checkNotNull(plan)
        val records = journal.read()
        ensureClear(records, root)
        val snapshot = reviewed.snapshot
        organizerCheck(backend.inspect(snapshot.shape) == snapshot, "organizerChanged")
        val index = if (reviewed.undoId != null) records.indexOfLast { it.root == root && it.id == reviewed.undoId && it.state == "complete" } else -1
        if (reviewed.undoId != null) organizerCheck(index >= 0 && records[index].after == snapshot.stamp, "organizerChanged")
        organizerCheck(active(), "organizerReviewExpired")
        val record = if (index >= 0) records[index].copy(state = "undo_pending") else OrganizerRecord(
            UUID.randomUUID().toString(), root, snapshot.shape.source, snapshot.shape.destination,
            snapshot.stamp, null, "pending", wallTime)
        val staged = records.toMutableList()
        if (index >= 0) staged[index] = record else {
            while (staged.size >= OrganizerPolicy.MAX_HISTORY) {
                val remove = staged.indexOfFirst { !isUncertain(it) }
                organizerCheck(remove >= 0, "organizerRecovery")
                staged.removeAt(remove)
            }
            staged.add(record)
        }
        // Persist intent before the first provider mutation. Never retry after an uncertain result.
        journal.write(staged)
        try {
            organizerCheck(active(), "organizerReviewExpired")
            val after = backend.move(snapshot, active)
            organizerCheck(after.hash == snapshot.stamp.hash && after.size == snapshot.stamp.size, "organizerChanged")
            val completed = if (index >= 0) record.copy(state = "undone") else record.copy(state = "complete", after = after)
            staged[if (index >= 0) index else staged.lastIndex] = completed
            journal.write(staged)
            return completed
        } catch (ignored: Exception) {
            // SAF has no transactional compare-and-swap. A crash or provider failure can
            // leave a real change; retain the durable intent and require manual recovery.
            throw OrganizerFailure("organizerRecovery")
        }
    }
    fun acknowledge(root: String) {
        cancel()
        val records = journal.read()
        journal.write(records.map { if (it.root == root && isUncertain(it)) it.copy(state = "acknowledged") else it })
    }
}
