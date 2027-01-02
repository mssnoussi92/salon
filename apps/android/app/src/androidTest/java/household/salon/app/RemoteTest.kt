package household.salon.app

import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.KeyEvent.KEYCODE_BACK
import android.view.KeyEvent.KEYCODE_CHANNEL_DOWN
import android.view.KeyEvent.KEYCODE_CHANNEL_UP
import android.view.KeyEvent.KEYCODE_DPAD_CENTER
import android.view.KeyEvent.KEYCODE_DPAD_DOWN
import android.view.KeyEvent.KEYCODE_DPAD_LEFT
import android.view.KeyEvent.KEYCODE_DPAD_RIGHT
import android.view.KeyEvent.KEYCODE_DPAD_UP
import android.view.View
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Salon on a TV with a remote alone (AND-07). The keys go in as Android gives them, a held one with its
 * repeats; what is looked at is where the focus is, what the provider was asked, and whether Android shows
 * its keyboard. Its job in android.yml gives the emulator the memory of a small TV.
 */
@RunWith(AndroidJUnit4::class)
class RemoteTest : WithSalon() {
    private val provider = panelWithFiles(films = 40, channels = 400)

    @After
    fun closeTheProvider() = provider.close()

    @Test
    fun anAccountIsAddedWithTheRemoteAndAKeyboardClosedByBackStaysClosed() {
        // Nobody has touched anything: the first key has the focus already.
        onKey("Receive from my phone")
        press(KEYCODE_DPAD_RIGHT)
        onKey("Type it here")
        press(KEYCODE_DPAD_CENTER)
        onKey("server-input")
        type(provider.address)
        press(KEYCODE_DPAD_DOWN)
        onKey("username-input")
        assertFalse("another field's keyboard opened by itself", isKeyboardShown())
        type("SALONUSER")
        press(KEYCODE_DPAD_DOWN)
        onKey("password-input")
        assertFalse("another field's keyboard opened by itself", isKeyboardShown())
        type("SALONPASS")
        press(KEYCODE_DPAD_DOWN)
        for (words in listOf("Check account", "Save account", "Save and continue")) {
            onKey(words)
            press(KEYCODE_DPAD_CENTER)
        }
        onKey("Live TV")
    }

    @Test
    fun aHeldArrowStopsWithTheKeyAndAChannelChangesAResumedOneToo() {
        signIn()
        press(KEYCODE_DPAD_CENTER)
        onKey("Invented News 1")
        press(KEYCODE_DPAD_DOWN, 3000)
        val there = focused()
        Thread.sleep(700)
        assertEquals("the list went on after the key", there, focused())
        assertTrue("three seconds of Down lead to $there", there.substringAfterLast(' ').toInt() > 20)
        press(KEYCODE_DPAD_UP, 6000)
        onKey("Invented News 1")

        press(KEYCODE_DPAD_CENTER)
        plays("live/101.m3u8")
        press(KEYCODE_CHANNEL_UP)
        plays("live/102.m3u8")
        press(KEYCODE_CHANNEL_DOWN)
        plays("live/101.m3u8")
        // A minute makes it the channel watched last, for Home.
        Thread.sleep(60_000)
        press(KEYCODE_BACK)
        isLetGo()
        onKey("Invented News 1")

        press(KEYCODE_DPAD_UP)
        onKey("Live TV")
        press(KEYCODE_DPAD_LEFT)
        onKey("Home")
        press(KEYCODE_DPAD_CENTER)
        press(KEYCODE_DPAD_DOWN)
        watched("the focus on the channel's card", 60) { focused().contains("Invented News 1") }
        press(KEYCODE_DPAD_CENTER)
        plays("live/101.m3u8")
        // Resumed, it has the list it was watched from, and it changes as before.
        press(KEYCODE_DPAD_UP)
        plays("live/102.m3u8")
        press(KEYCODE_DPAD_DOWN)
        plays("live/101.m3u8")
        press(KEYCODE_BACK)
        isLetGo()
    }

    @Test
    fun homeLetsGoOfAFilmAndALostRendererToo() {
        signIn()
        press(KEYCODE_DPAD_RIGHT)
        onKey("Movies")
        press(KEYCODE_DPAD_CENTER)
        onKey("Invented Film 1")
        // Held, it opens the film's page, and its repeats aren't for the Play that is there then.
        press(KEYCODE_DPAD_CENTER, 2000)
        onKey("Play")
        Thread.sleep(1000)
        assertEquals(emptyList<String>(), provider.asked)
        press(KEYCODE_DPAD_CENTER)
        plays("movie/1.mp4")

        // By the shell: this key is Android's own, and never comes to the app.
        shell("input keyevent KEYCODE_HOME")
        isLetGo()
        val before = provider.asked.size
        shell("monkey -p $APP -c android.intent.category.LEANBACK_LAUNCHER 1")
        onKey("Play again")
        Thread.sleep(1000)
        assertEquals("it was asked for by itself", before, provider.asked.size)
        press(KEYCODE_DPAD_CENTER)
        watched("the film is asked for again") { provider.asked.size > before }
        plays("movie/1.mp4")

        val lost = page()
        crash(lost)
        watched("another page") { look { it.page != null && it.page !== lost } }
        isLetGo()
        // It has the focus without a key, and the first key moves it.
        watched("something has the focus", 60) { focused() !in listOf("", "nothing") }
        press(KEYCODE_DPAD_UP)
        onKey("Home")
    }

    @Test
    fun searchTakesTheRemoteAndBackClosesItsKeyboardAlone() {
        signIn()
        press(KEYCODE_DPAD_UP)
        onKey("Home")
        press(KEYCODE_DPAD_LEFT)
        onKey("Search")
        press(KEYCODE_DPAD_CENTER)
        val field = "Search channels, films and series"
        onKey(field)
        type("film")
        // The page sees that the keyboard is gone: the field has the focus, and isn't typed in any more.
        onKey(field)
        press(KEYCODE_DPAD_DOWN)
        // Without a home server this is what lies under the field.
        onKey("Type the server’s address")
        assertFalse("a keyboard opened by itself", isKeyboardShown())
    }

    /** Not what this class is about: by the page's own ways, to a Home whose first key has the focus. */
    private fun signIn() {
        addAnAccount()
        signIn(provider.address)
        onKey("Live TV")
    }

    /** A key of the remote. Held, it repeats as Android's do: from half a second on, every 50 ms. */
    private fun press(code: Int, heldMs: Long = 0) {
        val down = SystemClock.uptimeMillis()
        fun give(action: Int, repeat: Int) {
            val event = KeyEvent(
                down, SystemClock.uptimeMillis(), action, code, repeat, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0,
                if (repeat == 1) KeyEvent.FLAG_LONG_PRESS else 0, InputDevice.SOURCE_KEYBOARD or InputDevice.SOURCE_DPAD,
            )
            val isGiven = InstrumentationRegistry.getInstrumentation().uiAutomation.injectInputEvent(event, true)
            assertTrue("Android didn't take ${KeyEvent.keyCodeToString(code)}", isGiven)
        }
        give(KeyEvent.ACTION_DOWN, 0)
        Thread.sleep(if (heldMs > 0) 500 else 80)
        var repeat = 0
        while (SystemClock.uptimeMillis() - down < heldMs) {
            repeat += 1
            give(KeyEvent.ACTION_DOWN, repeat)
            Thread.sleep(50)
        }
        give(KeyEvent.ACTION_UP, 0)
        Thread.sleep(300)
    }

    /** OK on the field that has the focus, its text, and Back, which closes the keyboard alone. */
    private fun type(text: String) {
        val field = focused()
        val place = page().place
        press(KEYCODE_DPAD_CENTER)
        watched("the keyboard for $field") { isKeyboardShown() }
        // While it is there the arrows are its own: one that came to the page would end the editing.
        js("window.came = []; addEventListener('keydown', e => { came.push(e.key); }, true); 0")
        for (arrow in listOf(KEYCODE_DPAD_DOWN, KEYCODE_DPAD_RIGHT, KEYCODE_DPAD_LEFT, KEYCODE_DPAD_UP)) press(arrow)
        assertEquals("the keys that came to the page", "", js("came.join()"))
        assertTrue("$field lost its keyboard to an arrow", isKeyboardShown())
        shell("input text $text")
        watched("$field has its text") { js("document.activeElement.value") == text }
        press(KEYCODE_BACK)
        watched("no keyboard") { !isKeyboardShown() }
        assertEquals(place, page().place)
    }

    private fun isKeyboardShown() = shell("dumpsys input_method").contains("mInputShown=true")

    /** What has the focus: the end of its words, or of its field's name when the field isn't being typed in. */
    private fun onKey(words: String) = watched("the focus on \"$words\"", 60) { focused().endsWith(words) }

    private fun focused(): String = js(
        "(() => { const at = document.activeElement; if (!at || at === document.body) return 'nothing'; " +
            "const field = at.querySelector('input'); if (at.matches('input')) return 'typed in: ' + at.id + ' '; " +
            "return field ? field.id || field.getAttribute('aria-label') : " +
            "(at.getAttribute('aria-label') || at.textContent).replace(/[\\u2066-\\u2069]/g, '').trim(); })()",
    ) as? String ?: "nothing"

    /** From one channel to the next the player keeps the screen: there, that the new one is asked for is what is seen. */
    private fun plays(way: String) {
        watched("$way is asked", 60) { provider.asked.lastOrNull()?.startsWith(way) == true }
        watched("the player has the screen for $way", 60) { look { it.stage.visibility } == View.VISIBLE && focused() == "Show the controls" }
        Thread.sleep(2000)
    }

    private fun isLetGo() = watched("no stream is open and no picture is left") {
        provider.open == 0 && look { it.stage.visibility } == View.GONE
    }

    override fun tells() = listOf(::screenTells, ::remoteTells)

    private fun remoteTells() =
        "The focus in the page: ${focused()}, at ${page().place}; the keyboard is shown: ${isKeyboardShown()}; asked: ${provider.asked}"

    private companion object {
        const val APP = "household.salon.app.check"
    }
}
