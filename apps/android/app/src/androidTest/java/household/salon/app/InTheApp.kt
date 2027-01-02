package household.salon.app

import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.fail
import org.junit.Before

/** The app open on an emulator, and ways to look into its page. */
abstract class InTheApp {
    protected lateinit var app: ActivityScenario<MainActivity>
    private val watch = Watch { tellTheRun("mainThreadSilent", it) }

    @Before
    fun openApp() {
        watch.start()
        // A swipe of the test before may have opened them, and they stay over the next one.
        closeNotifications()
        app = ActivityScenario.launch(MainActivity::class.java)
        val end = SystemClock.elapsedRealtime() + 30_000
        while (!look { it.hasWindowFocus() }) {
            if (SystemClock.elapsedRealtime() >= end) fail("Salon's window never had the focus: ${whoHasTheFocus()}")
            Thread.sleep(100)
        }
    }

    @After
    fun closeApp() {
        try {
            app.close()
        } finally {
            watch.end()
        }
    }

    protected fun <T> look(at: (MainActivity) -> T): T {
        val seen = CompletableFuture<T>()
        app.onActivity { seen.complete(at(it)) }
        return seen.get(30, TimeUnit.SECONDS)
    }

    internal fun page(): Page = requireNotNull(look { it.page }) { "the app shows no page" }

    protected fun eventually(what: String, seconds: Int = 30, happens: () -> Boolean) {
        val end = SystemClock.elapsedRealtime() + seconds * 1000
        while (!happens()) {
            if (SystemClock.elapsedRealtime() >= end) {
                val heard = runCatching { js("String(window.heard)") }.getOrElse { "nothing: $it" }
                fail("never happened: $what. The page heard: $heard")
            }
            Thread.sleep(100)
        }
    }

    /** The value of an expression in the page: a string, a number, a boolean or null. */
    protected fun js(expression: String): Any? {
        val said = CompletableFuture<String>()
        val web = page().web
        web.post { web.evaluateJavascript(expression) { said.complete(it) } }
        val value = JSONArray("[${said.get(30, TimeUnit.SECONDS)}]")
        return if (value.isNull(0)) null else value.get(0)
    }

    /** What a promise of the page ends with. */
    protected fun jsLater(promise: String): Any? {
        js("window.later = undefined; $promise.then(v => { later = [v]; }, () => { later = ['rejected']; }); 0")
        eventually("the promise ends") { js("typeof later === 'object'") == true }
        return js("later[0]")
    }

    /** The inert page of src/check, once its document is there. */
    protected fun openCheckPage() {
        showCheckPage { it.loadUrl("$PAGE_ORIGIN/check/page.html") }
    }

    /** The check page again, as a page that reloads itself does. */
    protected fun reload() = showCheckPage { it.reload() }

    private fun showCheckPage(how: (WebView) -> Unit) {
        val web = page().web
        // The same page may be there already, on its way out.
        js("window.isOld = true; 0")
        web.post { how(web) }
        eventually("the check page") {
            js("window.isOld + location.pathname + document.title + document.readyState") == "undefined/check/page.htmlcheckcomplete"
        }
    }

    /**
     * From here on `heard` has what the app says, shortened, `time` and `tracks` the player's last, and
     * `keys` the page's own `keydown`s.
     */
    protected fun listen() {
        js(
            "window.heard = []; window.keys = []; window.time = null; window.tracks = null; " +
                "SalonNative.onmessage = e => { const m = JSON.parse(e.data); if (m.type === 'player.time') { time = m; return; } " +
                "if (m.type === 'player.tracks') tracks = m; " +
                "heard.push([m.type, m.code, m.state, m.action, m.phase, m.kind, m.httpStatus, m.seq].filter(Boolean).join(' ')); }; " +
                "addEventListener('keydown', e => { keys.push(e.key); }); 0",
        )
    }

    protected fun say(message: String) = js("SalonNative.postMessage(JSON.stringify($message)); 0")
    protected fun heard(): String = js("heard.join()") as String
    protected fun hello() {
        js("heard.length = 0; 0")
        say("{ type: 'hello', id: 1, protocol: { oldest: 1, newest: 1 }, buildId: 'b' }")
        eventually("hello is answered") { heard().startsWith("hello.ok,insets") }
        js("heard.length = 0; 0")
    }

    protected fun openAndGreet() {
        openCheckPage()
        listen()
        hello()
    }

    internal fun crash(page: Page) = page.web.post { page.web.loadUrl("chrome://crash") }

    protected fun picture(address: String): Any? = jsLater(
        "new Promise(done => { const i = new Image(); i.onload = () => done('shown'); " +
            "i.onerror = () => done('refused'); i.src = '$address'; })",
    )

    protected fun shell(command: String): String {
        val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
        return ParcelFileDescriptor.AutoCloseInputStream(automation.executeShellCommand(command))
            .use { it.reader().readText() }
    }

    /** In the run's output, green or not. */
    protected fun tellTheRun(name: String, what: String) =
        InstrumentationRegistry.getInstrumentation().sendStatus(2, Bundle().apply { putString(name, what) })

    /** The window that gets the keys, Salon's or one of Android's over it, and what came of the last asked for. */
    protected fun whoHasTheFocus(): String {
        val windows = shell("dumpsys window").lines().filter { it.contains("mCurrentFocus=") }
        val asked = shell("dumpsys input").lines().filter { it.contains("result='") }
        return (windows + asked).joinToString(" ") { it.trim().take(200) }
    }

    /** The phone's own panel. */
    protected fun closeNotifications() = shell("cmd statusbar collapse")
}
