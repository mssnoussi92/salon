package household.salon.app

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/** The logins' keys, one for each account. Android's Keystore in the app, memory in a unit test. */
internal interface KeyRing {
    /** Null: there is none. Throws when Android can't say, or the key is damaged. */
    fun find(name: String): SecretKey?

    /** A new key, in the place of the one that had this name. */
    fun make(name: String): SecretKey
    fun drop(name: String)
    fun dropAll()
}

/**
 * Keys that never leave Android: the app gets a handle, and asks Android to encrypt and decrypt. They
 * don't ask for the screen's lock: a TV has none, and the login is needed at every start.
 */
internal object AndroidKeyRing : KeyRing {
    private const val PROVIDER = "AndroidKeyStore"
    private const val PREFIX = "login."

    /**
     * A key's name says nothing of the account: Android writes it in its own log (Android 11 does, each time
     * a key goes).
     */
    fun alias(name: String) = PREFIX + UUID.nameUUIDFromBytes(name.toByteArray())

    private val store get() = KeyStore.getInstance(PROVIDER).apply { load(null) }

    override fun find(name: String) = store.getKey(alias(name), null) as? SecretKey

    override fun make(name: String): SecretKey = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER).run {
        init(
            KeyGenParameterSpec.Builder(alias(name), KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build(),
        )
        generateKey()
    }

    override fun drop(name: String) = store.deleteEntry(alias(name))

    override fun dropAll() = store.run {
        aliases().toList().filter { it.startsWith(PREFIX) }.forEach(::deleteEntry)
    }
}

/**
 * The accounts' logins (ADR-0021 §10; AND-03b): one file and one key for each account, so that what goes
 * wrong with one never touches another. Not on the main thread: a Keystore can take its time.
 *
 * A file is a version, the IV's length, the IV, then the login under AES-GCM. The IV is the cipher's own,
 * new at each writing. The account's id goes in as associated data: a file moved to another account's
 * place doesn't open there. Nothing here ever falls back to plain text, and nothing says why it failed.
 */
internal class Logins(private val folder: File, private val keys: KeyRing) {
    /**
     * Null: nothing is kept for this account. Throws when something is and can't be read (its key is
     * gone, Android refuses, the file is damaged): it stays where it is, for the person to type again.
     */
    fun read(account: String): JSONObject? {
        val file = File(folder, account)
        if (!file.exists()) return null
        val record = file.readBytes()
        return twice { unseal(account, record) }
    }

    fun write(account: String, login: Map<*, *>) {
        val known = JSONObject()
        for (field in FIELDS) (login[field] as? String)?.let { known.put(field, it) }
        val text = known.toString().toByteArray()
        val record = try {
            twice { seal(account, keys.find(account) ?: throw GeneralSecurityException(), text) }
        } catch (_: Exception) {
            // No key yet, or one that is of no more use: a new one, for this account alone.
            seal(account, keys.make(account), text)
        }
        writeWhole(File(folder, account), record)
    }

    fun delete(account: String) {
        for (name in listOf(account, "$account.new")) Files.deleteIfExists(File(folder, name).toPath())
        quietly { keys.drop(account) }
    }

    fun clear() {
        for (file in folder.listFiles().orEmpty()) Files.deleteIfExists(file.toPath())
        quietly { keys.dropAll() }
    }

    /** The file is what matters: once it is gone, its key opens nothing. */
    private fun quietly(drop: () -> Unit) = try {
        drop()
    } catch (_: Exception) {
        // The next login of this account makes a new one.
    }

    private fun seal(account: String, key: SecretKey, text: ByteArray): ByteArray = Cipher.getInstance(AES_GCM).run {
        init(Cipher.ENCRYPT_MODE, key)
        val fresh = iv
        updateAAD(bound(account))
        byteArrayOf(VERSION, fresh.size.toByte()) + fresh + doFinal(text)
    }

    private fun unseal(account: String, record: ByteArray): JSONObject = Cipher.getInstance(AES_GCM).run {
        if (record.size < 2 || record[0] != VERSION || record.size < 2 + record[1]) throw IOException()
        val key = keys.find(account) ?: throw GeneralSecurityException()
        val sealed = 2 + record[1]
        init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, record, 2, sealed - 2))
        updateAAD(bound(account))
        JSONObject(String(doFinal(record, sealed, record.size - sealed)))
    }

    private fun bound(account: String) = "salon login $VERSION $account".toByteArray()

    /** A Keystore can refuse for a moment, so it is asked twice. */
    private fun <T> twice(work: () -> T): T = try {
        work()
    } catch (_: Exception) {
        work()
    }

    private companion object {
        const val VERSION: Byte = 1
        const val AES_GCM = "AES/GCM/NoPadding"
        const val TAG_BITS = 128
        val FIELDS = listOf("username", "password", "mac", "token")
    }
}
