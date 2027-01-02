package household.salon.app

import android.view.KeyEvent
import android.view.Window
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import android.webkit.WebViewClient
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.Collections
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class BridgeTest : InTheApp() {
    private fun press(key: Int) = shell("input keyevent $key")
    private fun state(): Lifecycle.State = app.state

    /** Salon's own page has said its `hello`: the app doesn't take it for the next page's. */
    private fun salonIsUp() = eventually("Salon's own page") { js("document.getElementById('app').innerText !== ''") == true }

    @Test
    fun anotherPageHasNoBridge() {
        openCheckPage()
        assertEquals("object", js("typeof SalonNative"))
        Ear().use { ear ->
            val web = page().web
            web.post {
                // Without the shell's locks, which would never let it come: the bridge's own is looked at.
                web.webViewClient = WebViewClient()
                web.loadUrl("${ear.address}/other")
            }
            eventually("the other page") { js("location.origin") == ear.address }
            assertEquals("undefined", js("typeof SalonNative"))
        }
    }

    @Test
    fun aFrameOfThePageIsNotHeard() {
        salonIsUp()
        openCheckPage()
        listen()
        js(
            "{ const f = document.createElement('iframe'); document.body.append(f); const n = f.contentWindow.SalonNative; " +
                "window.inFrame = typeof n; window.frameHeard = 0; if (n) { n.onmessage = () => { frameHeard += 1; }; " +
                "n.postMessage(JSON.stringify({ type: 'hello', id: 1, protocol: { oldest: 1, newest: 1 }, buildId: 'b' })); } } 0",
        )
        Thread.sleep(1000)
        // The frame's hello counts for nothing: the page itself still isn't greeted.
        say("{ type: 'library.load', id: 1 }")
        eventually("an answer") { heard() == "error not-ready" }
        assertEquals(0, js("frameHeard"))
    }

    @Test
    fun aPageThatSpeaksWhileItLoadsIsHeard() {
        val web = page().web
        web.post { web.loadUrl("$PAGE_ORIGIN/check/early.html") }
        eventually("the early page") { js("window.early && early.length >= 2") == true }
        assertEquals("hello.ok insets", js("early.slice(0, 2).join(' ')"))
        Thread.sleep(1000)
        js("SalonNative.postMessage(JSON.stringify({ type: 'library.load', id: 2 })); 0")
        eventually("the app still knows it") { js("early.length") == 3 }
        assertEquals("library.copy", js("early[2]"))
    }

    @Test
    fun aPageLoadedAgainStartsFromNothing() {
        openAndGreet()
        reload()
        listen()
        say("{ type: 'library.load', id: 1 }")
        eventually("an answer") { heard() == "error not-ready" }
        hello()
    }

    @Test
    fun helloTellsWhatTheDeviceIs() {
        openCheckPage()
        listen()
        js("SalonNative.onmessage = e => { const m = JSON.parse(e.data); if (m.type === 'hello.ok') facts = m; }; window.facts = null; 0")
        say("{ type: 'hello', id: 1, protocol: { oldest: 1, newest: 1 }, buildId: 'b' }")
        eventually("the facts") { js("facts !== null") == true }
        assertEquals(if (look { Facts.isTv(it) }) "tv" else "touch", js("facts.ui"))
        assertEquals(true, js("facts.memory.totalMb > 500 && facts.app.versionCode > 500000 && facts.decoders.audio.includes('aac')"))
    }

    @Test
    fun backGoesToThePageOnceItHasSaidHello() {
        openAndGreet()
        press(KeyEvent.KEYCODE_BACK)
        eventually("the page hears Back") { heard() == "back" }
        press(KeyEvent.KEYCODE_BACK)
        eventually("each one, once") { heard() == "back,back" }
        assertEquals(Lifecycle.State.RESUMED, state())
        assertEquals("", js("keys.join()"))
        say("{ type: 'app.exit', id: 2 }")
        eventually("the page lets the app go") { state() == Lifecycle.State.DESTROYED }
    }

    @Test
    fun beforeHelloBackLeaves() {
        salonIsUp()
        openCheckPage()
        press(KeyEvent.KEYCODE_BACK)
        eventually("the app is left") { state() == Lifecycle.State.DESTROYED }
    }

    @Test
    fun eachKeyOfTheRemoteHasOneWayToThePage() {
        openAndGreet()
        val ways = mapOf(
            KeyEvent.KEYCODE_DPAD_UP to "ArrowUp",
            KeyEvent.KEYCODE_DPAD_DOWN to "ArrowDown",
            KeyEvent.KEYCODE_DPAD_LEFT to "ArrowLeft",
            KeyEvent.KEYCODE_DPAD_RIGHT to "ArrowRight",
            KeyEvent.KEYCODE_DPAD_CENTER to "Enter",
            KeyEvent.KEYCODE_ENTER to "Enter",
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE to "MediaPlayPause",
            KeyEvent.KEYCODE_MEDIA_PLAY to "MediaPlay",
            KeyEvent.KEYCODE_MEDIA_PAUSE to "MediaPause",
            KeyEvent.KEYCODE_MEDIA_STOP to "MediaStop",
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD to "MediaFastForward",
            KeyEvent.KEYCODE_MEDIA_REWIND to "MediaRewind",
            KeyEvent.KEYCODE_CHANNEL_UP to "ChannelUp",
            KeyEvent.KEYCODE_CHANNEL_DOWN to "ChannelDown",
            KeyEvent.KEYCODE_PROG_RED to "ColorF0Red",
            KeyEvent.KEYCODE_PROG_GREEN to "ColorF1Green",
            KeyEvent.KEYCODE_PROG_YELLOW to "ColorF2Yellow",
            KeyEvent.KEYCODE_PROG_BLUE to "ColorF3Blue",
            KeyEvent.KEYCODE_0 to "0",
            KeyEvent.KEYCODE_9 to "9",
            KeyEvent.KEYCODE_MENU to "key menu down,key menu up",
            KeyEvent.KEYCODE_HEADSETHOOK to "key playPause down,key playPause up",
        )
        // Nobody presses a key on a page that shows nothing yet, and a WebView can drop it (check/page.html).
        eventually("the page has shown its word") { js("performance.getEntriesByType('paint').length > 0") == true }
        val window = keysOfTheWindow()
        val got = ways.mapValues { (key, way) ->
            js("heard.length = 0; keys.length = 0; 0")
            window.clear()
            val before = look {
                "focus ${it.hasWindowFocus()} on ${it.currentFocus?.javaClass?.simpleName}, touch ${it.stage.isInTouchMode}"
            }
            press(key)
            Thread.sleep(400)
            val page = js("keys.concat(heard).join()")
            if (page != way) tellTheRun("lost", "key $key: page \"$page\", window ${window.toList()}, $before; ${whoTakesKeys()}")
            page
        }
        assertEquals(ways.entries.joinToString("\n"), got.entries.joinToString("\n"))
    }

    /** The keys that come to Salon's window, before its views. Android and the keyboard's app come first. */
    private fun keysOfTheWindow(): MutableList<String> {
        val keys = Collections.synchronizedList(mutableListOf<String>())
        look {
            val own = it.window.callback
            it.window.callback = object : Window.Callback by own {
                override fun dispatchKeyEvent(event: KeyEvent): Boolean {
                    keys += if (event.action == KeyEvent.ACTION_DOWN) "down" else "up"
                    return own.dispatchKeyEvent(event)
                }
            }
        }
        return keys
    }

    private fun whoTakesKeys(): String {
        val windows = shell("dumpsys window").lines().filter { it.contains("mCurrentFocus=") }
        val about = Regex("mInputShown=|mCurId=|mServedView=")
        val keyboard = shell("dumpsys input_method").lines().filter { about.containsMatchIn(it) }
        return (windows + keyboard).joinToString(" ") { it.trim().take(200) }
    }

    @Test
    fun hiddenIsSaidFirstAndVisibleOnTheWayBack() {
        openAndGreet()
        app.moveToState(Lifecycle.State.CREATED)
        Thread.sleep(Shown.PAUSE_AFTER_MS + 1000)
        app.moveToState(Lifecycle.State.RESUMED)
        eventually("both are said") { heard() == "lifecycle hidden,lifecycle visible" }
    }

    @Test
    fun theScreenIsKeptOnWhenAskedOnly() {
        val on = { look { it.window.attributes.flags and FLAG_KEEP_SCREEN_ON != 0 } }
        assertEquals(false, on())
        look { it.keepScreenOn(true) }
        assertEquals(true, on())
        look { it.keepScreenOn(false) }
        assertEquals(false, on())
    }

    @Test
    fun aMessageLeavesItsTypeAndNumbersInTheLogAndNothingElse() {
        openAndGreet()
        shell("logcat -c")
        val login = "username: 'SALONUSER', password: 'SALONPASS'"
        // A name that leads nowhere: what the player says of a stream is PlayerTest's.
        say("{ type: 'player.load', id: 2, seq: 1, url: 'http://127.0.0.1:1/SALONUSER/SALONPASS', mode: 'live', container: 'ts' }")
        eventually("the load fails") { heard() == "player.error 2001 network 1,player.released 1" }
        js("heard.length = 0; 0")
        say("{ type: 'secrets.set', id: 3, account: '00112233445566778899aabbccddeeff', secrets: { $login } }")
        eventually("the login is kept") { heard() == "ok" }
        say("{ type: 'SALONUSER', id: 4 }")
        say("{ type: 'secrets.clear', id: 5 }")
        eventually("a refusal, and the login is gone") { heard() == "ok,error unknown-type,ok" }
        var log = ""
        eventually("the log is readable") {
            log = shell("logcat -d -b all")
            log.contains("< player.load 2 seq 1")
        }
        assertTrue(log.contains("< secrets.set 3"))
        assertEquals(emptyList<String>(), log.lines().filter { it.contains("SALONUSER") || it.contains("SALONPASS") })
    }
}
