package com.forgeai.app

/** Fixed foreground diagnostics; no arbitrary executable, shell, path, or arguments. */
object TermuxPolicy {
    const val PACKAGE = "com.termux"
    const val SERVICE = "com.termux.app.RunCommandService"
    const val PERMISSION = "com.termux.permission.RUN_COMMAND"
    const val HOME = "/data/data/com.termux/files/home"
    private const val BIN = "/data/data/com.termux/files/usr/bin/"
    data class Command(val executable: String, val args: List<String>)
    fun command(id: String): Command = when (id) {
        "pwd" -> Command(BIN + "pwd", emptyList())
        "git" -> Command(BIN + "git", listOf("--version"))
        "node" -> Command(BIN + "node", listOf("--version"))
        "npm" -> Command(BIN + "npm", listOf("--version"))
        "python" -> Command(BIN + "python", listOf("--version"))
        else -> throw IllegalArgumentException("deviceUnavailable")
    }
}
