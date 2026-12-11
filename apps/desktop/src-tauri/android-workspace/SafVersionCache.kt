package com.forgeai.app

/** Foreground memory-only LRU. A caller must first verify the actual provider version. */
internal class SafVersionCache<T>(private val maxBytes: Int, private val maxEntries: Int) {
    private data class Item<T>(val version: String, val value: T, val bytes: Int)
    private val values = LinkedHashMap<String, Item<T>>(16, 0.75f, true)
    private var used = 0
    init { require(maxBytes > 0 && maxEntries > 0) }
    fun get(key: String, version: String): T? {
        val item = values[key] ?: return null
        if (item.version != version) { invalidate(key); return null }
        return item.value
    }
    fun set(key: String, version: String, value: T, bytes: Int) {
        require(bytes >= 0)
        invalidate(key)
        val size = bytes.toLong() + 2L * (key.length + version.length) + 128L
        if (size > maxBytes) return
        val weight = size.toInt()
        values[key] = Item(version, value, weight)
        used += weight
        while (used > maxBytes || values.size > maxEntries) invalidate(values.keys.first())
    }
    private fun invalidate(key: String) { values.remove(key)?.let { used -= it.bytes } }
    fun clear() { values.clear(); used = 0 }
}
