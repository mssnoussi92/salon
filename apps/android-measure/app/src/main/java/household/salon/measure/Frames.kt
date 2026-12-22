package household.salon.measure

import android.os.Build
import android.os.SystemClock
import android.view.Choreographer
import android.view.View

/**
 * The one finish line, for the page and for Compose: the moment when the next frame of this window
 * has been given to the screen. The panel's own delay is left out of both.
 */
fun View.whenDrawn(done: (Long) -> Unit) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        viewTreeObserver.registerFrameCommitCallback {
            val now = SystemClock.uptimeMillis()
            post { done(now) }
        }
        invalidate()
    } else {
        invalidate()
        Choreographer.getInstance().postFrameCallback {
            Choreographer.getInstance().postFrameCallback { done(SystemClock.uptimeMillis()) }
        }
    }
}
