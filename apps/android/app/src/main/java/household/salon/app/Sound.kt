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
    fun ask(): Answer
    fun giveBack()
}

/**
 * The phone's sound ("audio focus"), asked for once for the whole app and kept from one stream to the
 * next. Were it each player's own, one that hangs as it is closed would take it from the one after it,
 * which then pauses for good (docs/briefs/AND-04.md). It tells the open stream when it may play.
 * On the main thread.
 */
internal class Sound(private val speaker: Speaker, private val isHidden: () -> Boolean) {
    private enum class Has {
        /** Not asked for, or given back. */
        NOTHING,
        IT,

        /** A call or a voice message has it, and it comes back by itself. */
        LENT,

        /** Another app has it for good, or Android said no: the person's next play asks again. */
        LOST,
    }

    private val later = Handler(Looper.getMainLooper())
    private val rest = Runnable(::leave)
    private var has = Has.NOTHING
    private var inPlayer = false

    /** The person wants to hear the open stream: not paused by them, nor by another app for good. */
    private var isWanted = false
    private var mayPlay: ((Boolean) -> Unit)? = null

    /** A stream opens, and wants to play. During a call it waits with the one before it. */
    fun open(mayPlay: (Boolean) -> Unit) {
        this.mayPlay = mayPlay
        isWanted = true
        goOn()
    }

    /** The person's own play. It asks during a call as well: Android decides. */
    fun play() {
        isWanted = true
        ask()
        tell()
    }

    /** The person, or the headphones pulled out: also during a call, or the loudspeaker would go on after it. */
    fun pause() {
        isWanted = false
        restSoon()
        tell()
    }

    /** The film is at its end. */
    fun ended() = restSoon()

    /** And goes on from an earlier place. */
    fun goOn() {
        if (!isWanted) return
        if (has == Has.LENT) later.removeCallbacks(rest) else ask()
        tell()
    }

    /** The stream's last connection is gone. A zap opens the next one at once. */
    fun closed() {
        mayPlay = null
        isWanted = false
        if (inPlayer && !isHidden()) restSoon() else leave()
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
            AudioManager.AUDIOFOCUS_GAIN -> {
                has = Has.IT
                if (!isWanted) restSoon()
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> has = Has.LENT
            AudioManager.AUDIOFOCUS_LOSS -> {
                has = Has.LOST
                isWanted = false
            }
            // A short sound over ours: Android lowers ours by itself, from Android 8 on.
            else -> return
        }
        tell()
    }

    private fun ask() {
        later.removeCallbacks(rest)
        if (has == Has.IT) return
        has = when (speaker.ask()) {
            Answer.YES -> Has.IT
            Answer.WHEN_IT_IS_FREE -> Has.LENT
            Answer.NO -> if (has == Has.LENT) Has.LENT else Has.LOST
        }
    }

    private fun tell() {
        mayPlay?.invoke(isWanted && has == Has.IT)
    }

    private fun restSoon() {
        later.removeCallbacks(rest)
        later.postDelayed(rest, KEPT_FOR_MS)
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
internal class PhoneSpeaker(private val context: Context, heard: (Int) -> Unit, unplugged: () -> Unit) : Speaker {
    private val sounds = context.getSystemService(AudioManager::class.java)
    private val plug = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = unplugged()
    }
    private var isListening = false
    private val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build(),
        )
        // During a call: not now, and by itself when it is over.
        .setAcceptsDelayedFocusGain(true)
        .setOnAudioFocusChangeListener(heard, Handler(Looper.getMainLooper()))
        .build()

    override fun ask(): Answer {
        if (!isListening) {
            val pulled = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
            ContextCompat.registerReceiver(context, plug, pulled, ContextCompat.RECEIVER_NOT_EXPORTED)
            isListening = true
        }
        return when (sounds.requestAudioFocus(request)) {
            AudioManager.AUDIOFOCUS_REQUEST_GRANTED -> Answer.YES
            AudioManager.AUDIOFOCUS_REQUEST_DELAYED -> Answer.WHEN_IT_IS_FREE
            else -> Answer.NO
        }
    }

    override fun giveBack() {
        if (isListening) context.unregisterReceiver(plug)
        isListening = false
        sounds.abandonAudioFocusRequest(request)
    }
}
