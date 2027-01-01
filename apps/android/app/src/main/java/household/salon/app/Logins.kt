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

/** The logins' keys, each under a name of its own. Android's Keystore in the app, memory in a unit test. */
internal interface KeyRing {
    /** Null: there is none. Throws when Android can't say, or the key is damaged. */
    fun find(name: String): SecretKey?

    /** A new key. Never for a name that has one: Android 8 to 11 delete that one first, and may then refuse. */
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

    private val store get() = KeyStore.getInstance(PROVIDER).apply { load(null) }

    override fun find(name: String) = store.getKey(PREFIX + name, null) as? SecretKey

    override fun make(name: String): SecretKey = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER).run {
        init(
            KeyGenParameterSpec.Builder(PREFIX + name, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build(),
        )
        generateKey()
    }

    override fun drop(name: String) = store.deleteEntry(PREFIX + name)

    override fun dropAll() = store.run {
        aliases().toList().filter { it.startsWith(PREFIX) }.forEach(::deleteEntry)
    }
}

/**
 * The accounts' logins (ADR-0021 §10; AND-03b): one file and one key for each account, so that what goes
 * wrong with one never touches another. Not on the main thread: a Keystore can take its time.
 *
 * A file is a version, its key's name, the IV's length, the IV, then the login under AES-GCM. The IV is the
 * cipher's own. The account's id goes in as associated data: a file moved to another account's place doesn't
 * open there. Nothing here ever falls back to plain text, and nothing says why it failed.
 *
 * Each writing makes a key of its own, and the one before it goes only once the new file is in its place:
 * until then, whatever fails, the login that was there still opens. A key's name is drawn at random, because
 * Android writes it in its own log (Android 11 does, each time a key goes).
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
        val file = File(folder, account)
        val old = keyOf(file)
        twice {
            val key = UUID.randomUUID().toString()
            try {
                writeWhole(file, seal(account, key, text))
            } catch (refused: Exception) {
                dropUnused(key)
                throw refused
            }
        }
        dropUnused(old)
    }

    fun delete(account: String) {
        val file = File(folder, account)
        val old = keyOf(file)
        for (each in listOf(file, File(folder, "$account.new"))) Files.deleteIfExists(each.toPath())
        dropUnused(old)
    }

    fun clear() {
        for (file in folder.listFiles().orEmpty()) Files.deleteIfExists(file.toPath())
        quietly { keys.dropAll() }
    }

    /** The name of the key that [file] needs. Null: no file, or not one of ours. */
    private fun keyOf(file: File): String? = try {
        file.readBytes().takeIf { it.size > SEALED_AT && it[0] == VERSION }?.let { String(it, 1, KEY_CHARS) }
    } catch (_: IOException) {
        null
    }

    /** Once no login needs it. One that Android keeps all the same opens nothing any more. */
    private fun dropUnused(key: String?) {
        val logins = folder.listFiles().orEmpty().filter { it.extension != "new" }
        if (key != null && logins.none { keyOf(it) == key }) quietly { keys.drop(key) }
    }

    private fun quietly(drop: () -> Unit) = try {
        drop()
    } catch (_: Exception) {
        // It is the file that matters.
    }

    private fun seal(account: String, name: String, text: ByteArray): ByteArray = Cipher.getInstance(AES_GCM).run {
        init(Cipher.ENCRYPT_MODE, keys.make(name))
        val fresh = iv
        updateAAD(bound(account))
        byteArrayOf(VERSION) + name.toByteArray() + fresh.size.toByte() + fresh + doFinal(text)
    }

    private fun unseal(account: String, record: ByteArray): JSONObject = Cipher.getInstance(AES_GCM).run {
        if (record.size < SEALED_AT || record[0] != VERSION) throw IOException()
        val sealed = SEALED_AT + record[SEALED_AT - 1]
        if (sealed !in SEALED_AT..record.size) throw IOException()
        val key = keys.find(String(record, 1, KEY_CHARS)) ?: throw GeneralSecurityException()
        init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, record, SEALED_AT, sealed - SEALED_AT))
        updateAAD(bound(account))
        JSONObject(String(doFinal(record, sealed, record.size - sealed)))
    }

    private fun bound(account: String) = "salon login $VERSION $account".toByteArray()

    /** A Keystore can refuse for a moment, so it is asked again a moment later. */
    private fun <T> twice(work: () -> T): T = try {
        work()
    } catch (_: Exception) {
        Thread.sleep(AGAIN_MS)
        work()
    }

    private companion object {
        const val VERSION: Byte = 1
        const val AES_GCM = "AES/GCM/NoPadding"
        const val TAG_BITS = 128
        const val AGAIN_MS = 200L

        /** A UUID's letters. */
        const val KEY_CHARS = 36

        /** Where the IV starts: after the version, the key's name and the IV's length. */
        const val SEALED_AT = 1 + KEY_CHARS + 1
        val FIELDS = listOf("username", "password", "mac", "token")
    }
}
