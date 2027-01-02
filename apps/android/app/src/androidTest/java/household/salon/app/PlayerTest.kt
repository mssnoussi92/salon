package household.salon.app

import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.view.View
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.CountDownLatch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** The player and its lock: every kind of stream, one at a time, and how each one ends. */
@RunWith(AndroidJUnit4::class)
class PlayerTest : WithStreams() {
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
