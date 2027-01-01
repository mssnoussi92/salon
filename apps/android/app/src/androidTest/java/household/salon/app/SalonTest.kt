package household.salon.app

import android.content.pm.PackageManager
import android.net.Uri
import android.util.Log
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Salon itself, as the APK has it (AND-03), with a provider of this test's own on the loopback. */
@RunWith(AndroidJUnit4::class)
class SalonTest : InTheApp() {
    private val provider = Ear(::panel)
    private val started = System.currentTimeMillis()
    private val kept = InstrumentationRegistry.getInstrumentation().targetContext.noBackupFilesDir

    /** One of the two runs of android.yml, each a process of its own: the sign-in, then what is left of it. */
    private val twoRuns = InstrumentationRegistry.getArguments().getString("twoRuns") == "true"
    private var leaveTheAccount = false

    /** The other tests find the app as it was installed. */
    @After
    fun forgetTheAccount() {
        provider.close()
        if (leaveTheAccount) return
        loseTheStorage()
        for (folder in listOf("logins", "library")) File(kept, folder).deleteRecursively()
    }

    /** What a WebView that loses its storage does. */
    private fun loseTheStorage() {
        openCheckPage()
        jsLater(
            "indexedDB.databases().then(all => Promise.all(all.map(({ name }) => new Promise(done => { " +
                "const gone = indexedDB.deleteDatabase(name); gone.onsuccess = gone.onerror = gone.onblocked = done; }))))" +
                ".then(() => { localStorage.clear(); return 0; })",
        )
    }

    @Test
    fun signsInAndListsTheCategoriesAndLogsNoLogin() {
        // Room for the whole sign-in: the log is a ring, and an emulator's is small.
        shell("logcat -G 8M")
        shell("logcat -c")
        Log.i("SalonTest", "the start of Salon's noise")
        val device = InstrumentationRegistry.getInstrumentation().targetContext.packageManager
        val ui = if (device.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) "tv" else "touch"

        // The Welcome of a device without an account. Its layout is the one that `hello.ok` asked for.
        // On a TV its first key is the phone's, home server or not (05 §4.12.5): this is the second.
        press(if (ui == "tv") "Type it here" else "Add an account")
        assertEquals(ui, js("document.documentElement.dataset.ui"))

        eventually("the form") { js("document.querySelectorAll('input').length") as Int >= 3 }
        fill("server", provider.address)
        fill("username", "SALONUSER")
        fill("password", "SALONPASS")
        press("Check account")
        press("Save account")
        press("Save and continue")
        press("Movies")
        eventually("the categories of films", 60) { shown().contains("Invented westerns") }
        assertTrue(shown().contains("Invented comedies"))
        assertTrue(provider.heard.any { it.contains("username=SALONUSER&password=SALONPASS") })

        Log.i("SalonTest", "the end of Salon's noise")
        var log = ""
        eventually("the log is readable") {
            log = shell("logcat -d -b all")
            log.contains("the end of Salon's noise")
        }
        // Without its start, a line with the login could be gone too.
        assertTrue("the log lost its start", log.contains("the start of Salon's noise"))
        assertEquals(emptyList<String>(), log.lines().filter { it.contains("SALONUSER") || it.contains("SALONPASS") })

        // The page's own databases have the account, not its login: that is in the Keystore (AND-03b).
        val databases = databases()
        assertTrue(databases.contains(provider.address))
        assertFalse(databases.contains("SALONUSER") || databases.contains("SALONPASS"))
        leaveTheAccount = twoRuns
    }

    @Test
    fun theAccountOutlivesTheProcessThenTheWebViewsStorage() {
        assumeTrue(twoRuns)
        press("Movies")

        // Once after each start, and at the latest when it is hidden, the page gives the app its copy.
        app.moveToState(Lifecycle.State.CREATED)
        eventually("the library's copy") { File(kept, "library/last").lastModified() > started }
        app.moveToState(Lifecycle.State.RESUMED)
        loseTheStorage()
        eventually("the storage is empty") { databases() == "[]" }
        val page = page()
        page.web.post { page.open() }
        press("Movies")
        assertTrue(databases().contains("http://127.0.0.1:"))
    }

    /** All that the page's databases hold. */
    private fun databases(): String = jsLater(
        "indexedDB.databases().then(all => Promise.all(all.map(({ name }) => new Promise((done, no) => { " +
            "const open = indexedDB.open(name); open.onerror = no; open.onsuccess = () => { const db = open.result; " +
            "Promise.all([...db.objectStoreNames].map(store => new Promise((rows, no) => { " +
            "const all = db.transaction(store).objectStore(store).getAll(); all.onerror = no; all.onsuccess = () => rows(all.result); })))" +
            ".then(rows => { db.close(); done(rows); }, no); }; })))).then(JSON.stringify)",
    ) as String

    private fun shown(): String = js("document.getElementById('app').innerText") as String

    /** Presses a key by its words, once it is there and not greyed. */
    private fun press(words: String) = eventually("the key \"$words\"", 60) {
        js(
            "(() => { const key = [...document.querySelectorAll('button, a')].find(b => b.textContent.trim() === '$words' && " +
                "b.getAttribute('aria-disabled') !== 'true'); if (key) key.click(); return key !== undefined; })()",
        ) == true
    }

    /** Types into a field of the login form, and leaves it. */
    private fun fill(field: String, value: String) = eventually("the field $field") {
        js(
            "(() => { const box = document.querySelector('input[id$=\"$field-input\"]'); if (!box) return false; box.focus(); " +
                "box.value = '$value'; box.dispatchEvent(new Event('input', { bubbles: true })); box.blur(); return true; })()",
        ) == true
    }

    private companion object {
        /** An invented Xtream panel. Its answers are in ASCII: [Ear] counts letters as bytes. */
        fun panel(path: String): String? {
            if (!path.startsWith("/player_api.php?")) return null
            val asked = Uri.parse("http://127.0.0.1$path")
            if (asked.getQueryParameter("username") != "SALONUSER" || asked.getQueryParameter("password") != "SALONPASS") {
                return """{"user_info":{"auth":0}}"""
            }
            return when (asked.getQueryParameter("action")) {
                null -> ACCOUNT
                "get_live_categories" -> categories("Invented channels")
                "get_vod_categories" -> categories("Invented comedies", "Invented westerns")
                "get_series_categories" -> categories("Invented series")
                else -> "[]"
            }
        }

        private fun categories(vararg names: String) = names.withIndex().joinToString(",", "[", "]") { (at, name) ->
            """{"category_id":"${at + 1}","category_name":"$name","parent_id":0}"""
        }

        const val ACCOUNT = """{"user_info":{"username":"SALONUSER","password":"SALONPASS","auth":1,"status":"Active",
            "exp_date":null,"is_trial":"0","active_cons":"0","max_connections":"1","allowed_output_formats":["m3u8","ts"]},
            "server_info":{"url":"127.0.0.1","port":"80","server_protocol":"http","timezone":"UTC","timestamp_now":1700000000}}"""
    }
}
