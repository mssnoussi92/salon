package household.salon.app

import android.content.pm.PackageManager
import android.net.Uri
import android.view.KeyEvent
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import org.junit.After

/** Salon's own page, as the APK has it, and the ways of a person in it: the keys are found by their words. */
abstract class WithSalon : InTheApp() {
    protected val kept: File = InstrumentationRegistry.getInstrumentation().targetContext.noBackupFilesDir
    protected var leaveTheAccount = false

    protected val ui by lazy {
        val device = InstrumentationRegistry.getInstrumentation().targetContext.packageManager
        if (device.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) "tv" else "touch"
    }

    /** The other tests find the app as it was installed. */
    @After
    fun forgetTheAccount() {
        if (leaveTheAccount) return
        loseTheStorage()
        for (folder in listOf("logins", "library")) File(kept, folder).deleteRecursively()
    }

    /** What a WebView that loses its storage does. */
    protected fun loseTheStorage() {
        openCheckPage()
        jsLater(
            "indexedDB.databases().then(all => Promise.all(all.map(({ name }) => new Promise(done => { " +
                "const gone = indexedDB.deleteDatabase(name); gone.onsuccess = gone.onerror = gone.onblocked = done; }))))" +
                ".then(() => { localStorage.clear(); return 0; })",
        )
    }

    /**
     * The Welcome of a device without an account. On a TV its first key is the phone's, home server or
     * not (05 §4.12.5): this is the second.
     */
    protected fun addAnAccount() = press(if (ui == "tv") "Type it here" else "Add an account")

    protected fun signIn(server: String) {
        eventually("the form") { js("document.querySelectorAll('input').length") as Int >= 3 }
        fill("server", server)
        fill("username", "SALONUSER")
        fill("password", "SALONPASS")
        press("Check account")
        press("Save account")
        press("Save and continue")
    }

    protected fun shown(): String = js("document.getElementById('app').innerText") as String

    /** Presses a key by its words, once it is there and not greyed. */
    protected fun press(words: String) = eventually("the key \"$words\"", 60) { press(words, "b => [b]") }

    /** True when there is one. [where] the words are: on the key, or [INSIDE] it. A provider's name has marks around it. */
    protected fun press(words: String, where: String): Boolean = js(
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

    protected fun back() {
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
        Thread.sleep(1500)
    }

    /** As [eventually]; when it never happens, the failure also says what was there instead. */
    protected fun watched(what: String, seconds: Int = 30, happens: () -> Boolean) = try {
        eventually(what, seconds, happens)
    } catch (never: AssertionError) {
        val told = tells().map { tell -> runCatching { tell() }.getOrElse { "can't tell: $it" } }
        throw AssertionError((listOf(never.message) + told).joinToString("\n"), never)
    }

    /** Who says it. The picture first: a page that hangs takes its time to say so. */
    protected open fun tells(): List<() -> String> = listOf(::screenTells)

    /** One of Android's windows may lie over the app's. android.yml keeps the picture. */
    protected fun screenTells(): String {
        val picture = "${System.currentTimeMillis()}.png"
        shell("mkdir -p $PICTURES")
        shell("screencap -p $PICTURES/$picture")
        val windows = shell("dumpsys window windows").split("\n  Window #").drop(1).filter { it.contains("isVisible=true") }
            .map { it.substringAfter('{').substringBefore('}').substringAfterLast(' ') }
        return "The focus: ${Regex("mCurrentFocus=.*").find(shell("dumpsys window displays"))?.value}; " +
            "the windows, from the top: $windows; the picture: $picture"
    }

    protected companion object {
        /** The shell's own folder: the app's goes with the app. */
        const val PICTURES = "/data/local/tmp/salon-seen"

        /** A card and a row have more on them than their name. */
        const val INSIDE = "b => [...b.querySelectorAll('span')]"

        /** A provider that has these to send too: the mock provider's files, under the names that a panel gives them. */
        internal fun panelWithFiles(films: Int, channels: Int) = Panel(panelOf(films, channels)) { name ->
            val stored = when {
                name == "1.mp4" -> "vod-long.mp4"
                Regex("\\d+\\.m3u8").matches(name) -> "master.m3u8"
                else -> name.replace(Regex("\\.ts$"), ".mpegts")
            }
            InstrumentationRegistry.getInstrumentation().context.assets.open(stored).use { it.readBytes() }
        }

        /** What an invented Xtream panel says, in ASCII: [Ear] counts letters as bytes. "Invented Film 1", "Invented News 1" and on. */
        fun panelOf(films: Int, channels: Int): (String) -> String? = { path ->
            val asked = Uri.parse("http://127.0.0.1$path")
            when {
                !path.startsWith("/player_api.php?") -> null
                asked.getQueryParameter("username") != "SALONUSER" || asked.getQueryParameter("password") != "SALONPASS" ->
                    """{"user_info":{"auth":0}}"""
                else -> when (asked.getQueryParameter("action")) {
                    null -> ACCOUNT
                    "get_live_categories" -> categories("Invented channels")
                    "get_vod_categories" -> categories("Invented comedies", "Invented westerns")
                    "get_series_categories" -> categories("Invented series")
                    "get_vod_streams" -> (1..films).joinToString(",", "[", "]", transform = ::film)
                    "get_vod_info" -> """{"info":{"name":"Invented Film 1","plot":"Nothing happens."},"movie_data":${film(1)}}"""
                    "get_live_streams" -> (1..channels).joinToString(",", "[", "]", transform = ::channel)
                    else -> "[]"
                }
            }
        }

        private fun categories(vararg names: String) = names.withIndex().joinToString(",", "[", "]") { (at, name) ->
            """{"category_id":"${at + 1}","category_name":"$name","parent_id":0}"""
        }

        private fun film(at: Int) = """{"num":$at,"name":"Invented Film $at","stream_type":"movie","stream_id":$at,"stream_icon":"",
            "rating":"","added":"1700000000","category_id":"1","container_extension":"mp4"}"""

        /** The first one is 101. */
        private fun channel(at: Int) = """{"num":$at,"name":"Invented News $at","stream_type":"live","stream_id":${100 + at},
            "stream_icon":"","epg_channel_id":"","added":"1700000000","category_id":"1","tv_archive":0}"""

        private const val ACCOUNT = """{"user_info":{"username":"SALONUSER","password":"SALONPASS","auth":1,"status":"Active",
            "exp_date":null,"is_trial":"0","active_cons":"0","max_connections":"1","allowed_output_formats":["m3u8","ts"]},
            "server_info":{"url":"127.0.0.1","port":"80","server_protocol":"http","timezone":"UTC","timestamp_now":1700000000}}"""
    }
}
