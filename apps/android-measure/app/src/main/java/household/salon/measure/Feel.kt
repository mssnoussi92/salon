package household.salon.measure

import android.graphics.Color
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.TextView
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.random.Random

/**
 * The person's part, on the TV and in French: look at the picture behind the list, try the two
 * lists with the real remote without knowing which is which, press each key once.
 */
class Feel(private val activity: MeasureActivity, private val report: Report) {
    private val words = TextView(activity).apply {
        setBackgroundColor(Color.argb(235, 11, 14, 20))
        setTextColor(Color.WHITE)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
        gravity = Gravity.CENTER
        setPadding(40, 28, 40, 28)
        isFocusable = false
    }

    suspend fun go() {
        val nativeFirst = Random.nextBoolean()
        val order = if (nativeFirst) listOf("native", "page") else listOf("page", "native")
        activity.video()
        for ((at, kind) in order.withIndex()) {
            val letter = if (at == 0) "A" else "B"
            activity.show(kind, "list", overVideo = true)
            say(
                "Liste $letter sur 2. Regarde l'image qui bouge derrière, puis essaie ↓ et ↑ : " +
                    "vite, lentement, et une flèche tenue.\nOK quand tu as fini.",
            )
            report.line("prompt", "wants" to "arrows")
            until { it == KeyEvent.KEYCODE_DPAD_CENTER || it == KeyEvent.KEYCODE_ENTER }
        }
        val better = choose("Laquelle répond le mieux ?\n←  A        ↓  Pareil        →  B")
        report.line("better", "value" to if (better == "=") "=" else order[if (better == "A") 0 else 1])
        val hole = choose("As-tu vu un trou, un éclair ou une image décalée ?\n←  Oui        ↓  Je ne sais pas        →  Non")
        report.line("hole", "value" to mapOf("A" to "yes", "=" to "unsure", "B" to "no")[hole])
        for ((name, code) in KEYS) {
            say("Appuie une fois sur :  $name\n(Si ta télécommande ne l'a pas, attends 6 secondes.)")
            report.line("prompt", "wants" to "key", "code" to code)
            val key = withTimeoutOrNull(6_000) { next() }
            report.line(
                "key",
                "asked" to name,
                "code" to key?.keyCode,
                "scan" to key?.scanCode,
                "same" to (key?.keyCode == code),
            )
        }
        say("Merci ! OK pour lancer la mesure (environ 40 minutes, sans le son).\nTu peux l'arrêter quand tu veux avec Retour ou Accueil.")
        report.line("prompt", "wants" to "ok")
        until { it == KeyEvent.KEYCODE_DPAD_CENTER || it == KeyEvent.KEYCODE_ENTER }
        activity.personKey = null
    }

    private fun say(text: String) {
        words.text = text
        (words.parent as? FrameLayout)?.removeView(words)
        activity.overlay(words, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
    }

    private suspend fun choose(question: String): String {
        say(question)
        report.line("prompt", "wants" to "choice")
        val code = until {
            it == KeyEvent.KEYCODE_DPAD_LEFT || it == KeyEvent.KEYCODE_DPAD_RIGHT || it == KeyEvent.KEYCODE_DPAD_DOWN
        }
        return when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> "A"
            KeyEvent.KEYCODE_DPAD_RIGHT -> "B"
            else -> "="
        }
    }

    /** Waits for one of these keys; the arrows of a list go through to the list meanwhile. */
    private suspend fun until(wanted: (Int) -> Boolean): Int {
        val pressed = CompletableDeferred<Int>()
        val since = SystemClock.uptimeMillis()
        activity.personKey = { event ->
            val mine = wanted(event.keyCode)
            if (mine && event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && event.eventTime > since) {
                pressed.complete(event.keyCode)
            }
            mine
        }
        return pressed.await().also { activity.personKey = { true } }
    }

    private suspend fun next(): KeyEvent {
        val pressed = CompletableDeferred<KeyEvent>()
        val since = SystemClock.uptimeMillis()
        activity.personKey = { event ->
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && event.eventTime > since) {
                pressed.complete(event)
            }
            true
        }
        return pressed.await().also { activity.personKey = { true } }
    }

    private companion object {
        val KEYS = listOf(
            "OK" to KeyEvent.KEYCODE_DPAD_CENTER,
            "Retour" to KeyEvent.KEYCODE_BACK,
            "Lecture / Pause" to KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
            "Avance rapide" to KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
            "Retour rapide" to KeyEvent.KEYCODE_MEDIA_REWIND,
            "Stop" to KeyEvent.KEYCODE_MEDIA_STOP,
            "Chaîne +" to KeyEvent.KEYCODE_CHANNEL_UP,
            "Chaîne −" to KeyEvent.KEYCODE_CHANNEL_DOWN,
            "Menu ou Options" to KeyEvent.KEYCODE_MENU,
            "Info" to KeyEvent.KEYCODE_INFO,
            "Touche rouge" to KeyEvent.KEYCODE_PROG_RED,
            "Chiffre 1" to KeyEvent.KEYCODE_1,
        )
    }
}
