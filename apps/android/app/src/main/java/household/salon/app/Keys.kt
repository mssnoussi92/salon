package household.salon.app

import android.view.KeyEvent

/**
 * The keys that Chromium keeps from the page: each becomes a `key` message. All others go to the
 * WebView, which gives them to the page as `keydown`: one press has one way. BridgeTest presses every
 * key of the remote and looks at both.
 */
internal object Keys {
    fun actionOf(event: KeyEvent): String? = when (event.keyCode) {
        KeyEvent.KEYCODE_MENU -> "menu"
        KeyEvent.KEYCODE_HEADSETHOOK -> "playPause"
        else -> null
    }

    fun phaseOf(event: KeyEvent): String = when {
        event.action == KeyEvent.ACTION_UP -> "up"
        event.repeatCount > 0 -> "repeat"
        else -> "down"
    }
}
