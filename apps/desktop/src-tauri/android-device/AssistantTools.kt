package com.forgeai.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.telecom.TelecomManager
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer

/** Contacts, calls and SMS for the assistant. No focus or confirmation gate: the user's request is the approval. */
object AssistantTools {
    /** Literal: the field is API 26+, while the permission is only requested on API 28+. */
    const val ANSWER_PHONE_CALLS = "android.permission.ANSWER_PHONE_CALLS"
    data class Contact(val name: String, val numbers: List<String>)

    private fun has(context: Context, permission: String) = ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    /** Lower-case, unify Arabic/Persian letter and digit variants, drop diacritics and ZWNJ so Persian names match. */
    fun normalize(value: String): String {
        val mapped = buildString {
            for (ch in value.lowercase()) append(when (ch) {
                'ي', 'ى' -> 'ی'; 'ك' -> 'ک'; 'ة' -> 'ه'; 'أ', 'إ', 'ٱ' -> 'ا'; 'ؤ' -> 'و'; '\u200c', '\u200f', '\u200e', '_', '-', '.' -> ' '
                in '۰'..'۹' -> '0' + (ch - '۰'); in '٠'..'٩' -> '0' + (ch - '٠')
                else -> ch
            })
        }
        return Normalizer.normalize(mapped, Normalizer.Form.NFKD).filter { Character.getType(it) != Character.NON_SPACING_MARK.toInt() }.replace(Regex("\\s+"), " ").trim()
    }

    fun cleanNumber(value: String): String {
        val digits = normalize(value).filter { it.isDigit() || it == '+' }
        return (if (digits.startsWith("+")) "+" else "") + digits.filter { it.isDigit() }
    }

    fun allContacts(context: Context): List<Contact> {
        check(has(context, Manifest.permission.READ_CONTACTS)) { "devicePermissionDenied" }
        val byId = LinkedHashMap<Long, Pair<String, LinkedHashSet<String>>>()
        context.contentResolver.query(Phone.CONTENT_URI, arrayOf(Phone.CONTACT_ID, Phone.DISPLAY_NAME, Phone.NUMBER), null, null, "${Phone.DISPLAY_NAME} COLLATE NOCASE ASC")?.use {
            while (it.moveToNext()) {
                val number = cleanNumber(it.getString(2) ?: "")
                if (number.count { c -> c.isDigit() } < 3) continue
                byId.getOrPut(it.getLong(0)) { (it.getString(1) ?: "") to LinkedHashSet() }.second.add(number)
            }
        } ?: error("contacts unavailable")
        return byId.values.map { Contact(it.first, it.second.toList()) }
    }

    /** Empty query or "*" lists everyone; otherwise every query word must occur in the normalized name. Exact matches win. */
    fun find(context: Context, query: String): List<Contact> {
        val all = allContacts(context)
        val needle = normalize(query)
        if (needle.isEmpty() || needle == "*") return all
        val words = needle.split(' ')
        val hits = all.filter { c -> val n = normalize(c.name); words.all { n.contains(it) } }
        val exact = hits.filter { normalize(it.name) == needle }
        if (exact.isNotEmpty()) return exact
        val byNumber = if (needle.any { it.isDigit() }) all.filter { c -> c.numbers.any { it.contains(cleanNumber(needle)) } } else emptyList()
        return if (hits.isNotEmpty()) hits else byNumber
    }

    fun toJson(contacts: List<Contact>): JSONArray = JSONArray().also { rows ->
        contacts.forEach { rows.put(JSONObject().put("name", it.name).put("numbers", JSONArray(it.numbers))) }
    }

    @SuppressLint("MissingPermission")
    fun call(context: Context, rawNumber: String) {
        val number = cleanNumber(rawNumber)
        require(number.count { it.isDigit() } >= 3) { "deviceInvalidNumber" }
        check(has(context, Manifest.permission.CALL_PHONE)) { "devicePermissionDenied" }
        val uri = Uri.fromParts("tel", number, null)
        try {
            context.getSystemService(TelecomManager::class.java).placeCall(uri, Bundle())
        } catch (ignored: Exception) {
            context.startActivity(Intent(Intent.ACTION_CALL, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    @SuppressLint("MissingPermission", "NewApi") // Guarded by the API 28 check below.
    fun endCall(context: Context): Boolean {
        check(Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) { "deviceUnavailable" }
        check(has(context, ANSWER_PHONE_CALLS)) { "devicePermissionDenied" }
        return context.getSystemService(TelecomManager::class.java).endCall()
    }

    @SuppressLint("MissingPermission")
    fun sms(context: Context, rawNumber: String, text: String) {
        val number = cleanNumber(rawNumber)
        require(number.count { it.isDigit() } >= 3 && text.isNotBlank()) { "deviceInvalidNumber" }
        check(has(context, Manifest.permission.SEND_SMS)) { "devicePermissionDenied" }
        val manager = if (Build.VERSION.SDK_INT >= 31) context.getSystemService(SmsManager::class.java) else @Suppress("DEPRECATION") SmsManager.getDefault()
        val parts = manager.divideMessage(text)
        if (parts.size > 1) manager.sendMultipartTextMessage(number, null, parts, null, null) else manager.sendTextMessage(number, null, text, null, null)
    }
}
