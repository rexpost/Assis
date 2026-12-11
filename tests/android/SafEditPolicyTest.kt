package com.forgeai.app

import java.io.ByteArrayInputStream
import java.util.UUID

fun main() {
    val source = "\uFEFFالف\r\n🌍"
    val changed = "\uFEFFالف\r\n🌎"
    val bytes = source.toByteArray(Charsets.UTF_8)
    check(SafEditPolicy.read(ByteArrayInputStream(bytes)) == source)
    check(SafEditPolicy.encode(source).contentEquals(bytes))
    check(SafEditPolicy.hash("abc") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    SafEditPolicy.verifiedChange(source, SafEditPolicy.hash(source), changed, SafEditPolicy.hash(changed))
    check(runCatching { SafEditPolicy.verifiedChange(source, SafEditPolicy.hash(changed), changed, SafEditPolicy.hash(changed)) }.isFailure)
    check(runCatching { SafEditPolicy.verifiedChange(source, SafEditPolicy.hash(source), source, SafEditPolicy.hash(source)) }.isFailure)
    check(runCatching { SafEditPolicy.encode("\uD800") }.isFailure)
    check(runCatching { SafEditPolicy.encode("\u0000") }.isFailure)
    check(runCatching { SafEditPolicy.read(ByteArrayInputStream(byteArrayOf(0xc3.toByte(), 0x28))) }.isFailure)
    check(runCatching { SafEditPolicy.read(ByteArrayInputStream(ByteArray(SafEditPolicy.MAX_BYTES + 1) { 65 })) }.isFailure)
    check(SafEditPolicy.read(ByteArrayInputStream(ByteArray(SafEditPolicy.MAX_BYTES) { 65 })).length == SafEditPolicy.MAX_BYTES)
    check(runCatching { SafEditPolicy.encode("🌍".repeat(SafEditPolicy.MAX_BYTES)) }.isFailure)
    check(!SafEditPolicy.restoringCheckpoint(null, null, changed, SafEditPolicy.hash(changed)))
    check(SafEditPolicy.restoringCheckpoint(source, SafEditPolicy.hash(source), source, SafEditPolicy.hash(source)))
    check(runCatching { SafEditPolicy.restoringCheckpoint(source, SafEditPolicy.hash(source), changed, SafEditPolicy.hash(changed)) }.isFailure)
    check(runCatching { SafEditPolicy.restoringCheckpoint(source, null, source, SafEditPolicy.hash(source)) }.isFailure)
    check(runCatching { SafEditPolicy.restoringCheckpoint(null, null, source, SafEditPolicy.hash(changed)) }.isFailure)
    check(runCatching { SafEditPolicy.restoringCheckpoint(source, SafEditPolicy.hash(changed), source, SafEditPolicy.hash(source)) }.isFailure)
    val nonce = UUID.fromString("12345678-1234-1234-1234-123456789abc")
    check(SafEditPolicy.suggestedName("src.kt", nonce) == "ForgeAI-$nonce.kt")
    check(SafEditPolicy.suggestedName("bad.🌍", nonce) == "ForgeAI-$nonce.txt")
    check(SafEditPolicy.live(10, 10 + SafEditPolicy.MAX_AGE_MS))
    check(!SafEditPolicy.live(10, 11 + SafEditPolicy.MAX_AGE_MS) && !SafEditPolicy.live(10, 9))
    println("SAF exact-byte edit copy policy tests passed")
}
