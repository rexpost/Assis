package com.forgeai.app

fun main() {
    check(VoicePolicy.language("fa") == "fa-IR")
    check(VoicePolicy.language("en") == "en-US")
    for (language in listOf("ar", "tr", "ru", "zh-CN", "es", "fr", "de", "hi", "ur", "pt-BR")) check(VoicePolicy.language(language).isNotBlank())
    for (language in listOf("", "fa-IR", "unknown", "en\n")) check(runCatching { VoicePolicy.language(language) }.isFailure)
    check(VoicePolicy.speechText("سلام\nHello") == "سلام\nHello")
    check(VoicePolicy.speechText("a".repeat(1200)).length == 1200)
    for (text in listOf("", " ", "a".repeat(1201), "a\u0000b", "a\u001bb")) check(runCatching { VoicePolicy.speechText(text) }.isFailure)
    check(VoicePolicy.LISTEN_TIMEOUT_MS == 30_000L)
    val presses = PushReleasePolicy()
    val a = "a".repeat(32)
    val b = "b".repeat(32)
    check(presses.canStart(a) && presses.canStart(b))
    presses.remember(a)
    check(!presses.canStart(a) && presses.canStart(b))
    check(!presses.canStart("x".repeat(32)))
    check(runCatching { presses.remember("short") }.isFailure)
    for (n in 0..40) presses.remember(n.toString(16).padStart(32, '0'))
    check(!presses.canStart("28".padStart(32, '0')))
    println("VoicePolicy tests passed")
}
