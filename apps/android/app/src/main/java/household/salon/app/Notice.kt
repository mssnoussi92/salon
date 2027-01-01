package household.salon.app

import android.annotation.SuppressLint
import android.content.Context
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

/** The app's own words, when there is no page to say them: a sentence and one button. */
@SuppressLint("ViewConstructor")
internal class Notice(context: Context, sentence: String, action: Int, onAction: (Notice) -> Unit) :
    LinearLayout(context) {
    private val words = TextView(context)
    private val button = Button(context)

    init {
        orientation = VERTICAL
        gravity = Gravity.CENTER
        setBackgroundColor(context.getColor(R.color.night))
        val side = dp(48)
        setPadding(side, side, side, side)
        words.textSize = 20f
        words.setTextColor(context.getColor(R.color.words))
        words.gravity = Gravity.CENTER
        words.maxWidth = dp(560)
        words.text = sentence
        button.isAllCaps = false
        button.setText(action)
        button.setOnClickListener { onAction(this) }
        addView(words, LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
        addView(button, LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(24) })
        layoutParams = LayoutParams(MATCH_PARENT, MATCH_PARENT)
    }

    /** For the remote: OK acts at once. */
    fun takeFocus() = button.requestFocus()

    /** Other words, and nothing left to press. */
    fun sayOnly(sentence: Int) {
        words.setText(sentence)
        button.visibility = GONE
    }

    private fun dp(size: Int): Int = (size * resources.displayMetrics.density).roundToInt()
}
