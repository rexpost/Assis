package com.forgeai.app

import android.app.Activity
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.StrongBoxUnavailableException
import android.util.AtomicFile
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import java.security.UnrecoverableKeyException
import java.util.concurrent.Executors
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

@InvokeArg
class SecretArgs { lateinit var key: String; var value: String? = null }
@InvokeArg
class AuthArgs { var enabled: Boolean = false }

@TauriPlugin
class SecureStorePlugin(private val host: Activity) : Plugin(host) {
    private val worker = Executors.newSingleThreadExecutor()
    private val dir = File(host.noBackupFilesDir, "secure-store-v1").apply { mkdirs() }
    private val gate = File(dir, "authentication-required")
    private var prompting = false
    private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private fun alias(ref: String): String {
        require(ref.length in 1..512)
        return "forgeai.v1." + MessageDigest.getInstance("SHA-256").digest(ref.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
    private fun file(name: String) = AtomicFile(File(dir, "$name.bin"))
    private fun newKey(name: String): SecretKey {
        fun generate(strong: Boolean): SecretKey {
            val builder = KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true)
            if (Build.VERSION.SDK_INT >= 28 && strong) builder.setIsStrongBoxBacked(true)
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(builder.build()) }.generateKey()
        }
        if (Build.VERSION.SDK_INT >= 28) {
            try { return generate(true) } catch (ignored: StrongBoxUnavailableException) { /* hardware fallback */ }
        }
        return generate(false)
    }
    private fun atomicWrite(target: AtomicFile, data: ByteArray) {
        val stream = target.startWrite()
        try { stream.write(data); target.finishWrite(stream) }
        catch (e: Exception) { target.failWrite(stream); throw e }
    }
    private fun execute(invoke: Invoke, action: () -> JSObject) {
        worker.execute {
            try { invoke.resolve(action()) }
            catch (ignored: KeyPermanentlyInvalidatedException) { invoke.reject("secretKeyInvalidated") }
            catch (ignored: AEADBadTagException) { invoke.reject("secretKeyInvalidated") }
            catch (ignored: UnrecoverableKeyException) { invoke.reject("secretKeyInvalidated") }
            catch (ignored: MissingKey) { invoke.reject("secretKeyInvalidated") }
            catch (ignored: Exception) { invoke.reject("secretStorageUnavailable") }
        }
    }
    private class MissingKey : Exception()
    // Interactive app-level gate. No cached authentication or silent fallback.
    private fun guarded(invoke: Invoke, force: Boolean = false, action: () -> JSObject) {
        host.runOnUiThread {
            if (!force && !gate.exists()) { execute(invoke, action); return@runOnUiThread }
            val activity = host as? FragmentActivity
            if (activity == null || prompting) { invoke.reject("secretAuthenticationFailed"); return@runOnUiThread }
            val allowed = BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
            if (BiometricManager.from(host).canAuthenticate(allowed) != BiometricManager.BIOMETRIC_SUCCESS) {
                invoke.reject("secretAuthenticationFailed"); return@runOnUiThread
            }
            prompting = true
            try {
                val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(host), object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { prompting = false; execute(invoke, action) }
                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) { prompting = false; invoke.reject("secretAuthenticationFailed") }
                })
                prompt.authenticate(BiometricPrompt.PromptInfo.Builder().setTitle(host.getString(R.string.forge_secure_prompt)).setAllowedAuthenticators(allowed).build())
            } catch (ignored: Exception) { prompting = false; invoke.reject("secretAuthenticationFailed") }
        }
    }
    @Command
    fun get(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        guarded(invoke) {
            val name = alias(args.key); val target = file(name)
            if (!target.baseFile.exists()) JSObject().apply { put("value", JSONObject.NULL) }
            else {
                val bytes = target.readFully(); if (bytes.size < 29 || bytes[0] != 1.toByte()) throw MissingKey()
                val key = store().getKey(name, null) as? SecretKey ?: throw MissingKey()
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(1, 13)))
                cipher.updateAAD(args.key.toByteArray(Charsets.UTF_8))
                val value = cipher.doFinal(bytes.copyOfRange(13, bytes.size)).toString(Charsets.UTF_8)
                JSObject().apply { put("value", value) }
            }
        }
    }
    @Command
    fun set(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        guarded(invoke) {
            val name = alias(args.key); val value = requireNotNull(args.value); require(value.length <= 65536)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            val key = store().getKey(name, null) as? SecretKey ?: newKey(name)
            try { cipher.init(Cipher.ENCRYPT_MODE, key) }
            catch (ignored: KeyPermanentlyInvalidatedException) {
                // Explicit replacement only: a read never generates/replaces a key.
                store().deleteEntry(name); cipher.init(Cipher.ENCRYPT_MODE, newKey(name))
            }
            cipher.updateAAD(args.key.toByteArray(Charsets.UTF_8))
            val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8)); require(cipher.iv.size == 12)
            atomicWrite(file(name), byteArrayOf(1) + cipher.iv + encrypted)
            JSObject()
        }
    }
    @Command
    fun delete(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        guarded(invoke) {
            val name = alias(args.key); store().deleteEntry(name); file(name).delete(); JSObject()
        }
    }
    @Command
    fun has(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        execute(invoke) {
            val name = alias(args.key); val exists = file(name).baseFile.exists()
            if (exists && !store().containsAlias(name)) throw MissingKey()
            JSObject().apply { put("value", exists) }
        }
    }
    @Command
    fun authStatus(invoke: Invoke) { execute(invoke) { JSObject().apply { put("value", gate.exists()) } } }
    @Command
    fun setAuth(invoke: Invoke) {
        val args = invoke.parseArgs(AuthArgs::class.java)
        guarded(invoke, true) {
            if (args.enabled) atomicWrite(AtomicFile(gate), byteArrayOf(1)) else { AtomicFile(gate).delete(); check(!gate.exists()) }
            JSObject()
        }
    }
}
