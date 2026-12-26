package household.salon.app

import android.os.ParcelFileDescriptor
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before

/** The app open on an emulator, and ways to look into its page. */
abstract class InTheApp {
    protected lateinit var app: ActivityScenario<MainActivity>

    @Before
    fun openApp() {
        app = ActivityScenario.launch(MainActivity::class.java)
    }

    @After
    fun closeApp() = app.close()

    protected fun <T> look(at: (MainActivity) -> T): T {
        val seen = CompletableFuture<T>()
        app.onActivity { seen.complete(at(it)) }
        return seen.get(30, TimeUnit.SECONDS)
    }

    internal fun page(): Page = requireNotNull(look { it.page }) { "the app shows no page" }

    protected fun eventually(what: String, seconds: Int = 30, happens: () -> Boolean) {
        val end = SystemClock.elapsedRealtime() + seconds * 1000
        while (!happens()) {
            assertTrue("never happened: $what", SystemClock.elapsedRealtime() < end)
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
        val web = page().web
        web.post { web.loadUrl("$PAGE_ORIGIN/check/page.html") }
        eventually("the check page") {
            js("location.pathname + document.title + document.readyState") == "/check/page.htmlcheckcomplete"
        }
    }

    protected fun picture(address: String): Any? = jsLater(
        "new Promise(done => { const i = new Image(); i.onload = () => done('shown'); " +
            "i.onerror = () => done('refused'); i.src = '$address'; })",
    )

    protected fun shell(command: String): String {
        val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
        return ParcelFileDescriptor.AutoCloseInputStream(automation.executeShellCommand(command))
            .use { it.reader().readText() }
    }
}
