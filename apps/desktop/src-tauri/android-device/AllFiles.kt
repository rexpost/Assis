package com.forgeai.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.ContextCompat
import app.tauri.plugin.JSObject
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

/**
 * One-time "all files" access: when the user grants it in Settings, every file tool works on shared storage
 * without any folder picker. All paths stay relative to the storage root and are checked for containment.
 */
internal class AllFiles(private val host: Activity) {
    private val root: File get() = Environment.getExternalStorageDirectory()
    private data class Pending(val ticket: String, val source: File, val destination: File)
    private var pending: Pending? = null

    fun granted(): Boolean = if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
        else ContextCompat.checkSelfPermission(host, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED &&
            ContextCompat.checkSelfPermission(host, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

    /** Opens the system page where the user flips the single "Allow access to manage all files" switch. */
    fun openSettings() {
        if (Build.VERSION.SDK_INT < 30) return
        val uri = Uri.parse("package:" + host.packageName)
        val intent = try { Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, uri) }
            catch (ignored: Exception) { Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION) }
        host.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
    private fun resolve(path: String, rootAllowed: Boolean = false): File {
        organizerCheck(granted(), "organizerPermissionLost")
        val clean = path.trim().trim('/')
        if (clean.isEmpty() || clean == ".") { organizerCheck(rootAllowed, "organizerInvalidPath"); return root }
        require(clean.toByteArray(Charsets.UTF_8).size <= 2048 && clean.split('/').none { it.isEmpty() || it == "." || it == ".." || it.contains('\u0000') })
        val file = File(root, clean)
        val base = root.canonicalPath
        val real = file.canonicalPath
        organizerCheck(real == base || real.startsWith("$base/"), "organizerInvalidPath")
        return file
    }
    private fun relative(file: File): String = file.canonicalPath.removePrefix(root.canonicalPath).trim('/').ifEmpty { "." }
    private fun sha(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(16384)
            while (true) { val count = input.read(buffer); if (count < 0) break; digest.update(buffer, 0, count) }
        }
        return hex(digest.digest())
    }
    private fun regular(file: File) { organizerCheck(file.isFile, "organizerUnsupported") }

    fun status(): JSObject = JSObject().apply {
        put("name", "Storage"); put("history", JSONArray()); put("canUndo", false); put("recovery", false); put("allFiles", true)
    }
    fun list(path: String): JSObject {
        val dir = resolve(path, true)
        organizerCheck(dir.isDirectory, "organizerInvalidPath")
        val rows = (dir.listFiles() ?: throw OrganizerFailure("organizerUnavailable")).sortedWith(compareByDescending<File> { it.isDirectory }.thenBy { it.name.lowercase() })
        return JSObject().apply {
            put("items", JSONArray().also { array -> rows.take(SafPolicy.MAX_LIST).forEach { array.put(JSONObject().put("name", it.name).put("folder", it.isDirectory)) } })
            put("truncated", rows.size > SafPolicy.MAX_LIST)
        }
    }
    fun search(query: String, allowed: () -> Boolean): JSObject {
        val needle = OrganizerPolicy.nameKey(query.trim())
        organizerCheck(needle.isNotEmpty() && needle.length <= 100, "organizerInvalidPath")
        organizerCheck(granted(), "organizerPermissionLost")
        val queue = ArrayDeque<Triple<File, String, Int>>()
        queue.add(Triple(root, "", 0))
        val found = JSONArray()
        var scanned = 0
        var truncated = false
        while (queue.isNotEmpty() && !truncated) {
            val (dir, prefix, depth) = queue.removeFirst()
            organizerCheck(allowed(), "deviceUnavailable")
            val realDir = dir.canonicalFile
            for (item in dir.listFiles() ?: continue) {
                if (++scanned > 20000 || found.length() >= 50) { truncated = true; break }
                val path = if (prefix.isEmpty()) item.name else prefix + "/" + item.name
                if (OrganizerPolicy.nameKey(item.name).contains(needle) || BilingualMatch.matches(needle, item.name)) found.put(JSONObject().put("path", path).put("folder", item.isDirectory))
                if (item.isDirectory && depth < 10 && File(realDir, item.name).let { it.canonicalPath == it.path }) queue.add(Triple(item, path, depth + 1))
            }
        }
        return JSObject().apply { put("items", found); put("truncated", truncated || queue.isNotEmpty()) }
    }
    fun fileInfo(path: String): JSObject {
        val file = resolve(path); regular(file)
        return JSObject().apply { put("hash", sha(file)); put("size", file.length()) }
    }
    fun readFile(path: String): JSObject {
        val file = resolve(path); regular(file)
        val text = file.inputStream().use(SafEditPolicy::read)
        return JSObject().apply { put("text", text); put("hash", SafEditPolicy.hash(text)) }
    }
    fun createFile(path: String, text: String, allowed: () -> Boolean) {
        val bytes = SafEditPolicy.encode(text)
        val file = resolve(path)
        organizerCheck(!file.exists(), "organizerCollision")
        organizerCheck(file.parentFile?.isDirectory == true, "organizerInvalidPath")
        organizerCheck(allowed()); file.writeBytes(bytes)
    }
    /** Overwrites a text file only if it still has the exact content the model read. */
    fun writeFile(path: String, text: String, expectedHash: String, allowed: () -> Boolean) {
        val bytes = SafEditPolicy.encode(text)
        val file = resolve(path); regular(file)
        organizerCheck(sha(file) == expectedHash && allowed(), "organizerChanged")
        val temp = File(file.parentFile, "." + file.name + ".assis-tmp")
        temp.writeBytes(bytes)
        organizerCheck(temp.renameTo(file) || (file.delete() && temp.renameTo(file)), "organizerUnavailable")
    }
    fun createDirectory(path: String, allowed: () -> Boolean) {
        val dir = resolve(path)
        organizerCheck(!dir.exists(), "organizerCollision")
        organizerCheck(allowed() && dir.mkdirs(), "organizerUnavailable")
    }
    fun copyFile(source: String, destination: String, allowed: () -> Boolean) {
        val from = resolve(source); regular(from)
        val to = resolve(destination)
        organizerCheck(!to.exists() && to.parentFile?.isDirectory == true, "organizerCollision")
        organizerCheck(allowed()); from.copyTo(to)
    }
    fun deleteFile(path: String, expectedHash: String, allowed: () -> Boolean) {
        val file = resolve(path); regular(file)
        organizerCheck(expectedHash.isEmpty() || sha(file) == expectedHash, "organizerChanged")
        organizerCheck(allowed() && file.delete(), "organizerUnavailable")
    }
    fun prepare(source: String, destination: String): JSObject {
        val from = resolve(source)
        val to = resolve(destination)
        organizerCheck(from.exists() && !to.exists() && to.parentFile?.isDirectory == true, "organizerCollision")
        val plan = Pending(UUID.randomUUID().toString(), from, to)
        pending = plan
        return JSObject().apply {
            put("ticket", plan.ticket); put("root", "Storage"); put("source", relative(from)); put("destination", destination.trim('/'))
            put("kind", if (from.isDirectory) "folder" else "file"); put("size", if (from.isFile) from.length() else 0L); put("hash", if (from.isFile) sha(from) else ""); put("undo", false)
        }
    }
    fun apply(ticket: String, allowed: () -> Boolean): JSObject {
        val plan = pending; pending = null
        organizerCheck(plan != null && plan.ticket == ticket && plan.source.exists() && !plan.destination.exists(), "organizerChanged")
        organizerCheck(allowed() && plan!!.source.renameTo(plan.destination), "organizerUnavailable")
        return status()
    }
    fun cancel() { pending = null }
}
