package household.salon.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat

/** What Android answers to who asks for the sound. */
internal enum class Answer { YES, WHEN_IT_IS_FREE, NO }

/** Android's side of the sound. */
internal interface Speaker {
    /** A new ask takes the place of the one before it, but after a no, which changes nothing. */
    fun ask(): Answer
    fun giveBack()
}

/**
 * The phone's sound ("audio focus"), asked for here only, and kept from one stream to the next. Were it
 * each player's own, one that hangs as it is closed would take it from the one after it, which then
 * pauses for good (docs/briefs/AND-04.md). It is held while an open stream wants to play, and
 * [KEPT_FOR_MS] longer; it tells that stream when it may. On the main thread.
 */
internal class Sound(private val speaker: Speaker, private val isHidden: () -> Boolean) {
    private enum class Has {
        NOTHING,
        IT,

        /** A call or a voice message has it, and it comes back by itself: to the next stream as well. */
        LENT,
    }

    private val later = Handler(Looper.getMainLooper())
    private val rest = Runnable(::leave)
    private var has = Has.NOTHING
    private var inPlayer = false

    /** The open stream is told here. */
    private var mayPlay: ((Boolean) -> Unit)? = null

    /** By the person, by the page as it opens, by another app's sound for good, or by Android's no: until the person plays it. */
    private var isPaused = false
    private var isOver = false

    /** A stream opens, and wants to play. Opened [paused], it asks for nothing: another app's music goes on. */
    fun open(paused: Boolean, mayPlay: (Boolean) -> Unit) {
        this.mayPlay = mayPlay
        isPaused = paused
        over(false)
    }

    /** The person's own play. It asks during a call as well: Android decides. */
    fun play() {
        isPaused = false
        ask()
        settle()
    }

    /** The person, or the headphones pulled out: also during a call, or the loudspeaker would go on after it. */
    fun pause() {
        isPaused = true
        settle()
    }

    /** The film is at its end, or goes on from an earlier place. */
    fun over(isOver: Boolean) {
        this.isOver = isOver
        if (!isOver && !isPaused && has != Has.LENT) ask()
        settle()
    }

    /** The stream's last connection is gone. A zap opens the next one at once. */
    fun closed() {
        mayPlay = null
        if (inPlayer && !isHidden()) settle() else leave()
    }

    /** The app is hidden. A stream that is open has its two seconds to end. */
    fun hidden() {
        if (mayPlay == null) leave()
    }

    /** The page is at [place]. On the player's screen another stream may be on its way. */
    fun at(place: String) {
        inPlayer = place.startsWith(Bars.PLAYER)
        if (!inPlayer && mayPlay == null) leave()
    }

    /** Android's word: AudioManager.AUDIOFOCUS_… */
    fun heard(change: Int) {
        // On its way while it was given back.
        if (has == Has.NOTHING) return
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> has = Has.IT
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> has = Has.LENT
            AudioManager.AUDIOFOCUS_LOSS -> lose()
            // A short sound over ours: Android lowers ours by itself, from Android 8 on.
            else -> return
        }
        settle()
    }

    /** Also when we have it: another app may have taken it, and Android 12 and later say so 2 s late. */
    private fun ask() {
        when (speaker.ask()) {
            Answer.YES -> has = Has.IT
            Answer.WHEN_IT_IS_FREE -> has = Has.LENT
            Answer.NO -> if (has == Has.NOTHING) lose()
        }
    }

    private fun lose() {
        isPaused = true
        leave()
    }

    private fun settle() {
        later.removeCallbacks(rest)
        if (has == Has.IT && (mayPlay == null || isPaused || isOver)) later.postDelayed(rest, KEPT_FOR_MS)
        mayPlay?.invoke(has == Has.IT && !isPaused)
    }

    /** Another app's music may come back. */
    private fun leave() {
        later.removeCallbacks(rest)
        if (has != Has.NOTHING) speaker.giveBack()
        has = Has.NOTHING
    }

    companion object {
        /** As long as the app's own stop takes once it is hidden. */
        const val KEPT_FOR_MS = 2000L
    }
}

/** The phone itself. [heard], and [unplugged] when the headphones are pulled out, come on the main thread. */
internal class PhoneSpeaker(private val context: Context, private val heard: (Int) -> Unit, unplugged: () -> Unit) : Speaker {
    private val sounds = context.getSystemService(AudioManager::class.java)
    private val plug = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = unplugged()
    }
    private var isListening = false

    /** The ask that counts. Each has a listener of its own: a late word about an older one is nobody's. */
    private var asked: AudioFocusRequest? = null

    private fun request(): AudioFocusRequest {
        lateinit var mine: AudioFocusRequest
        mine = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build(),
            )
            // During a call: not now, and by itself when it is over.
            .setAcceptsDelayedFocusGain(true)
            .setOnAudioFocusChangeListener({ if (asked === mine) heard(it) }, Handler(Looper.getMainLooper()))
            .build()
        return mine
    }

    override fun ask(): Answer {
        val next = request()
        val answer = when (sounds.requestAudioFocus(next)) {
            AudioManager.AUDIOFOCUS_REQUEST_GRANTED -> Answer.YES
            AudioManager.AUDIOFOCUS_REQUEST_DELAYED -> Answer.WHEN_IT_IS_FREE
            else -> {
                // Android keeps it in the app until then, and with it the whole screen.
                sounds.abandonAudioFocusRequest(next)
                return Answer.NO
            }
        }
        // Only now: no other app gets the sound in between.
        asked?.let(sounds::abandonAudioFocusRequest)
        asked = next
        if (!isListening) {
            val pulled = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
            ContextCompat.registerReceiver(context, plug, pulled, ContextCompat.RECEIVER_NOT_EXPORTED)
            isListening = true
        }
        return answer
    }

    override fun giveBack() {
        if (isListening) context.unregisterReceiver(plug)
        isListening = false
        asked?.let(sounds::abandonAudioFocusRequest)
        asked = null
    }
}
