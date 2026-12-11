package com.forgeai.app

fun main() {
    check(TermuxPolicy.command("pwd").args.isEmpty())
    for (name in listOf("git", "node", "npm", "python")) {
        val command = TermuxPolicy.command(name)
        check(command.executable == "/data/data/com.termux/files/usr/bin/$name")
        check(command.args == listOf("--version"))
    }
    for (name in listOf("", "sh", "git status", "git;pwd", "../git", "/bin/sh", "node\n", "git\u202e")) {
        check(runCatching { TermuxPolicy.command(name) }.isFailure)
    }
    println("TermuxPolicy tests passed")
}
