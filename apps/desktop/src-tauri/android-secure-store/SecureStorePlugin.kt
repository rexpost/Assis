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
import java.util.concurrent.atomic.AtomicBoolean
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
    private val busy = AtomicBoolean(false)
    private fun gateMode(): Int {
        val target = AtomicFile(gate)
        if (!present(target)) return 0
        return target.readFully().single().toInt().also { require(it == 1 || it == 2) }
    }
    private fun present(target: AtomicFile): Boolean = target.baseFile.exists() || File(target.baseFile.path + ".bak").exists()
    private fun keyAlias(name: String, mode: Int) = if (mode == 2) "$name.bound" else name
    private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private fun alias(ref: String): String {
        require(ref.length in 1..512)
        return "forgeai.v1." + MessageDigest.getInstance("SHA-256").digest(ref.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
    private fun file(name: String) = AtomicFile(File(dir, "$name.bin"))
    private fun newKey(name: String, bound: Boolean): SecretKey {
        fun generate(strong: Boolean): SecretKey {
            val builder = KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true)
            if (bound) {
                builder.setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true)
                if (Build.VERSION.SDK_INT >= 30) builder.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
                else {
                    @Suppress("DEPRECATION")
                    builder.setUserAuthenticationValidityDurationSeconds(-1)
                }
            }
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
    private class MissingKey : Exception()
    private fun reject(invoke: Invoke, code: String) { busy.set(false); invoke.reject(code) }
    private fun complete(invoke: Invoke, action: () -> JSObject) {
        try { val result = action(); busy.set(false); invoke.resolve(result) }
        catch (ignored: KeyPermanentlyInvalidatedException) { reject(invoke, "secretKeyInvalidated") }
        catch (ignored: AEADBadTagException) { reject(invoke, "secretKeyInvalidated") }
        catch (ignored: UnrecoverableKeyException) { reject(invoke, "secretKeyInvalidated") }
        catch (ignored: MissingKey) { reject(invoke, "secretKeyInvalidated") }
        catch (ignored: Exception) { reject(invoke, "secretStorageUnavailable") }
    }
    private fun start(invoke: Invoke, action: () -> Unit) {
        worker.execute {
            // Serialize ordinary operations; only reject if an interactive prompt
            // is still outstanding. Otherwise concurrent startup reads would fail.
            if (!busy.compareAndSet(false, true)) { invoke.reject("secretAuthenticationFailed"); return@execute }
            try { action() }
            catch (ignored: KeyPermanentlyInvalidatedException) { reject(invoke, "secretKeyInvalidated") }
            catch (ignored: UnrecoverableKeyException) { reject(invoke, "secretKeyInvalidated") }
            catch (ignored: MissingKey) { reject(invoke, "secretKeyInvalidated") }
            catch (ignored: Exception) { reject(invoke, "secretStorageUnavailable") }
        }
    }
    // Mode 1 is the legacy app-level gate. Mode 2 always requires a strong
    // biometric and, for encryption/decryption, the actual Keystore cipher.
    private fun authorize(invoke: Invoke, mode: Int, cipher: Cipher? = null, action: (Cipher?) -> JSObject) {
        if (mode == 0) { complete(invoke) { action(cipher) }; return }
        host.runOnUiThread {
            val activity = host as? FragmentActivity
            val allowed = if (mode == 2) BiometricManager.Authenticators.BIOMETRIC_STRONG else
                BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
            if (activity == null || BiometricManager.from(host).canAuthenticate(allowed) != BiometricManager.BIOMETRIC_SUCCESS) {
                reject(invoke, "secretAuthenticationFailed"); return@runOnUiThread
            }
            try {
                val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(host), object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        val authenticated = result.cryptoObject?.cipher
                        if (cipher != null && authenticated == null) { reject(invoke, "secretAuthenticationFailed"); return }
                        worker.execute { complete(invoke) { action(authenticated ?: cipher) } }
                    }
                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) { reject(invoke, "secretAuthenticationFailed") }
                })
                val info = BiometricPrompt.PromptInfo.Builder().setTitle(host.getString(R.string.forge_secure_prompt)).setAllowedAuthenticators(allowed)
                if (mode == 2) info.setNegativeButtonText(host.getString(android.R.string.cancel))
                if (cipher != null && mode == 2) prompt.authenticate(info.build(), BiometricPrompt.CryptoObject(cipher))
                else prompt.authenticate(info.build())
            } catch (ignored: Exception) { reject(invoke, "secretAuthenticationFailed") }
        }
    }
    @Command
    fun get(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        start(invoke) {
            val mode = gateMode(); val name = alias(args.key); val target = file(name)
            if (!present(target)) { complete(invoke) { JSObject().apply { put("value", JSONObject.NULL) } }; return@start }
            val bytes = target.readFully()
            if (bytes.size < 29 || bytes[0] != (if (mode == 2) 2 else 1).toByte()) throw MissingKey()
            val key = store().getKey(keyAlias(name, mode), null) as? SecretKey ?: throw MissingKey()
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(1, 13)))
            authorize(invoke, mode, if (mode == 2) cipher else null) { authorized ->
                val active = authorized ?: cipher
                active.updateAAD(args.key.toByteArray(Charsets.UTF_8))
                val value = active.doFinal(bytes.copyOfRange(13, bytes.size)).toString(Charsets.UTF_8)
                JSObject().apply { put("value", value) }
            }
        }
    }
    @Command
    fun set(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        start(invoke) {
            val mode = gateMode(); val name = alias(args.key); val value = requireNotNull(args.value); require(value.length <= 65536)
            val keyName = keyAlias(name, mode)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            val key = store().getKey(keyName, null) as? SecretKey ?: newKey(keyName, mode == 2)
            try { cipher.init(Cipher.ENCRYPT_MODE, key) }
            catch (ignored: KeyPermanentlyInvalidatedException) {
                // Never delete an invalidated key implicitly. Explicit remove, then replace.
                throw MissingKey()
            }
            authorize(invoke, mode, if (mode == 2) cipher else null) { authorized ->
                val active = authorized ?: cipher
                active.updateAAD(args.key.toByteArray(Charsets.UTF_8))
                val encrypted = active.doFinal(value.toByteArray(Charsets.UTF_8)); require(active.iv.size == 12)
                atomicWrite(file(name), byteArrayOf((if (mode == 2) 2 else 1).toByte()) + active.iv + encrypted)
                JSObject()
            }
        }
    }
    @Command
    fun delete(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        start(invoke) {
            val name = alias(args.key); val mode = gateMode()
            authorize(invoke, mode) { store().deleteEntry(keyAlias(name, mode)); file(name).delete(); check(!present(file(name))); JSObject() }
        }
    }
    @Command
    fun has(invoke: Invoke) {
        val args = invoke.parseArgs(SecretArgs::class.java)
        start(invoke) { complete(invoke) {
            val name = alias(args.key); val exists = present(file(name))
            if (exists && !store().containsAlias(keyAlias(name, gateMode()))) throw MissingKey()
            JSObject().apply { put("value", exists) }
        } }
    }
    @Command
    fun authStatus(invoke: Invoke) { start(invoke) { complete(invoke) { JSObject().apply { put("value", gateMode() != 0) } } } }
    @Command
    fun setAuth(invoke: Invoke) {
        val args = invoke.parseArgs(AuthArgs::class.java)
        start(invoke) {
            val mode = gateMode(); val next = if (args.enabled) 2 else 0
            if (mode == next) { complete(invoke) { JSObject() }; return@start }
            // No destructive migration: the user must export/remove existing credentials
            // (including Memory) before changing protection. Legacy mode stays intact.
            if (dir.listFiles()?.any { it.name.endsWith(".bin") || it.name.endsWith(".bin.bak") || it.name.endsWith(".bin.new") } != false) {
                reject(invoke, "secretLockRequiresEmptyStore"); return@start
            }
            authorize(invoke, if (next == 2 || mode == 2) 2 else 1) {
                // Remove orphaned aliases so a cancelled write cannot reuse an old key.
                val keys = store(); val aliases = keys.aliases()
                val stale = mutableListOf<String>()
                while (aliases.hasMoreElements()) { val name = aliases.nextElement(); if (name.startsWith("forgeai.v1.")) stale.add(name) }
                for (name in stale) keys.deleteEntry(name)
                if (next == 2) atomicWrite(AtomicFile(gate), byteArrayOf(2)) else { AtomicFile(gate).delete(); check(!present(AtomicFile(gate))) }
                JSObject()
            }
        }
    }
}
