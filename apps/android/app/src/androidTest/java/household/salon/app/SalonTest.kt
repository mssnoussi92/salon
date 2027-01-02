package household.salon.app

import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.PixelCopy
import android.view.View
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Salon itself, as the APK has it (AND-03, AND-04), with a provider of this test's own on the loopback. */
@RunWith(AndroidJUnit4::class)
class SalonTest : WithSalon() {
    private val provider = Ear(panelOf(1, 1))
    private val started = System.currentTimeMillis()

    /** One of the two runs of android.yml, each a process of its own: the sign-in, then what is left of it. */
    private val twoRuns = InstrumentationRegistry.getArguments().getString("twoRuns") == "true"

    /** Another one, which has films to send too. */
    private val films = panelWithFiles(1, 1)

    @After
    fun closeTheProviders() {
        provider.close()
        films.close()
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
        eventually("the film", 60) { press("Invented Film 1", INSIDE) }
        press("Play")
        playsThenLeaves("movie/1.mp4")
        // From the film's page to the list.
        back()
        press("Live TV")
        eventually("the channel", 60) {
            press("Invented News 1", INSIDE) || press("Invented channels", INSIDE).let { Thread.sleep(1000); false }
        }
        playsThenLeaves("live/101.m3u8")
    }

    private fun playsThenLeaves(way: String) {
        // The screen is kept on from the moment the player tries, before the provider is asked.
        watched("$way is asked", 60) { films.asked.lastOrNull()?.startsWith(way) == true }
        watched("$way plays", 60) { isScreenKeptOn() }
        assertEquals(View.VISIBLE, look { it.stage.visibility })
        // What the phone's bars go by.
        assertTrue(page().place, page().place.startsWith(Bars.PLAYER))
        // The channel's file is a few seconds long, then the page covers it.
        if (way.startsWith("movie/")) watched("the film is seen through the page", 30) { colours() > 4 }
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

    /** Where the film is on the screen: left, top, width, height. */
    private fun film(): List<Int> = look {
        val film = it.stage.surface
        IntArray(2).also(film::getLocationOnScreen).let { (left, top) -> listOf(left, top, film.width, film.height) }
    }

    /** How many clearly different colours the screen has on a line across the film's place, over the controls. */
    private fun colours(): Int {
        val (x, y, w, h) = film()
        return colours(InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot(), x, y + h / 3, w)
    }

    private fun colours(picture: Bitmap, x: Int, y: Int, w: Int): Int {
        val seen = picture.copy(Bitmap.Config.ARGB_8888, false)
        return (0 until 16).map { seen.getPixel(x + w * (2 * it + 1) / 32, y) and 0xC0C0C0 }.toSet().size
    }

    override fun tells() = listOf(::screenTells, ::pageTells, ::appTells)

    /** How the page stands, and who paints something over the film, seen or not. */
    private fun pageTells(): String {
        val (x, y, w, h) = film()
        val said = js(
            "(() => { const at = [${x + w / 2}, ${y + h / 3}].map(px => px / devicePixelRatio); " +
                "const marks = e => [...e.attributes].filter(a => /^(id|class|data-.*)$/.test(a.name)).map(a => a.name + '=' + a.value); " +
                "const name = e => [e.tagName, ...marks(e)].join(' '); " +
                "const clear = e => { let all = 1; for (; e; e = e.parentElement) all *= getComputedStyle(e).opacity; return all; }; " +
                "const paints = (e, part) => { const s = getComputedStyle(e, part); return s.display !== 'none' && s.visibility !== 'hidden' && " +
                "(!part || s.content !== 'none') && (s.backgroundImage !== 'none' || !/^rgba.*, 0\\)$/.test(s.backgroundColor)) && clear(e) > 0; }; " +
                "const over = [...document.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); " +
                "return r.left <= at[0] && r.right >= at[0] && r.top <= at[1] && r.bottom >= at[1]; })" +
                ".flatMap(e => [null, '::before', '::after'].filter(part => paints(e, part)).map(part => name(e) + (part || ''))); " +
                "return name(document.documentElement) + '; over the film: ' + (over.join(' | ') || 'nothing') + '; its words: ' + " +
                "document.getElementById('app').innerText.replace(/\\s+/g, ' ').slice(0, 300); })()",
        )
        return "The page at ${page().place}: $said"
    }

    /** The app's own layers, the film's picture without what lies over it, and the last messages. */
    private fun appTells(): String {
        val app = look { a ->
            "the stage ${a.stage.visibility == View.VISIBLE}, its black cover ${a.stage.getChildAt(1).visibility == View.VISIBLE}, " +
                "the surface ${a.stage.surface.holder.surface.isValid}, the window's focus ${a.hasWindowFocus()}"
        }
        val picture = Bitmap.createBitmap(160, 90, Bitmap.Config.ARGB_8888)
        val copied = CompletableFuture<Int>()
        val film = runCatching {
            PixelCopy.request(look { it.stage.surface }, picture, { copied.complete(it) }, Handler(Looper.getMainLooper()))
            val end = copied.get(10, TimeUnit.SECONDS)
            if (end == PixelCopy.SUCCESS) "${colours(picture, 0, 30, 160)}" else "none, PixelCopy says $end"
        }.getOrElse { "none: $it" }
        val (times, messages) = shell("logcat -d -v time -s Salon:I").lines().filter { it.contains("/Salon") }.partition { it.contains("player.time") }
        return "The app: $app; the film at ${film()}; colours on the screen ${colours()}, in the film itself $film; " +
            "its time was last told at: ${times.lastOrNull()}\n" + messages.takeLast(20).joinToString("\n")
    }
}
