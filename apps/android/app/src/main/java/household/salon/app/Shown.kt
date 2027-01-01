package household.salon.app

import android.os.Handler
import android.os.Looper

/**
 * In front or not (US-47; `lifecycle` in core/ports/native.ts). Hidden: the page hears it at once, has
 * two seconds to save and release, and only then is its WebView paused.
 */
internal class Shown(private val bridge: Bridge, private val pause: (Boolean) -> Unit) {
    private val later = Handler(Looper.getMainLooper())
    private val pauseNow = Runnable {
        paused = true
        pause(true)
    }
    private var paused = false
    var hidden = false
        private set

    fun hide() {
        hidden = true
        bridge.lifecycle(hidden = true)
        later.postDelayed(pauseNow, PAUSE_AFTER_MS)
    }

    fun show() {
        later.removeCallbacks(pauseNow)
        if (paused) pause(false)
        paused = false
        if (hidden) {
            hidden = false
            bridge.lifecycle(hidden = false)
        }
    }

    fun end() = later.removeCallbacks(pauseNow)

    companion object {
        /** NATIVE_HIDDEN_STOP_MS. */
        const val PAUSE_AFTER_MS = 2000L
    }
}
