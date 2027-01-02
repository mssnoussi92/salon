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
import org.junit.Assert.assertSame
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

    private fun open(name: String, paused: Boolean = false) =
        sound.open(paused) { said += if (it) "$name plays" else "$name waits" }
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
    fun `a zap asks again, and nothing is given back in between`() {
        playing()
        sound.closed()
        pass(Sound.KEPT_FOR_MS - 1)
        open("b")
        pass(60_000)
        heard("ask", "b plays")
        // A no takes nothing away.
        answer = Answer.NO
        sound.closed()
        open("c")
        heard("ask", "c plays")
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
        sound.hidden()
        heard()
        sound.closed()
        heard("give back")
    }

    /** The page closes a stream that a call has paused for 30 s. */
    @Test
    fun `also when nothing is open any more, and a call goes on`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        sound.closed()
        pass(600_000)
        heard("a waits")
        sound.hidden()
        heard("give back")
        sound.hidden()
        heard()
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
        heard("a waits", "ask", "a plays")
    }

    /** A paused film whose line broke: another app's music goes on. */
    @Test
    fun `a stream that opens paused asks for nothing before its play`() {
        sound.at("#/play/movie/1")
        open("a", paused = true)
        sound.over(false)
        pass(60_000)
        heard("a waits", "a waits")
        sound.play()
        heard("ask", "a plays")
        // Paused a moment ago, and opened again: what was held goes back as it would have.
        sound.pause()
        sound.closed()
        open("b", paused = true)
        heard("a waits", "b waits")
        pass(Sound.KEPT_FOR_MS)
        heard("give back")
    }

    @Test
    fun `opened paused during a call, it stays so after it`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        sound.closed()
        open("b", paused = true)
        sound.heard(AUDIOFOCUS_GAIN)
        heard("a waits", "b waits", "b waits")
        pass(Sound.KEPT_FOR_MS)
        heard("give back")
        sound.play()
        heard("ask", "b plays")
    }

    @Test
    fun `a film at its end gives it back, and goes on from an earlier place`() {
        playing()
        sound.over(true)
        heard("a plays")
        pass(Sound.KEPT_FOR_MS)
        heard("give back")
        sound.over(false)
        heard("ask", "a plays")
    }

    @Test
    fun `refused, it opens paused until the person plays it, or another`() {
        answer = Answer.NO
        open("a")
        sound.over(false)
        heard("ask", "a waits", "a waits")
        open("b")
        heard("ask", "b waits")
        answer = Answer.YES
        sound.play()
        heard("ask", "b plays")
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
        pass(600_000)
        heard("a waits", "a waits")
        sound.heard(AUDIOFOCUS_GAIN)
        pass(Sound.KEPT_FOR_MS)
        heard("a waits", "give back")
        sound.heard(AUDIOFOCUS_GAIN)
        heard()
    }

    /** At once, or the page's own new try, 3 s after an error. */
    @Test
    fun `a stream that follows during a call doesn't speak over it, and plays after it`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        for (next in listOf("b", "c")) {
            sound.closed()
            if (next == "c") pass(3000)
            open(next)
        }
        pass(600_000)
        heard("a waits", "b waits", "c waits")
        sound.heard(AUDIOFOCUS_GAIN)
        heard("c plays")
    }

    @Test
    fun `a call that outlasts the stream leaves nothing held`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        sound.closed()
        pass(600_000)
        heard("a waits")
        sound.heard(AUDIOFOCUS_GAIN)
        pass(Sound.KEPT_FOR_MS)
        heard("give back")
        open("b")
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        sound.closed()
        sound.at("#/home")
        heard("ask", "b plays", "b waits", "give back")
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
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT)
        answer = Answer.YES
        sound.play()
        heard("a waits", "ask", "a plays")
    }

    @Test
    fun `another app's sound for good pauses it until the person plays it, or another`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS)
        sound.over(false)
        sound.heard(AUDIOFOCUS_GAIN)
        heard("give back", "a waits", "a waits")
        sound.play()
        heard("ask", "a plays")
        sound.heard(AUDIOFOCUS_LOSS)
        sound.closed()
        open("b")
        heard("give back", "a waits", "ask", "b plays")
    }

    @Test
    fun `a short sound over ours is Android's to settle`() {
        playing()
        sound.heard(AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK)
        heard()
    }

    /** Android 12 and later tell it to the one who has lost the sound 2 s late, after fading it out. */
    @Test
    fun `a late word about an older ask pauses nobody`() {
        val context = RuntimeEnvironment.getApplication()
        val phone = shadowOf(context.getSystemService(AudioManager::class.java))
        lateinit var ours: Sound
        ours = Sound(PhoneSpeaker(context, { ours.heard(it) }, {})) { false }
        fun play(name: String) = ours.open(false) { said += if (it) "$name plays" else "$name waits" }
        ours.at("#/play/live/1")
        play("a")
        val first = phone.lastAudioFocusRequest
        // Another app takes it here, and nobody tells us. A zap:
        ours.closed()
        play("b")
        assertEquals("only once the next is asked for", first.audioFocusRequest, phone.lastAbandonedAudioFocusRequest)
        first.listener.onAudioFocusChange(AUDIOFOCUS_LOSS)
        heard("a plays", "b plays")
        // Left, and another one opened:
        val second = phone.lastAudioFocusRequest
        ours.at("#/live")
        ours.closed()
        ours.at("#/play/live/3")
        play("c")
        second.listener.onAudioFocusChange(AUDIOFOCUS_LOSS)
        heard("c plays")
        // And a no leaves the ask before it in its place.
        val third = phone.lastAudioFocusRequest
        phone.setNextFocusRequestResponse(AudioManager.AUDIOFOCUS_REQUEST_FAILED)
        ours.play()
        third.listener.onAudioFocusChange(AUDIOFOCUS_LOSS)
        heard("c plays", "c waits")
    }

    @Test
    fun `a refused ask is given back as well, and the one before it stays`() {
        val context = RuntimeEnvironment.getApplication()
        val phone = shadowOf(context.getSystemService(AudioManager::class.java))
        val speaker = PhoneSpeaker(context, { said += "heard $it" }, {})
        assertEquals(Answer.YES, speaker.ask())
        val first = phone.lastAudioFocusRequest
        phone.setNextFocusRequestResponse(AudioManager.AUDIOFOCUS_REQUEST_FAILED)
        assertEquals(Answer.NO, speaker.ask())
        assertSame(phone.lastAudioFocusRequest.audioFocusRequest, phone.lastAbandonedAudioFocusRequest)
        first.listener.onAudioFocusChange(AUDIOFOCUS_LOSS)
        heard("heard $AUDIOFOCUS_LOSS")
    }

    /** With Android's own classes, as Robolectric has them. */
    @Test
    fun `the phone is asked for as long as it plays, and says when the headphones are out`() {
        val context = RuntimeEnvironment.getApplication()
        val phone = shadowOf(context.getSystemService(AudioManager::class.java))
        val pull = { context.sendBroadcast(Intent(AudioManager.ACTION_AUDIO_BECOMING_NOISY)).also { pass(0) } }
        val speaker = PhoneSpeaker(context, { said += "heard $it" }, { said += "unplugged" })
        for ((code, means) in listOf(
            AudioManager.AUDIOFOCUS_REQUEST_FAILED to Answer.NO,
            AudioManager.AUDIOFOCUS_REQUEST_DELAYED to Answer.WHEN_IT_IS_FREE,
            AudioManager.AUDIOFOCUS_REQUEST_GRANTED to Answer.YES,
        )) {
            pull()
            heard(*if (means == Answer.YES) arrayOf("unplugged") else emptyArray())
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
