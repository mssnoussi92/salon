package household.salon.app

import java.security.KeyStoreException
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/** Keys in memory. What is encrypted with them is encrypted for real. */
internal class FakeKeyRing : KeyRing {
    val keys = mutableMapOf<String, SecretKey>()

    /** So many calls from now on fail, as a Keystore does. */
    var refusals = 0

    private fun <T> asked(answer: () -> T): T {
        if (refusals > 0) {
            refusals -= 1
            throw KeyStoreException("refused for account ${keys.keys}")
        }
        return answer()
    }

    override fun find(name: String) = asked { keys[name] }
    /** As Android 8 to 11: the key that had this name goes first, even when no new one comes. */
    override fun make(name: String): SecretKey {
        keys.remove(name)
        return asked { KeyGenerator.getInstance("AES").apply { init(256) }.generateKey().also { keys[name] = it } }
    }
    override fun drop(name: String): Unit = asked { keys.remove(name) }
    override fun dropAll() = asked { keys.clear() }
}
