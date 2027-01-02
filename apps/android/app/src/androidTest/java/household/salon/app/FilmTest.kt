package household.salon.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.SystemClock
import android.view.View
import android.view.View.MeasureSpec.EXACTLY
import android.view.View.MeasureSpec.makeMeasureSpec
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.common.text.Cue
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlin.math.abs
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeFalse
import org.junit.Test
import org.junit.runner.RunWith

/** What a person sees and hears of a film, and what the phone does around it. */
@RunWith(AndroidJUnit4::class)
class FilmTest : WithStreams() {
    private fun words(): String = look { it.stage.words }
    private fun areBarsThere() = look { ViewCompat.getRootWindowInsets(it.stage)?.isVisible(WindowInsetsCompat.Type.statusBars()) } == true

    @Test
    fun pauseSeekSoundAndSubtitlesDoWhatTheySay() {
        load(1, "movie/vod-sounds.mkv")
        playing(1)
        val decodesAc3 = look { Facts.of(it) }.getJSONObject("decoders").getJSONArray("audio").toString().contains("\"ac3\"")
        fun track(path: String) = JSONObject(js("JSON.stringify(tracks)") as String).run {
            getJSONArray(path.substringBefore('.')).getJSONObject(path.substringAfter('.').toInt())
        }
        assertEquals("fr", track("audio.0").getString("lang"))
        assertEquals(!decodesAc3, track("audio.0").has("playable"))
        // The one that plays by itself: another sound of the film when the first has no decoder.
        assertEquals(!decodesAc3, track("audio.1").optBoolean("isDefault"))
        assertEquals("ar", track("text.0").getString("lang"))
        assertEquals("", words())

        tell("selectText", ", track: '${track("text.0").getString("id")}'")
        eventually("the subtitles") { words().startsWith("ترجمة") }
        tell("selectAudio", ", track: '${track("audio.1").getString("id")}'")
        eventually("the other sound") { track("audio.1").optBoolean("isDefault") }

        tell("pause")
        eventually("the pause") { heard().endsWith("player.paused 1") }
        assertEquals(false, isScreenKeptOn())
        Thread.sleep(500)
        val at = sec()
        Thread.sleep(1000)
        assertEquals(at, sec(), 0.01)
        clear()
        tell("seek", ", sec: 8.5")
        eventually("the seek") { sec() in 8.4..8.6 }
        eventually("its subtitles") { words() == "ترجمة مثال 5" }
        tell("selectText", ", track: null")
        eventually("no subtitles") { words() == "" }
        tell("play")
        eventually("it goes on") { heard().contains("player.playing 1") }
        eventually("to its end") { heard().endsWith("player.ended 1") }
        // Another load's commands do nothing.
        tell("seek", ", sec: 1", seq = 2)
        Thread.sleep(500)
        assertTrue(heard().endsWith("player.ended 1"))
        oneAtATime()
    }

    @Test
    fun aPlaylistHasItsSoundsAndSubtitles() {
        load(1, "hls/master.m3u8")
        playing(1)
        assertEquals("fr,ar ar", js("tracks.audio.map(t => t.lang).join() + ' ' + tracks.text.map(t => t.lang).join()"))
        js("{ const t = tracks.text[0].id, a = tracks.audio[1].id; window.ids = [t, a]; } 0")
        tell("selectText", ", track: ids[0]")
        tell("selectAudio", ", track: ids[1]")
        eventually("the subtitles") { words().startsWith("ترجمة") }
        eventually("the other sound") { js("tracks.audio[1].isDefault === true") == true }
        tell("release")
        eventually("closed") { panel.open == 0 }
    }

    @Test
    fun theFilmIsSeenUnderThePageWhereThePageSays() {
        val (x, y, w, h) = listOf(100, 60, 640, 360)
        say("{ type: 'player.layout', id: 5, rect: { x: $x, y: $y, w: $w, h: $h }, fit: 'contain', subtitles: { lift: 30, size: 100 } }")
        load(1, "movie/vod-long.mp4", more = ", muted: true")
        playing(1)
        fun box(view: View) = IntArray(2).also(view::getLocationInWindow).let { (left, top) -> listOf(left, top, view.width, view.height) }
        eventually("its place") { look { box(it.stage.surface) } == listOf(x, y, w, h) }
        Thread.sleep(1000)
        val screen = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot().copy(Bitmap.Config.ARGB_8888, false)
        // The test picture has many colours. Around it, the page being clear, is the window's night.
        val film = (0 until 16).map { screen.getPixel(x + 20 + it * 38, y + h / 3) }.toSet()
        assertTrue("$film", film.size > 4)
        val night = look { it.getColor(R.color.night) }
        val beside = screen.getPixel(x + w + 40, y + h / 2)
        fun parts(color: Int) = listOf(Color.red(color), Color.green(color), Color.blue(color))
        assertTrue("${parts(beside)}", parts(night).zip(parts(beside)).all { (a, b) -> abs(a - b) <= 3 })

        say("{ type: 'player.layout', id: 6, rect: null, fit: 'cover', subtitles: { lift: 0, size: 150 } }")
        eventually("the whole window") {
            look { a -> box(a.stage).let { (_, _, sw, sh) -> sw == a.window.decorView.width && a.stage.surface.width >= sw && a.stage.surface.height >= sh } }
        }
        tell("release")
        eventually("nothing of it is left") { look { it.stage.visibility == View.GONE } }

        // After a player that hung: another surface, in the same place.
        look { it.stage.renew() }
        load(2, "movie/vod.mp4")
        playing(2)
        assertEquals(0, look { it.stage.indexOfChild(it.stage.surface) })
    }

    @Test
    fun theSubtitlesAreLightWordsOnABandOfTheNight() {
        val (w, h) = 1280 to 720
        val drawn = look { activity ->
            val stage = Stage(activity)
            stage.arrange(Place(size = 300))
            stage.say(listOf(Cue.Builder().setText("MMMM").build()))
            stage.measure(makeMeasureSpec(w, EXACTLY), makeMeasureSpec(h, EXACTLY))
            stage.layout(0, 0, w, h)
            Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { stage.draw(Canvas(it)) }
        }
        val colors = IntArray(w * h).also { drawn.getPixels(it, 0, w, 0, 0, w, h) }.groupBy { it }.mapValues { it.value.size }
        val (words, band) = look { it.getColor(R.color.words) to it.getColor(R.color.band) }
        assertTrue("words: ${colors[words]}", (colors[words] ?: 0) > 1000)
        // On the stage's black: what shows through the band.
        fun through(part: Int) = part * Color.alpha(band) / 255
        val (r, g, b) = listOf(through(Color.red(band)), through(Color.green(band)), through(Color.blue(band)))
        val under = colors.filterKeys { abs(Color.red(it) - r) <= 2 && abs(Color.green(it) - g) <= 2 && abs(Color.blue(it) - b) <= 2 }
        assertTrue("band: $under", under.values.sum() > 1000)
    }

    @Test
    fun aPhonesBarsAreAwayWhileAFilmHasTheWindow() {
        assumeFalse(look { Facts.isTv(it) })
        fun place(rect: String) =
            say("{ type: 'player.layout', id: ${id++}, rect: $rect, fit: 'contain', subtitles: { lift: 30, size: 100 } }")
        place("null")
        eventually("the bars") { areBarsThere() }
        channel(1)
        playing(1)
        eventually("the bars are away") { !areBarsThere() }
        channel(2)
        eventually("the next channel") {
            assertFalse("they blink", areBarsThere())
            heard().contains("player.playing 2")
        }
        place("{ x: 0, y: 200, w: 640, h: 360 }")
        eventually("the film has a part of the page") { areBarsThere() }
        place("null")
        eventually("the film has it all again") { !areBarsThere() }
        tell("release", seq = 2)
        eventually("the film is over") { areBarsThere() }

        // On the player's screen another stream may be on its way: a cut's waits, a busy account.
        js("location.hash = '#/play/live/3'; 0")
        channel(3)
        playing(3)
        tell("release", seq = 3)
        eventually("between two streams") { heard().endsWith("player.released 3") }
        Thread.sleep(Bars.BACK_AFTER_MS * 3)
        assertFalse("they come between two streams", areBarsThere())
        js("location.hash = '#/live'; 0")
        eventually("the person has left the player") { areBarsThere() }
        // What they cover was said at the hello: it is the same with and without them.
        assertFalse(heard(), heard().contains("insets"))
    }

    /** A phone without keys: the edge's swipe is Back at once, though the bars are away. */
    @Test
    fun oneSwipeIsBackOverAFilmAndTheBarsGoAgain() {
        assumeFalse(look { Facts.isTv(it) })
        // android.yml turns them on. Without them this fails: skipped, nobody would know.
        assertEquals("the phone has gestures", "2", shell("settings get secure navigation_mode").trim())
        val (wide, high) = look { it.window.decorView.run { width to height } }
        load(1, "movie/vod-long.mp4")
        playing(1)
        swipe("from the side", "1 ${high / 2} ${wide / 2} ${high / 2}") { heard().split(",").contains("back") }
        // It shows them too; the app doesn't wait its 4 s then.
        eventually("they go with Back", 2) { !areBarsThere() }

        swipe("from the top", "${wide / 2} 1 ${wide / 2} ${high / 2}") { areBarsThere() }
        eventually("they go again") { !areBarsThere() }
    }

    /**
     * One swipe, and what it has to do. A slow emulator can send a swipe's moves too late, or none of them,
     * and Android drops it: then there is another, three in all. Each one starts over the film alone, by
     * Android's own word, so it is always one swipe that did it.
     */
    private fun swipe(from: String, way: String, does: () -> Boolean) {
        var lost = ""
        for (number in 1..3) {
            closeNotifications()
            eventually("the film is alone") { !areBarsThere() && isFilmAlone() }
            shell("input swipe $way 200")
            val end = SystemClock.elapsedRealtime() + 5000
            while (SystemClock.elapsedRealtime() < end) {
                if (does()) return tellTheRun("swipes", "$from: $number$lost")
                Thread.sleep(50)
            }
            lost += "\nlost: ${theSwipe()}"
        }
        fail("three swipes $from did nothing$lost")
    }

    private fun systemUi() = shell("dumpsys activity service com.android.systemui/.SystemUIService")

    /** Android's NAV_BAR_HIDDEN (2) is there, its NOTIFICATION_PANEL_EXPANDED (4) isn't. */
    private fun isFilmAlone(): Boolean {
        val flags = Regex("mSysUiStateFlags=(\\d+)").find(systemUi())?.groupValues?.get(1)?.toLong() ?: 0
        return (flags and 6L) == 2L
    }

    /**
     * What Android says of the last swipe: how its gesture of Back took it (`alw`: it may be one; `disbld`:
     * the gesture is off, as under the open panel), and the last touches with their times.
     */
    private fun theSwipe(): String {
        val (side, others) = systemUi().lines().filter { it.contains("Gesture [") }.partition { it.contains("left=TRUE") }
        val touches = shell("dumpsys input").lines().dropWhile { !it.contains("RecentQueue") }.take(11)
            .filter { it.contains("MotionEvent") }
            .map { touch -> Regex("eventTime=\\d+|action=\\w+").findAll(touch).joinToString(" ") { it.value } }
        return (listOfNotNull(side.lastOrNull(), others.lastOrNull()).map { it.trim().take(200) } + touches).joinToString("\n")
    }
}
