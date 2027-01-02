package household.salon.app

import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.HandlerThread
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** The phone's sound, which other apps want too. Each decision is SoundTest's: here Android answers. */
@RunWith(AndroidJUnit4::class)
class OneSoundTest : WithStreams() {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val sounds = context.getSystemService(AudioManager::class.java)

    /** Another app, for Android: who asks is known by its listener. */
    private fun another(gain: Int, heard: (Int) -> Unit = {}): AudioFocusRequest {
        val other = AudioFocusRequest.Builder(gain).setOnAudioFocusChangeListener(heard).build()
        assertEquals(AudioManager.AUDIOFOCUS_REQUEST_GRANTED, sounds.requestAudioFocus(other))
        return other
    }
    private fun end(other: AudioFocusRequest) = sounds.abandonAudioFocusRequest(other)

    /** How often this app stands in Android's list of those who have the sound or wait for it. */
    private fun asked() = shell("dumpsys audio").lines().count { it.contains("pack: ${context.packageName} ") && it.contains("gain: ") }

    /** The sounds of a film or a channel that Android has running now. */
    private fun running() = sounds.activePlaybackConfigurations.count {
        it.audioAttributes.contentType == AudioAttributes.CONTENT_TYPE_MOVIE
    }

    /** Where a zap happens: on any other screen the sound goes as soon as nothing is open. */
    private fun goTo(place: String) {
        js("location.hash = '$place'; 0")
        eventually("the app knows it") { look { it.page?.place } == place }
    }

    private fun paused(seq: Int) = eventually("load $seq is paused") { heard().endsWith("player.paused $seq") }
    private fun playingAgain(seq: Int) = eventually("load $seq plays again") { heard().endsWith("player.playing $seq") }

    /**
     * A player that hangs as it is closed asks for nothing late. With Media3's own asking, the one after it
     * was paused for good in 4 rounds of 6 (docs/briefs/AND-04.md).
     */
    @Test
    fun aPlayerThatHangsLeavesTheSoundToTheNextOne() {
        goTo("#/play/live/1")
        for (seq in listOf(1, 3, 5)) {
            channel(seq)
            playing(seq)
            // Taken and free again: whoever plays has to ask anew.
            end(another(AudioManager.AUDIOFOCUS_GAIN).also { paused(seq) })
            val over = CountDownLatch(1)
            try {
                val itsThread = Thread.getAllStackTraces().keys.filterIsInstance<HandlerThread>()
                    .filter { it.name == "ExoPlayer:Playback" }.maxBy { it.id }
                Handler(itsThread.looper).post { over.await() }
                tell("play", seq = seq)
                channel(seq + 1)
                playing(seq + 1)
            } finally {
                over.countDown()
            }
            Thread.sleep(3000)
            assertEquals(heard(), false, heard().contains("player.paused ${seq + 1}"))
            assertEquals(1, asked())
        }
        oneAtATime()
    }

    @Test
    fun aSoundThatIsLentComesBackToTheStreamThatIsOpenThen() {
        goTo("#/play/live/1")
        channel(1)
        playing(1)
        assertEquals(1, asked())
        var voice = another(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        paused(1)
        // A zap meanwhile: its picture, and no word over the voice.
        channel(2)
        eventually("its first picture") { heard().contains("player.firstFrame 2") }
        paused(2)
        Thread.sleep(3000)
        assertEquals(heard(), false, heard().contains("player.playing 2"))
        end(voice)
        playingAgain(2)

        voice = another(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        paused(2)
        tell("pause", seq = 2)
        end(voice)
        Thread.sleep(1500)
        assertEquals("a pause meanwhile stays", "player.paused 2", heard().substringAfterLast(','))
        tell("play", seq = 2)
        playingAgain(2)
        oneAtATime()
    }

    /** As the page opens a paused film, or a paused channel, whose line broke. Another app's music goes on meanwhile. */
    @Test
    fun aStreamThatOpensPausedShowsItsPictureWithoutASound() {
        goTo("#/play/movie/1")
        val lost = CopyOnWriteArrayList<Int>()
        val music = another(AudioManager.AUDIOFOCUS_GAIN) { lost += it }
        load(1, "movie/vod.mp4", more = ", startAtSec: 4, paused: true")
        var most = 0
        eventually("its first picture") {
            most = maxOf(most, running())
            heard().contains("player.firstFrame 1")
        }
        paused(1)
        repeat(20) {
            Thread.sleep(100)
            most = maxOf(most, running())
        }
        assertEquals("player.tracks 1,player.firstFrame 1,player.paused 1", heard())
        assertEquals("no sound of it", 0, most)
        assertEquals("the music goes on", emptyList<Int>(), lost)
        assertEquals("at its place", 4.0, sec(), 0.05)
        assertEquals("the screen may sleep", false, isScreenKeptOn())

        tell("play")
        playing(1)
        eventually("the time moves") { sec() > 4.4 }
        assertTrue("${sec()}", sec() < 8)
        eventually("its sound") { running() == 1 }
        eventually("the music's end") { lost == listOf(AudioManager.AUDIOFOCUS_LOSS) }
        end(music)

        load(2, "live/live.ts", "live", ", paused: true")
        eventually("its first picture") { heard().contains("player.firstFrame 2") }
        paused(2)
        Thread.sleep(2000)
        assertEquals(heard(), false, heard().contains("player.playing 2"))
        tell("play", seq = 2)
        playing(2)
        oneAtATime()
    }

    /** As when a call goes on: the page closes the stream it has paused, and the person leaves Salon. */
    @Test
    fun hiddenWithNothingOpenItWaitsForTheSoundNoLonger() {
        goTo("#/play/live/1")
        channel(1)
        playing(1)
        val voice = another(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        paused(1)
        tell("release")
        eventually("released") { heard().endsWith("player.released 1") }
        Thread.sleep(3000)
        assertEquals("the voice, and Salon that waits: another stream may follow", 2, asked())
        app.moveToState(Lifecycle.State.CREATED)
        eventually("only the voice", 10) { asked() == 1 }
        end(voice)
        Thread.sleep(500)
        assertEquals("and nothing comes back to it", 0, asked())
    }

    @Test
    fun aSoundTakenForGoodIsThePersonsToTakeBackAndGoesWithTheStream() {
        goTo("#/play/live/1")
        channel(1)
        playing(1)
        end(another(AudioManager.AUDIOFOCUS_GAIN).also { paused(1) })
        Thread.sleep(1500)
        assertEquals("player.paused 1", heard().substringAfterLast(','))
        assertEquals(0, asked())
        tell("play")
        playingAgain(1)
        assertEquals(1, asked())
        tell("pause")
        eventually("paused, it is free after a moment") { asked() == 0 }
        tell("play")
        playingAgain(1)
        tell("release")
        eventually("released") { heard().endsWith("player.released 1") }
        eventually("nothing follows") { asked() == 0 }

        channel(2)
        playing(2)
        goTo("#/live")
        assertEquals("it still plays", 1, asked())
        tell("release", seq = 2)
        eventually("released") { heard().endsWith("player.released 2") }
        assertEquals("the person has left the player", 0, asked())
    }
}
