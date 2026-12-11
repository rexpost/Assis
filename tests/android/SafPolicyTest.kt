package com.forgeai.app

import java.io.ByteArrayInputStream

fun main() {
    check(SafPolicy.segments(".", true).isEmpty())
    check(SafPolicy.segments("src/main.kt", false) == listOf("src", "main.kt"))
    for (path in listOf("../x", "/x", "x//y", "x\\y", "x:y", ".", "a/..", "a/", "a\u202Eb", "a\u0000b", "x.")) {
        check(runCatching { SafPolicy.segments(path, false) }.isFailure) { path }
    }
    val plain = "یک\n二\nthree"
    check(SafPolicy.boundedText(ByteArrayInputStream(plain.toByteArray())) == plain)
    check(SafPolicy.range(plain, 2, 1) == listOf("二"))
    check(SafPolicy.search(plain, "three") == listOf(SafPolicy.Match(3, "three")))
    check(runCatching { SafPolicy.boundedText(ByteArrayInputStream(ByteArray(SafPolicy.MAX_BYTES + 1) { 65 })) }.isFailure)
    check(SafPolicy.boundedText(ByteArrayInputStream(ByteArray(SafPolicy.MAX_BYTES) { 65 })).length == SafPolicy.MAX_BYTES)
    check(runCatching { SafPolicy.boundedText(ByteArrayInputStream(byteArrayOf(0))) }.isFailure)
    check(runCatching { SafPolicy.boundedText(ByteArrayInputStream(byteArrayOf(0xc3.toByte(), 0x28))) }.isFailure)
    check(SafPolicy.search("a\n".repeat(500), "a").size == SafPolicy.MAX_MATCHES)
    check(SafPolicy.search("a".repeat(20000), "aa").single().text.length < 500)
    check(runCatching { SafPolicy.range(plain, 0, 1) }.isFailure)
    check(SafPolicy.validName("فایل‌من.txt"))
    check(SafPolicy.search("a".repeat(500), "a", 1).size == 1)
    val cache = SafVersionCache<String>(1024, 2)
    cache.set("a", "v1", "one", 6)
    cache.set("b", "v1", "two", 6)
    check(cache.get("a", "v1") == "one")
    cache.set("c", "v1", "three", 10)
    check(cache.get("b", "v1") == null)
    check(cache.get("a", "v2") == null && cache.get("a", "v1") == null)
    cache.set("large", "v1", "large", 1024)
    check(cache.get("large", "v1") == null)
    cache.clear()
    check(cache.get("c", "v1") == null)
    println("SAF pure policy and version-cache tests passed")
}
