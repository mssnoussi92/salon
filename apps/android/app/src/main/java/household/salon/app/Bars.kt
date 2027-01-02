package household.salon.app

import android.os.Handler
import android.os.Looper

/**
 * The phone's status and navigation bars: away while a film has the whole window, there in every other
 * case (docs/briefs/AND-05a.md §3). The page says nothing of them: an open stream, the rectangle of
 * `player.layout` and the page's own address are enough to know. On the main thread.
 */
internal class Bars(private val hide: (Boolean) -> Unit) {
    private val later = Handler(Looper.getMainLooper())
    private val comeBack = Runnable { if (!inPlayer) set(false) }
    private val goAgain = Runnable { if (away) hide(true) }
    private var isOpen = false
    private var inPlayer = false
    private var isWhole = true
    private var away = false
    private var there = true

    /** A stream opens. */
    fun open() {
        later.removeCallbacks(comeBack)
        isOpen = true
        if (isWhole) set(true)
    }

    /** Its last connection is gone. A zap opens the next one at once, and the bars don't blink for it. */
    fun closed() {
        isOpen = false
        later.postDelayed(comeBack, BACK_AFTER_MS)
    }

    /** [whole]: the film's place is the window, not a part of the page. */
    fun arrange(whole: Boolean) {
        isWhole = whole
        if (!whole) set(false) else if (isOpen) set(true)
    }

    /**
     * The page is at [place]. On the player's screen another stream may be on its way: after a cut, for a
     * busy account, while channels go by. So they come back when the person leaves that screen.
     */
    fun at(place: String) {
        inPlayer = place.startsWith(PLAYER)
        if (!inPlayer && !isOpen) set(false)
    }

    /** Android shows them, or not. A swipe brings them back over the film, and then they are ours to put away. */
    fun seen(there: Boolean) {
        if (there == this.there) return
        this.there = there
        later.removeCallbacks(goAgain)
        if (there) later.postDelayed(goAgain, GO_AFTER_MS)
    }

    /** The swipe that is Back shows them as well (seen on Android 16): the film may go on, so away at once. */
    fun back() {
        if (there && away) hide(true)
    }

    private fun set(now: Boolean) {
        if (now == away) return
        away = now
        hide(now)
    }

    companion object {
        const val BACK_AFTER_MS = 500L

        /** Time to press a key of theirs. */
        const val GO_AFTER_MS = 4000L

        /** The player's route (features/player). Were it another, the half second would be all. */
        const val PLAYER = "#/play/"
    }
}
