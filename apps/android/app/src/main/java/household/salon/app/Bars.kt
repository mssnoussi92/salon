package household.salon.app

import android.os.Handler
import android.os.Looper

/**
 * The phone's status and navigation bars: away while a film has the whole window, there in every other
 * case (docs/briefs/AND-05a.md §3). The page says nothing of them: an open stream and the rectangle of
 * `player.layout` are enough to know. On the main thread.
 */
internal class Bars(private val hide: (Boolean) -> Unit) {
    private val later = Handler(Looper.getMainLooper())
    private val comeBack = Runnable { set(false) }
    private var isOpen = false
    private var isWhole = true
    private var away = false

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

    private fun set(now: Boolean) {
        if (now == away) return
        away = now
        hide(now)
    }

    companion object {
        const val BACK_AFTER_MS = 500L
    }
}
