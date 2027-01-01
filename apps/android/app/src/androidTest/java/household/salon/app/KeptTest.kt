package household.salon.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.security.KeyStore
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** The logins with Android's own Keystore, and the library's copy, as the page has them (AND-03b). */
@RunWith(AndroidJUnit4::class)
class KeptTest : InTheApp() {
    private val one = "00112233445566778899aabbccddeeff"
    private val two = "ffeeddccbbaa99887766554433221100"
    private val folder = File(InstrumentationRegistry.getInstrumentation().targetContext.noBackupFilesDir, "logins")
    private val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    @Before
    fun startWithNothing() {
        openAndGreet()
        js("window.asked = 100; 0")
        empty()
    }

    @After
    fun leaveNothing() = empty()

    private fun empty() {
        ask("type: 'secrets.clear'")
        ask("type: 'library.save', copy: ''")
    }

    /** The app's answer to one message, without its numbers. */
    private fun ask(message: String): String = jsLater(
        "new Promise(done => { const id = asked += 1; SalonNative.addEventListener('message', function hear(e) { " +
            "const { type, id: its, to, ...m } = JSON.parse(e.data); if (to !== id) return; " +
            "SalonNative.removeEventListener('message', hear); done([type, ...Object.values(m).map(v => JSON.stringify(v))].join(' ')); }); " +
            "SalonNative.postMessage(JSON.stringify({ id, $message })); })",
    ) as String

    private fun set(account: String, password: String) =
        ask("type: 'secrets.set', account: '$account', secrets: { username: 'SALONUSER', password: '$password' }")
    private fun get(account: String) = ask("type: 'secrets.get', account: '$account'")
    private fun aliases() = store.aliases().toList().filter { it.startsWith("login.") }

    /** The name of an account's key, as its file has it. */
    private fun aliasOf(account: String) = "login." + String(File(folder, account).readBytes(), 1, 36)
    private fun loginWith(password: String) = "secrets.value {\"username\":\"SALONUSER\",\"password\":\"$password\"}"

    @Test
    fun aLoginIsKeptWithAKeyThatNeverLeavesAndroid() {
        assertEquals("secrets.value null", get(one))
        assertEquals("ok", set(one, "SALONPASS"))
        assertEquals(loginWith("SALONPASS"), get(one))
        val key = requireNotNull(store.getKey(aliasOf(one), null))
        assertNull(key.encoded)
        assertEquals(listOf(one), folder.list().orEmpty().toList())
        assertFalse(String(File(folder, one).readBytes(), Charsets.ISO_8859_1).contains("SALON"))

        // Written again: a new key, and the one before it is gone.
        val first = aliasOf(one)
        assertEquals("ok", set(one, "SALONPASS"))
        assertEquals(listOf(aliasOf(one)), aliases())
        assertFalse(first == aliasOf(one))
        assertEquals("ok", ask("type: 'secrets.delete', account: '$one'"))
        assertEquals("secrets.value null", get(one))
        assertEquals(emptyList<String>(), aliases())
    }

    @Test
    fun aKeyThatIsGoneLosesItsOwnLoginOnly() {
        set(one, "SALONPASS1")
        set(two, "SALONPASS2")
        store.deleteEntry(aliasOf(one))
        assertEquals("error \"failed\"", get(one))
        assertEquals(loginWith("SALONPASS2"), get(two))
        // Typed again.
        assertEquals("ok", set(one, "SALONPASS3"))
        assertEquals(loginWith("SALONPASS3"), get(one))
        assertEquals(loginWith("SALONPASS2"), get(two))
    }

    @Test
    fun aLoginMovedToAnotherAccountIsRefused() {
        set(one, "SALONPASS1")
        set(two, "SALONPASS2")
        File(folder, one).copyTo(File(folder, two), overwrite = true)
        assertEquals("error \"failed\"", get(two))
        assertEquals(loginWith("SALONPASS1"), get(one))
        assertEquals("ok", ask("type: 'secrets.clear'"))
        assertEquals("secrets.value null", get(two))
        assertEquals(emptyList<String>(), aliases())
    }

    @Test
    fun theLibrarysCopyComesBack() {
        assertEquals("library.copy null", ask("type: 'library.load'"))
        assertEquals("ok", ask("type: 'library.save', copy: 'x'.repeat(2e6) + 'é/'"))
        assertEquals(true, jsLater("new Promise(done => { SalonNative.onmessage = e => { const m = JSON.parse(e.data); " +
            "if (m.type === 'library.copy') done(m.copy === 'x'.repeat(2e6) + 'é/'); }; " +
            "SalonNative.postMessage(JSON.stringify({ type: 'library.load', id: 2 })); })"))
    }

    @Test
    fun theLogHasNoLoginAndNoAccount() {
        shell("logcat -c")
        set(one, "SALONPASS")
        get(one)
        store.deleteEntry(aliasOf(one))
        get(one)
        set(one, "SALONPASS")
        ask("type: 'secrets.delete', account: '$one'")
        ask("type: 'library.save', copy: 'SALONCOPY'")
        var log = ""
        eventually("the log is readable") {
            log = shell("logcat -d -b all")
            log.contains("< library.save")
        }
        assertTrue(log.contains("< secrets.set"))
        val said = log.lines().filter { line -> listOf("SALONUSER", "SALONPASS", "SALONCOPY", one).any(line::contains) }
        assertEquals(emptyList<String>(), said)
    }
}
