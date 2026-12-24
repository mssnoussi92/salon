package household.salon.measure

import android.view.KeyEvent
import android.view.View

/** One of the two things compared: Salon's page, or the same screens in Compose. */
interface Stage {
    val name: String
    val view: View

    /** The position the focus is on, -1 when it isn't in the list. */
    val index: Int

    /** Tiles on one line: one arrow down moves by this many. */
    val columns: Int

    /** The share of the screen's width and height it is drawn at; Android scales it up to the whole. */
    val share: Float get() = 1f

    /** Told at every change of the focus, right after it and before it is drawn. */
    var onFocus: () -> Unit

    /** Opens the 2,000 channels (`list`) or the 5,000 films (`wall`), the focus on the first. */
    suspend fun open(screen: String)

    fun press(event: KeyEvent)

    /** Returns when every key sent so far has been handled: a slow page may have many in hand. */
    suspend fun caughtUp() = Unit

    /**
     * Calls back when a frame that shows the state of now has been given to the screen: the moment
     * when that state was ready to be drawn, and the moment of the frame.
     */
    fun whenShown(done: (ready: Long, at: Long) -> Unit)

    fun close()
}
