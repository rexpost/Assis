package com.forgeai.app

private class FakeJournal : OrganizerJournal {
    var records = listOf<OrganizerRecord>()
    var failWrite = false
    override fun read() = records.toList()
    override fun write(records: List<OrganizerRecord>) {
        check(!failWrite)
        this.records = records.toList()
    }
}
private class FakeBackend(private val journal: FakeJournal) : OrganizerBackend {
    val files = mutableMapOf("a.txt" to OrganizerStamp("a-id", 3, "a".repeat(64)))
    var calls = 0
    var fail = false
    override fun inspect(shape: OrganizerPolicy.Shape): OrganizerSnapshot {
        organizerCheck(!files.containsKey(shape.destination), "organizerCollision")
        return OrganizerSnapshot(shape, shape.sourceParent, shape.destinationParent, checkNotNull(files[shape.source]))
    }
    override fun move(expected: OrganizerSnapshot, active: () -> Boolean): OrganizerStamp {
        check(active() && inspect(expected.shape) == expected)
        check(journal.records.any { it.state == "pending" || it.state == "undo_pending" })
        calls++
        val stamp = checkNotNull(files.remove(expected.shape.source)).copy(id = expected.shape.destination)
        files[expected.shape.destination] = stamp
        if (fail) error("provider failed after mutation")
        return stamp
    }
}
fun main() {
    check(OrganizerPolicy.sortDestination("photos/a.JPG") == "Images/a.JPG")
    check(OrganizerPolicy.sortDestination("b.pdf") == "Documents/b.pdf")
    check(OrganizerPolicy.sortDestination("a") == "Other/a")
    check(OrganizerPolicy.shape("a.txt", "b.txt").kind == "rename")
    check(OrganizerPolicy.shape("a.txt", "Docs/a.txt").kind == "move")
    for ((a,b) in listOf("../a" to "b", "a" to "../b", "a" to "a", "a" to "A", "a" to "Docs/b", "a" to "x?", "a" to "/b")) {
        check(runCatching { OrganizerPolicy.shape(a,b) }.isFailure)
    }
    val journal = FakeJournal()
    val backend = FakeBackend(journal)
    val coordinator = OrganizerCoordinator(journal)
    fun plan() = coordinator.prepare(backend, "root", 1, 0, "a.txt", "b.txt", false)
    var review = plan()
    check(backend.calls == 0 && journal.records.isEmpty())
    check(runCatching { coordinator.apply(backend, "root", 2, 1, review.ticket, 1) { true } }.isFailure)
    review = plan()
    check(runCatching { coordinator.apply(backend, "root", 1, OrganizerPolicy.REVIEW_MS, review.ticket, 1) { true } }.isFailure)
    review = plan()
    backend.files["b.txt"] = OrganizerStamp("collision", 4, "b".repeat(64))
    check(runCatching { coordinator.apply(backend, "root", 1, 1, review.ticket, 1) { true } }.isFailure)
    check(backend.calls == 0 && journal.records.isEmpty())
    backend.files.remove("b.txt")
    review = plan()
    val original = checkNotNull(backend.files["a.txt"])
    backend.files["a.txt"] = original.copy(hash = "b".repeat(64))
    check(runCatching { coordinator.apply(backend, "root", 1, 1, review.ticket, 1) { true } }.isFailure)
    backend.files["a.txt"] = original
    review = plan()
    check(runCatching { coordinator.apply(backend, "other-root", 1, 1, review.ticket, 1) { true } }.isFailure)
    review = plan()
    check(runCatching { coordinator.apply(backend, "root", 1, 1, review.ticket, 1) { false } }.isFailure)
    check(backend.calls == 0 && journal.records.isEmpty())
    review = plan()
    journal.failWrite = true
    check(runCatching { coordinator.apply(backend, "root", 1, 1, review.ticket, 1) { true } }.isFailure)
    check(backend.calls == 0)
    journal.failWrite = false
    review = plan()
    check(coordinator.apply(backend, "root", 1, 1, review.ticket, 1) { true }.state == "complete")
    check(backend.calls == 1 && backend.files.containsKey("b.txt"))
    check(runCatching { coordinator.apply(backend, "root", 1, 1, review.ticket, 1) { true } }.isFailure)
    backend.files["a.txt"] = OrganizerStamp("collision", 4, "b".repeat(64))
    check(runCatching { coordinator.prepare(backend, "root", 1, 0, "", "", true) }.isFailure)
    backend.files.remove("a.txt")
    val undo = coordinator.prepare(backend, "root", 1, 0, "", "", true)
    check(undo.snapshot.shape.source == "b.txt" && undo.snapshot.shape.destination == "a.txt")
    check(coordinator.apply(backend, "root", 1, 1, undo.ticket, 1) { true }.state == "undone")
    check(backend.files.containsKey("a.txt") && backend.calls == 2)
    review = plan(); backend.fail = true
    val failure = runCatching { coordinator.apply(backend, "root", 1, 1, review.ticket, 1) { true } }.exceptionOrNull()
    check(failure is OrganizerFailure && failure.code == "organizerRecovery")
    check(journal.records.last().state == "pending" && backend.calls == 3)
    check(runCatching { coordinator.prepare(backend, "root", 1, 0, "b.txt", "c.txt", false) }.isFailure)
    coordinator.acknowledge("root")
    check(journal.records.last().state == "acknowledged")
    println("OrganizerPolicy tests passed")
}
