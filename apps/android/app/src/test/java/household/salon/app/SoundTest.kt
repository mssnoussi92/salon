package household.salon.app

import android.content.Intent
import android.media.AudioManager
import android.media.AudioManager.AUDIOFOCUS_GAIN
import android.media.AudioManager.AUDIOFOCUS_LOSS
import android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
import android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK
import android.os.Looper
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class SoundTest {
    /** What the phone was asked, and what the streams were told: `a plays`, `a waits`. */
    private val said = mutableListOf<String>()
    private var answer = Answer.YES
    private var hidden = false
    private val sound = Sound(
        object : Speaker {
            override fun ask() = answer.also { said += "ask" }
            override fun giveBack() {
                said += "give back"
            }
        },
    ) { hidden }

    private fun open(name: String) = sound.open { said += if (it) "$name plays" else "$name waits" }
    private fun pass(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun heard(vararg what: String) {
        assertEquals(what.toList(), said)
        said.clear()
    }

    /** On the player's screen, with a stream that plays. */
    private fun playing() {
        sound.at("#/play/live/1")
        open("a")
        heard("ask", "a plays")
    }

    @Test
    fun `a zap asks for nothing`() {
        playing()
        sound.closed()
        pass(Sound.KEPT_FOR_MS - 1)
        open("b")
        pass(60_000)
        heard("b plays")
    }

    @Test
    fun `it goes back when nothing follows, and at once when the player's screen is left`() {
        playing()
        sound.closed()
        pass(Sound.KEPT_FOR_MS - 1)
        heard()
        pass(1)
        heard("give back")
        open("b")
        heard("ask", "b plays")
        sound.at("#/home")
        heard()
        sound.closed()
        heard("give back")
        sound.at("#/play/live/1")
        open("c")
        sound.closed()
        said.clear()
        sound.at("")
        heard("give back")
        pass(60_000)
        heard()
    }

    @Test
    fun `and at once when the app is hidden`() {
        playing()
        hidden = true
        sound.closed()
        heard("give back")
    }

    @Test
    fun `a pause gives it back after a moment, and the next play asks`() {
        playing()
        sound.pause()
        heard("a waits")
        pass(Sound.KEPT_FOR_MS)
        heard("give back")
        sound.play()
        heard("ask", "a plays")
        sound.pause()
        sound.play()
        pass(60_000)
        heard("a waits", "a plays")
    }

    @Test
    fun `a film at its end gives it back, and goes on from an earlier place`() {
        playing()
        sound.ended()
        pass(Sound.KEPT_FOR_MS)
        heard("give back")
        sound.goOn()
        heard("ask", "a plays")
    }

    @Test
    fun `refused, it opens paused until the person plays it`() {
        answer = Answer.NO
        open("a")
        heard("ask", "a waits")
        answer = Answer.YES
        sound.play()
        heard("ask", "a plays")
    }

    @Test
    fun `opened during a call, it plays when the call is over`() {
        answer = Answer.WHEN_IT_IS_FREE
        open("a")
        pass(600_000)
        heard("ask", "a waits")
        sound.heard(AUDIOFOCUS_GAIN)
        heard("a plays")
    }

    @Test
    fun `but not when the person has paused meanwhile`() {
        answer = Answer.WHEN_IT_IS_FREE
        open("a")
        sound.pause()
        sound.heard(AUDIOFOCUS_GAIN)
        heard("ask", "a waits", "a waits", "a waits")
        pass(Sound.KEPT_FOR_MS)
        heard("give back")
        sound.heard(AUDIOFOCUS_GAIN)
        heard()
    }

    @Test
    fun `a call pauses it for as long as it lasts`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        pass(600_000)
        heard("a waits")
        sound.heard(AUDIOFOCUS_GAIN)
        heard("a plays")
    }

    @Test
    fun `a pause during a call stays after it`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        sound.pause()
        sound.heard(AUDIOFOCUS_GAIN)
        heard("a waits", "a waits", "a waits")
    }

    @Test
    fun `a zap during a call doesn't speak over it, and plays after it`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        sound.closed()
        open("b")
        pass(600_000)
        heard("a waits", "b waits")
        sound.heard(AUDIOFOCUS_GAIN)
        heard("b plays")
    }

    @Test
    fun `the person's play during a call asks, and a no still waits for the call's end`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        answer = Answer.NO
        sound.play()
        heard("a waits", "ask", "a waits")
        sound.heard(AUDIOFOCUS_GAIN)
        heard("a plays")
    }

    @Test
    fun `another app's sound for good pauses it until the person plays it, or another`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS)
        sound.goOn()
        heard("a waits")
        sound.play()
        heard("ask", "a plays")
        sound.heard(AUDIOFOCUS_LOSS)
        sound.closed()
        open("b")
        heard("a waits", "ask", "b plays")
    }

    @Test
    fun `a short sound over ours is Android's to settle`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK)
        heard()
    }

    /** With Android's own classes, as Robolectric has them. */
    @Test
    fun `the phone is asked for as long as it plays, and says when the headphones are out`() {
        val context = RuntimeEnvironment.getApplication()
        val phone = shadowOf(context.getSystemService(AudioManager::class.java))
        val pull = { context.sendBroadcast(Intent(AudioManager.ACTION_AUDIO_BECOMING_NOISY)).also { pass(0) } }
        val speaker = PhoneSpeaker(context, { said += "heard $it" }, { said += "unplugged" })
        pull()
        heard()
        for ((code, means) in listOf(
            AudioManager.AUDIOFOCUS_REQUEST_FAILED to Answer.NO,
            AudioManager.AUDIOFOCUS_REQUEST_DELAYED to Answer.WHEN_IT_IS_FREE,
            AudioManager.AUDIOFOCUS_REQUEST_GRANTED to Answer.YES,
        )) {
            phone.setNextFocusRequestResponse(code)
            assertEquals(means, speaker.ask())
        }
        val asked = phone.lastAudioFocusRequest.audioFocusRequest
        assertEquals(AUDIOFOCUS_GAIN, asked.focusGain)
        assertEquals(true, asked.acceptsDelayedFocusGain())
        pull()
        heard("unplugged")
        speaker.giveBack()
        assertEquals(asked, phone.lastAbandonedAudioFocusRequest)
        pull()
        heard()
    }
}
