package com.forgeai.app

/** Shared limits for foreground speech, independent of the installed engine. */
object VoicePolicy {
    private val languages = mapOf("en" to "en-US", "fa" to "fa-IR", "ar" to "ar", "tr" to "tr-TR", "ru" to "ru-RU", "zh-CN" to "zh-CN", "es" to "es", "fr" to "fr-FR", "de" to "de-DE", "hi" to "hi-IN", "ur" to "ur-PK", "pt-BR" to "pt-BR")
    const val MAX_TEXT = 1200
    const val LISTEN_TIMEOUT_MS = 30_000L
    const val SPEAK_TIMEOUT_MS = 120_000L
    fun language(value: String): String = requireNotNull(languages[value])
    fun speechText(value: String): String {
        require(value.isNotBlank() && value.length <= MAX_TEXT)
        require(value.none { Character.isISOControl(it) && it != '\n' && it != '\t' && it != '\r' })
        return value
    }
}

/** Match releases to the exact press, including release-before-start IPC ordering. */
class PushReleasePolicy {
    private val released = LinkedHashSet<String>()
    fun valid(token: String): Boolean = token.length == 32 && token.all { it in '0'..'9' || it in 'a'..'f' }
    fun remember(token: String) {
        require(valid(token))
        released.add(token)
        while (released.size > 32) released.remove(released.first())
    }
    fun canStart(token: String): Boolean = valid(token) && token !in released
}
