package com.forgeai.app

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction

/** Pure, dependency-free policy; a document ID is never accepted from the caller. */
internal object SafPolicy {
    const val MAX_BYTES = 256 * 1024
    const val MAX_DIRECTORY = 1000
    const val MAX_LIST = 200
    const val MAX_MATCHES = 100

    private fun safeCodePoints(name: String): Boolean {
        var index = 0
        while (index < name.length) {
            val point = name.codePointAt(index)
            if (Character.isISOControl(point) || Character.getType(point) == Character.SURROGATE.toInt() || (Character.getType(point) == Character.FORMAT.toInt() && point != 0x200C && point != 0x200D)) return false
            index += Character.charCount(point)
        }
        return true
    }

    fun validName(name: String): Boolean = name.isNotEmpty() && name != "." && name != ".." &&
        name.toByteArray(Charsets.UTF_8).size <= 255 && !name.endsWith('.') && !name.endsWith(' ') &&
        name.none { it == '/' || it == '\\' || it == ':' } && safeCodePoints(name)

    fun segments(path: String, rootAllowed: Boolean): List<String> {
        if (rootAllowed && path == ".") return emptyList()
        require(path.toByteArray(Charsets.UTF_8).size <= 1024)
        return path.split('/').also { require(it.size in 1..16 && it.all(::validName)) }
    }

    fun boundedText(input: InputStream): String {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val count = input.read(buffer, 0, minOf(buffer.size, MAX_BYTES + 1 - output.size()))
            if (count < 0) break
            require(count > 0) // Do not spin forever on a broken provider.
            output.write(buffer, 0, count)
            if (output.size() > MAX_BYTES) throw IllegalArgumentException("safFileLimit")
        }
        val bytes = output.toByteArray()
        require(bytes.none { it == 0.toByte() })
        return Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString().removePrefix("\uFEFF")
    }

    fun range(text: String, start: Int, count: Int): List<String> {
        require(start in 1..MAX_BYTES && count in 1..200)
        return text.lineSequence().drop(start - 1).take(count).toList()
    }

    data class Match(val line: Int, val text: String)
    fun search(text: String, needle: String, max: Int = MAX_MATCHES): List<Match> {
        require(max in 1..MAX_MATCHES && needle.length in 1..256 && needle.none { Character.isISOControl(it) })
        return text.lineSequence().mapIndexedNotNull { i, line ->
            val position = line.indexOf(needle)
            if (position < 0) null else {
                var start = maxOf(0, position - 100)
                var end = minOf(line.length, position + needle.length + 100)
                if (start > 0 && Character.isLowSurrogate(line[start])) start--
                if (end < line.length && end > 0 && Character.isHighSurrogate(line[end - 1])) end++
                Match(i + 1, (if (start > 0) "…" else "") + line.substring(start, end) + (if (end < line.length) "…" else ""))
            }
        }.take(max).toList()
    }
}
