package household.salon.app

import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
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

/** Salon itself, as the APK has it (AND-03, AND-04), with a provider of this test's own on the loopback. */
@RunWith(AndroidJUnit4::class)
class SalonTest : InTheApp() {
    private val provider = Ear(::panel)
    private val started = System.currentTimeMillis()
    private val kept = InstrumentationRegistry.getInstrumentation().targetContext.noBackupFilesDir

    /** One of the two runs of android.yml, each a process of its own: the sign-in, then what is left of it. */
    private val twoRuns = InstrumentationRegistry.getArguments().getString("twoRuns") == "true"
    private var leaveTheAccount = false

    /** Another one, which has films to send too: the mock provider's. */
    private val films = Panel(::panel) { name ->
        val stored = mapOf("1.mp4" to "vod-long.mp4", "101.m3u8" to "master.m3u8")[name] ?: name.replace(Regex("\\.ts$"), ".mpegts")
        InstrumentationRegistry.getInstrumentation().context.assets.open(stored).use { it.readBytes() }
    }

    /** The other tests find the app as it was installed. */
    @After
    fun forgetTheAccount() {
        provider.close()
        films.close()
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

        addAnAccount()
        // The layout is the one that `hello.ok` asked for.
        assertEquals(ui, js("document.documentElement.dataset.ui"))
        signIn(provider.address)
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

    /** As a person does it: what is looked at is the screen (AND-05a), the app and the provider. */
    @Test
    fun playsAFilmThenAChannelAndBackLetsGoOfThem() {
        addAnAccount()
        signIn(films.address)
        press("Movies")
        eventually("the film", 60) { press("Invented Film", INSIDE) }
        press("Play")
        playsThenLeaves("movie/1.mp4")
        // From the film's page to the list.
        back()
        press("Live TV")
        eventually("the channel", 60) {
            press("Invented News", INSIDE) || press("Invented channels", INSIDE).let { Thread.sleep(1000); false }
        }
        playsThenLeaves("live/101.m3u8")
    }

    private fun playsThenLeaves(way: String) {
        // The screen is kept on from the moment the player tries, before the provider is asked.
        eventually("$way is asked", 60) { films.asked.lastOrNull()?.startsWith(way) == true }
        eventually("$way plays", 60) { isScreenKeptOn() }
        assertEquals(View.VISIBLE, look { it.stage.visibility })
        // What the phone's bars go by.
        assertTrue(page().place, page().place.startsWith(Bars.PLAYER))
        // The channel's file is a few seconds long, then the page covers it.
        if (way.startsWith("movie/")) eventually("the film is seen through the page") { colours() > 4 }
        // The first Back may only put the controls away (05 §4.11.1).
        var presses = 0
        while (look { it.stage.visibility } != View.GONE) {
            presses += 1
            assertTrue("Back doesn't leave $way", presses <= 2)
            back()
            // The stage stays two seconds, for a zap.
            Thread.sleep(1500)
        }
        assertEquals(0, films.open)
        assertEquals("the screen is still kept on for $way", false, isScreenKeptOn())
    }

    private fun isScreenKeptOn() = look { it.window.attributes.flags and FLAG_KEEP_SCREEN_ON != 0 }

    /** How many clearly different colours the screen has on a line across the film's place, over the controls. */
    private fun colours(): Int {
        val (x, y, w, h) = look {
            val film = it.stage.surface
            IntArray(2).also(film::getLocationOnScreen).let { (left, top) -> listOf(left, top, film.width, film.height) }
        }
        val screen = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot().copy(Bitmap.Config.ARGB_8888, false)
        return (0 until 16).map { screen.getPixel(x + w * (2 * it + 1) / 32, y + h / 3) and 0xC0C0C0 }.toSet().size
    }

    private fun back() {
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
        Thread.sleep(1500)
    }

    private val ui by lazy {
        val device = InstrumentationRegistry.getInstrumentation().targetContext.packageManager
        if (device.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) "tv" else "touch"
    }

    /**
     * The Welcome of a device without an account. On a TV its first key is the phone's, home server or
     * not (05 §4.12.5): this is the second.
     */
    private fun addAnAccount() = press(if (ui == "tv") "Type it here" else "Add an account")

    private fun signIn(server: String) {
        eventually("the form") { js("document.querySelectorAll('input').length") as Int >= 3 }
        fill("server", server)
        fill("username", "SALONUSER")
        fill("password", "SALONPASS")
        press("Check account")
        press("Save account")
        press("Save and continue")
    }

    private fun shown(): String = js("document.getElementById('app').innerText") as String

    /** Presses a key by its words, once it is there and not greyed. */
    private fun press(words: String) = eventually("the key \"$words\"", 60) { press(words, "b => [b]") }

    /** True when there is one. [where] the words are: on the key, or [INSIDE] it. A provider's name has marks around it. */
    private fun press(words: String, where: String): Boolean = js(
        "(() => { const says = e => e.textContent.replace(/[\\u2066-\\u2069]/g, '').trim() === '$words'; const where = $where; " +
            "const key = [...document.querySelectorAll('button, a')].find(b => where(b).some(says) && " +
            "b.getAttribute('aria-disabled') !== 'true'); if (key) key.click(); return key !== undefined; })()",
    ) == true

    /** Types into a field of the login form, and leaves it. */
    private fun fill(field: String, value: String) = eventually("the field $field") {
        js(
            "(() => { const box = document.querySelector('input[id$=\"$field-input\"]'); if (!box) return false; box.focus(); " +
                "box.value = '$value'; box.dispatchEvent(new Event('input', { bubbles: true })); box.blur(); return true; })()",
        ) == true
    }

    private companion object {
        /** A card and a row have more on them than their name. */
        const val INSIDE = "b => [...b.querySelectorAll('span')]"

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
                "get_vod_streams" -> "[$FILM]"
                "get_vod_info" -> """{"info":{"name":"Invented Film","plot":"Nothing happens."},"movie_data":$FILM}"""
                "get_live_streams" -> "[$CHANNEL]"
                else -> "[]"
            }
        }

        private fun categories(vararg names: String) = names.withIndex().joinToString(",", "[", "]") { (at, name) ->
            """{"category_id":"${at + 1}","category_name":"$name","parent_id":0}"""
        }

        const val FILM = """{"num":1,"name":"Invented Film","stream_type":"movie","stream_id":1,"stream_icon":"","rating":"",
            "added":"1700000000","category_id":"1","container_extension":"mp4"}"""
        const val CHANNEL = """{"num":1,"name":"Invented News","stream_type":"live","stream_id":101,"stream_icon":"",
            "epg_channel_id":"","added":"1700000000","category_id":"1","tv_archive":0}"""

        const val ACCOUNT = """{"user_info":{"username":"SALONUSER","password":"SALONPASS","auth":1,"status":"Active",
            "exp_date":null,"is_trial":"0","active_cons":"0","max_connections":"1","allowed_output_formats":["m3u8","ts"]},
            "server_info":{"url":"127.0.0.1","port":"80","server_protocol":"http","timezone":"UTC","timestamp_now":1700000000}}"""
    }
}
