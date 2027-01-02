package household.salon.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.os.Process
import android.os.SystemClock
import android.system.ErrnoException
import android.system.Os
import android.util.Log
import android.view.View
import android.view.View.MeasureSpec.EXACTLY
import android.view.View.MeasureSpec.makeMeasureSpec
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.media3.common.text.Cue
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.util.concurrent.CountDownLatch
import kotlin.math.abs
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeFalse
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TestName
import org.junit.runner.RunWith

/** The player and its lock, with a provider on this emulator: what it counts is what counts. */
@RunWith(AndroidJUnit4::class)
class PlayerTest : InTheApp() {
    private val panel = Panel(callersPorts = ::openPorts) { name ->
        // The repository keeps `.ts` files under another name.
        val stored = name.replace(Regex("\\.ts$"), ".mpegts")
        InstrumentationRegistry.getInstrumentation().context.assets.open(stored).use { it.readBytes() }
    }
    private var id = 10

    @get:Rule
    val test = TestName()

    /** The app and its tests are one process: the app's end of a line, while it is open, is open here. */
    private fun openPorts(): Set<Int> = File("/proc/self/fd").list().orEmpty().mapNotNull { number ->
        try {
            ParcelFileDescriptor.fromFd(number.toInt()).use { (Os.getsockname(it.fileDescriptor) as? InetSocketAddress)?.port }
        } catch (_: IOException) {
            null // Closed meanwhile.
        } catch (_: ErrnoException) {
            null // Not a socket.
        }
    }.toSet()

    @Before
    fun greet() = openAndGreet()

    @After
    fun closePanel() {
        tellTheRun("lines", "${test.methodName}: ${panel.story}")
        panel.close()
        // Rule 4: a stream's line is closed before the next stream asks for one.
        assertEquals(emptyList<String>(), panel.heldByTwo)
    }

    private fun load(seq: Int, way: String, mode: String = "vod", more: String = "") {
        val container = way.substringAfterLast('.')
        say(
            "{ type: 'player.load', id: ${id++}, seq: $seq, mode: '$mode', container: '$container', " +
                "url: '${panel.address}/${way.substringBefore('/')}/SALONUSER/SALONPASS/${way.substringAfter('/')}'$more }",
        )
    }
    private fun channel(seq: Int) = load(seq, "live/live.ts", "live")
    private fun tell(what: String, more: String = "", seq: Int = 1) = say("{ type: 'player.$what', id: ${id++}, seq: $seq$more }")
    private fun playing(seq: Int) = eventually("load $seq plays") { heard().contains("player.playing $seq") }
    private fun sec(): Double = (js("time === null ? -1 : time.sec") as Number).toDouble()
    private fun clear() = js("heard.length = 0; time = null; 0")
    private fun words(): String = look { it.stage.words }
    private fun oneAtATime() {
        if (panel.most > 1) Thread.sleep(2000)
        assertEquals("${panel.overlaps}", 1, panel.most)
    }
    private fun areBarsThere() = look { ViewCompat.getRootWindowInsets(it.stage)?.isVisible(WindowInsetsCompat.Type.statusBars()) } == true
    private fun isScreenKeptOn() = look { it.window.attributes.flags and FLAG_KEEP_SCREEN_ON != 0 }

    @Test
    fun aFilmPlaysFromWhereItIsAsked() {
        load(1, "movie/vod.mp4", more = ", startAtSec: 4")
        playing(1)
        // The first picture may be there before there is enough to go on.
        assertEquals("player.tracks 1,player.firstFrame 1,player.playing 1", heard().replace("player.stalled 1,", ""))
        eventually("the time moves") { sec() > 4.4 }
        assertTrue("${sec()}", sec() < 8)
        assertEquals(10.0, (js("time.durationSec") as Number).toDouble(), 0.2)
        assertEquals(true, js("time.buffered.toSec > time.sec && time.buffered.fromSec >= 4"))
        assertTrue(isScreenKeptOn())
        eventually("its end") { heard().endsWith("player.ended 1") }
        eventually("the screen may sleep") { !isScreenKeptOn() }
        tell("release")
        eventually("released") { heard().endsWith("player.released 1") }
        oneAtATime()
    }

    @Test
    fun everyKindOfStreamPlays() {
        var seq = 0
        for (film in listOf("movie/vod.mkv", "movie/live.ts", "plain/vod-long.mp4", "hls/master.m3u8")) {
            seq += 1
            load(seq, film)
            playing(seq)
        }
        seq += 1
        load(seq, "live/live.ts", "live")
        playing(seq)
        assertEquals(true, js("time.durationSec === undefined && time.buffered === undefined"))
        tell("release", seq = seq)
        eventually("the last is released") { heard().endsWith("player.released $seq") }
        assertEquals(0, panel.open)
        assertEquals((1..seq).joinToString(",") { "player.released $it" }, heard().split(",").filter { it.contains("released") }.joinToString(","))
    }

    @Test
    fun tenZapsNeverHaveTwoConnections() {
        channel(1)
        playing(1)
        // Some wait for their picture, some are gone before it.
        for (seq in 2..11) {
            channel(seq)
            if (seq % 3 == 0) playing(seq) else Thread.sleep(seq * 20L)
        }
        playing(11)
        oneAtATime()
        assertEquals(1, panel.open)
        tell("release", seq = 11)
        eventually("the last is released") { heard().endsWith("player.released 11") }
        assertEquals(0, panel.open)
        val said = heard().split(",")
        val (ends, words) = said.withIndex().partition { it.value.startsWith("player.released") }
        // Once each. One that never opened is released as it is replaced, maybe before an older one.
        assertEquals("$said", (1..11).map { "player.released $it" }.toSet(), ends.map { it.value }.toSet())
        assertEquals("$said", 11, ends.size)
        // One that speaks has opened: all those before it are closed, and say nothing more.
        for ((at, word) in words) {
            val seq = word.substringAfterLast(' ').toInt()
            assertEquals("$said", (1 until seq).toSet(), ends.filter { it.index < at }.map { it.value.substringAfterLast(' ').toInt() }.toSet())
        }
    }

    /** The film is there, and nothing shows it. In silence, that is a dark screen for good. */
    @Test
    fun aPictureThatNeverComesIsSaid() {
        look { it.stage.surface.visibility = View.GONE }
        load(1, "movie/vod-long.mp4")
        tell("pause")
        Thread.sleep(7000)
        assertEquals("a person who has paused waits for nothing", "player.tracks 1", heard())
        tell("play")
        eventually("it is said", 20) { heard().endsWith("player.released 1") }
        assertEquals("player.tracks 1,player.error 1003 timeout 1,player.released 1", heard())
        assertEquals(0, panel.open)
        look { it.stage.surface.visibility = View.VISIBLE }
        load(2, "movie/vod-long.mp4")
        playing(2)
        oneAtATime()
    }

    /** As when Android's service for decoders falls while one starts: Media3's thread waits for it for good. */
    @Test
    fun aPlayerThatHangsIsSaidAndAProviderThatTakesItsTimeIsNot() {
        load(1, "hang/film.mkv")
        Thread.sleep(7000)
        assertEquals("the provider takes its time", "", heard())
        val over = CountDownLatch(1)
        try {
            val itsThread = Thread.getAllStackTraces().keys.filterIsInstance<HandlerThread>()
                .filter { it.name == "ExoPlayer:Playback" }.maxBy { it.id }
            Handler(itsThread.looper).post { over.await() }
            eventually("it is said", 20) { heard().endsWith("player.released 1") }
            assertEquals("player.error 1003 timeout 1,player.released 1", heard())
            assertEquals(0, panel.open)
            load(2, "movie/vod-long.mp4")
            playing(2)
            oneAtATime()
        } finally {
            over.countDown()
        }
    }

    /**
     * One full picture in a minute, as after a resume: 1,400 to decode before the first that shows. No silence.
     * It doesn't prove the long case: the emulators need 2 to 3 s for them, and a silence is 5. `SilenceTest`
     * has that one with made-up counts; that Media3's own count rises meanwhile is read in its source.
     */
    @Test
    fun aFilmFarFromItsLastFullPictureIsNotSilent() {
        load(1, "movie/vod-far.mp4", more = ", startAtSec: 56")
        val from = SystemClock.elapsedRealtime()
        eventually("its first picture", 60) { Regex("player\\.(firstFrame|error)").containsMatchIn(heard()) }
        tellTheRun("catchingUp", "${SystemClock.elapsedRealtime() - from} ms")
        playing(1)
        assertFalse(heard(), heard().contains("player.error"))
        oneAtATime()
    }

    /** As channels are, in HLS: each has several lines open, and the next one waits for the end of all. */
    @Test
    fun fromPlaylistToPlaylistTheOldOneIsClosedFirst() {
        for (seq in 1..9) {
            load(seq, "hls-$seq/master.m3u8", "live")
            // Some play, some are gone while their parts are on their way.
            if (seq % 3 == 0) playing(seq) else Thread.sleep(seq * 50L)
        }
        tell("release", seq = 9)
        eventually("the last is released") { heard().endsWith("player.released 9") }
        assertEquals(0, panel.open)
    }

    @Test
    fun noLineIsLeftWithAProviderThatKeepsThem() {
        load(1, "keep/vod.mp4")
        playing(1)
        tell("release")
        eventually("released") { heard().endsWith("player.released 1") }
        assertEquals("${panel.overlaps}", 0, panel.open)
        oneAtATime()
    }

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
    fun theProvidersNoIsTheErrorAndNothingIsAskedTwice() {
        val answers = listOf(401, 403, 404, 503)
        answers.forEachIndexed { at, status ->
            clear()
            load(at + 1, "say-$status/film.mkv")
            eventually("$status") { heard() == "player.error 2004 http $status ${at + 1},player.released ${at + 1}" }
        }
        clear()
        load(5, "words/film.mkv")
        eventually("words in place of a film") { heard() == "player.error 3003 network 5,player.released 5" }
        assertEquals(answers.map { "say-$it/film.mkv" } + "words/film.mkv", panel.asked.toList())
        assertEquals(0, panel.open)
    }

    @Test
    fun aServerThatHangsIsLeftAtOnce() {
        load(1, "hang/film.mkv")
        eventually("it is asked") { panel.asked.size == 1 }
        val port = panel.callers.single()
        assertTrue("a line that is open is seen here", port in openPorts())
        val from = SystemClock.elapsedRealtime()
        tell("release")
        eventually("released") { heard() == "player.released 1" }
        assertFalse("and one that is closed is not", port in openPorts())
        assertTrue(SystemClock.elapsedRealtime() - from < 1500)
        assertEquals(0, panel.open)
    }

    @Test
    fun aLineThatBreaksIsTakenUpAgain() {
        load(1, "cut/vod.mp4")
        playing(1)
        eventually("the whole film") { heard().endsWith("player.ended 1") }
        assertEquals(2, panel.asked.size)
        assertTrue(panel.asked[1], Regex("cut/vod.mp4 \\d+-").matches(panel.asked[1]))
        clear()
        load(2, "cuts/vod.mp4")
        eventually("or the end of it") { heard().endsWith("player.error 2001 network 2,player.released 2") }
        oneAtATime()
    }

    @Test
    fun hiddenItStopsByItselfAndOpensNothing() {
        channel(1)
        playing(1)
        app.moveToState(Lifecycle.State.CREATED)
        Thread.sleep(3000)
        assertEquals(0, panel.open)
        channel(2)
        Thread.sleep(500)
        app.moveToState(Lifecycle.State.RESUMED)
        eventually("the page has heard it all") {
            // Until the app stops it, two seconds after it is hidden, the stream may still wait and go on.
            heard().substringAfter("lifecycle hidden,").split(",").filterNot { it == "player.stalled 1" || it == "player.playing 1" } ==
                listOf("player.released 1", "player.error aborted 2", "player.released 2", "lifecycle visible")
        }
        assertEquals(1, panel.asked.size)
        channel(3)
        playing(3)
    }

    @Test
    fun aPageThatIsGoneTakesItsStreamWithIt() {
        channel(7)
        playing(7)
        // The same page again, while the stream plays; its loads count from 1.
        reload()
        eventually("closed after a reload") { panel.open == 0 }
        listen()
        hello()
        channel(1)
        playing(1)
        // A page that says hello twice, without Android's word between them.
        say("{ type: 'hello', id: 1, protocol: { oldest: 1, newest: 1 }, buildId: 'b' }")
        eventually("closed after a hello") { panel.open == 0 }
        clear()
        channel(1)
        playing(1)
        val gone = page()
        crash(gone)
        eventually("closed after a crash") { panel.open == 0 }
        eventually("another WebView") { look { a -> a.page != null && a.page !== gone } }
        openAndGreet()
        channel(1)
        playing(1)
        oneAtATime()
        say("{ type: 'app.exit', id: 99 }")
        eventually("closed after the exit") { panel.open == 0 }
    }

    @Test
    fun aPictureThatNothingDecodesIsNotASoundAlone() {
        js(
            "window.why = null; { const was = SalonNative.onmessage; SalonNative.onmessage = e => { " +
                "const m = JSON.parse(e.data); if (m.type === 'player.error') why = m; was(e); }; } 0",
        )
        load(1, "movie/vod-theora.mkv")
        eventually("it is said") { heard() == "player.error 4005 decode 1,player.released 1" }
        assertEquals(true, js("why.soundAlone"))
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

    @Test
    fun nothingOfAStreamReachesLogcat() {
        shell("logcat -c")
        load(1, "movie/vod.mp4")
        playing(1)
        load(2, "hls/master.m3u8")
        playing(2)
        for ((at, way) in listOf("say-403/film.mkv", "words/film.ts", "cuts/vod.mkv", "movie/vod-theora.mkv").withIndex()) {
            load(at + 3, way)
            eventually(way) { heard().contains("player.error") && heard().endsWith("player.released ${at + 3}") }
        }
        channel(9)
        playing(9)
        crash(page())
        eventually("closed") { panel.open == 0 }
        Log.i("SalonTest", "the end of the player's noise")
        var log = ""
        eventually("the log is readable") {
            log = shell("logcat -d -b all")
            log.contains("the end of the player's noise")
        }
        assertTrue(log.contains("< player.load 10 seq 1"))
        val secrets = listOf("SALONUSER", "SALONPASS", "SALONTOKEN", panel.address, "vod.mp4", "master.m3u8")
        assertEquals(emptyList<String>(), log.lines().filter { line -> secrets.any(line::contains) })
        // Salon's own lines for this one: other apps of the phone have the same player, and say so.
        val own = shell("logcat -d -b all --pid=${Process.myPid()}")
        assertTrue(own.contains("the end of the player's noise"))
        assertEquals(emptyList<String>(), own.lines().filter { it.contains("AndroidXMedia3") })
    }
}
