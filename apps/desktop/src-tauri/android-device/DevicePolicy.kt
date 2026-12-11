package com.forgeai.app

/** Restrict dial intents to ordinary numbers; no MMI, post-dial or URI syntax. */
object DevicePolicy {
    fun dialNumber(value: String): String {
        require(value.length in 1..64)
        val number = buildString {
            for (char in value) {
                when (char) {
                    in '0'..'9' -> append(char)
                    '+' -> { require(isEmpty()); append(char) }
                    ' ', '-', '(', ')' -> Unit
                    else -> throw IllegalArgumentException("deviceInvalidNumber")
                }
            }
        }
        require(number.matches(Regex("\\+?[0-9]{3,20}")))
        return number
    }
    // Direct calls are intentionally narrower than dialer handoff. No short codes.
    data class DirectTarget(val name: String, val number: String)
    fun directTarget(name: String, number: String): DirectTarget {
        val safeName = name.trim()
        require(safeName.length in 1..120 && safeName.none { Character.isISOControl(it) || Character.getType(it) == Character.FORMAT.toInt() })
        val safeNumber = dialNumber(number)
        require(safeNumber.count { it in '0'..'9' } >= 7)
        return DirectTarget(safeName, safeNumber)
    }
    fun query(value: String): String {
        val trimmed = value.trim()
        require(trimmed.length in 1..100 && trimmed.none { Character.isISOControl(it) || Character.getType(it) == Character.FORMAT.toInt() })
        return trimmed
    }
}

/** Foreground one-time capability; the caller must separately check actual permission and focus. */
internal class DirectCallReview {
    data class Ticket(val token: String, val target: DevicePolicy.DirectTarget, val epoch: Long, val expires: Long)
    private var pending: Ticket? = null
    fun clear() { pending = null }
    fun issue(target: DevicePolicy.DirectTarget, epoch: Long, now: Long): Ticket =
        Ticket(java.util.UUID.randomUUID().toString(), target, epoch, now + 30_000L).also { pending = it }
    fun consume(token: String, epoch: Long, now: Long): DevicePolicy.DirectTarget? {
        val current = pending
        pending = null
        return current?.takeIf { it.token == token && it.epoch == epoch && now < it.expires }?.target
    }
}
