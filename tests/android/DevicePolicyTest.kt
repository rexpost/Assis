package com.forgeai.app

fun main() {
    check(DevicePolicy.dialNumber("+49 (30) 123-456") == "+4930123456")
    check(DevicePolicy.dialNumber("112") == "112")
    for (number in listOf("*123#", "123,456", "tel:123", "123;456", "12+34", "12", "123\n456", "123\u202e456", "123456789012345678901")) {
        check(runCatching { DevicePolicy.dialNumber(number) }.isFailure)
    }
    check(DevicePolicy.directTarget(" علی ", "+49 (30) 123456").number == "+4930123456")
    for (name in listOf("", " ", "x\ny", "x\u202ey", "x".repeat(121))) check(runCatching { DevicePolicy.directTarget(name, "123456789") }.isFailure)
    for (number in listOf("112", "911", "123456", "*123#", "1234567;89")) check(runCatching { DevicePolicy.directTarget("Ali", number) }.isFailure)
    check(DevicePolicy.query("  علی  ") == "علی")
    for (query in listOf("", " ", "x\u202ey", "x\ny", "x".repeat(101))) {
        check(runCatching { DevicePolicy.query(query) }.isFailure)
    }
    val reviews = DirectCallReview()
    val target = DevicePolicy.directTarget("Ali", "+49123456789")
    val ticket = reviews.issue(target, 1, 100)
    check(reviews.consume(ticket.token, 1, 101) == target)
    check(reviews.consume(ticket.token, 1, 102) == null)
    val expired = reviews.issue(target, 1, 100)
    check(reviews.consume(expired.token, 1, 30_100) == null)
    val stale = reviews.issue(target, 1, 100)
    check(reviews.consume(stale.token, 2, 101) == null)
    val cancelled = reviews.issue(target, 1, 100)
    reviews.clear()
    check(reviews.consume(cancelled.token, 1, 101) == null)
    val wrong = reviews.issue(target, 1, 100)
    check(reviews.consume("other", 1, 101) == null)
    check(reviews.consume(wrong.token, 1, 102) == null)
    println("DevicePolicy tests passed")
}
