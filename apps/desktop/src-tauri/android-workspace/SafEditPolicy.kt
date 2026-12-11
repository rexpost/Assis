package com.forgeai.app

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest
import java.util.UUID

/** Exact UTF-8 bytes for the private editor; unlike display previews, keep BOM and CRLF. */
internal object SafEditPolicy {
    const val MAX_BYTES = 32768
    const val MAX_AGE_MS = 5 * 60 * 1000L

    fun encode(text: String): ByteArray {
        require(text.length <= MAX_BYTES) { "safFileLimit" }
        require(text.none { it == '\u0000' })
        val encoded = Charsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).encode(CharBuffer.wrap(text))
        require(encoded.remaining() <= MAX_BYTES) { "safFileLimit" }
        return ByteArray(encoded.remaining()).also { encoded.get(it) }
    }

    fun read(input: InputStream): String {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(4096)
        while (true) {
            val count = input.read(buffer, 0, minOf(buffer.size, MAX_BYTES + 1 - output.size()))
            if (count < 0) break
            require(count > 0)
            output.write(buffer, 0, count)
            require(output.size() <= MAX_BYTES) { "safFileLimit" }
        }
        val bytes = output.toByteArray()
        require(bytes.none { it == 0.toByte() })
        return Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
    }

    fun hash(text: String): String = MessageDigest.getInstance("SHA-256").digest(encode(text))
        .joinToString("") { "%02x".format(it) }

    fun verifiedChange(source: String, expected: String, replacement: String, proposed: String) {
        require(expected.matches(Regex("[a-f0-9]{64}")) && proposed.matches(Regex("[a-f0-9]{64}")))
        require(hash(source) == expected && hash(replacement) == proposed && expected != proposed) { "safCopyChanged" }
    }

    // Never replace an existing recovery copy with a later edit. Only an exact
    // approved restoration of the saved bytes may consume that checkpoint.
    fun restoringCheckpoint(savedText: String?, savedHash: String?, replacement: String, proposedHash: String): Boolean {
        require(hash(replacement) == proposedHash) { "safCopyChanged" }
        if (savedText == null && savedHash == null) return false
        require(savedText != null && savedHash != null && hash(savedText) == savedHash &&
            savedHash == proposedHash && savedText == replacement) { "safRecoveryPending" }
        return true
    }

    fun suggestedName(original: String, nonce: UUID): String {
        val ext = original.substringAfterLast('.', "txt").takeIf { it.matches(Regex("[A-Za-z0-9]{1,10}")) } ?: "txt"
        return "ForgeAI-$nonce.$ext"
    }

    fun live(createdAt: Long, now: Long): Boolean = createdAt >= 0L && now >= createdAt && now - createdAt <= MAX_AGE_MS
}
