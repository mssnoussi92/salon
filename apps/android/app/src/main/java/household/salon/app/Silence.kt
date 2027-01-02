package household.salon.app

/**
 * Whether a start that says nothing is one that never will. Looked at every [everyMs] until the first
 * picture. Two things are, each for [AFTER_MS]: the player's own thread doesn't answer, or there is
 * enough of the film and no picture. A provider that takes its time is neither, and a person who has
 * paused waits for nothing.
 */
internal class Silence(private val everyMs: Long) {
    private var hungMs = 0L
    private var darkMs = 0L
    private var skipped = 0

    /**
     * [skipped] counts the pictures decoded and not shown. A film that starts far after its last full
     * picture needs all of those between, and is buffering while they go by. Not buffering, the player
     * may skip for good: it has nowhere to show them.
     */
    fun look(isWanted: Boolean, answers: Boolean, isFed: Boolean, isBuffering: Boolean, skipped: Int): Boolean {
        val isCatchingUp = isBuffering && skipped > this.skipped
        this.skipped = skipped
        hungMs = if (isWanted && !answers) hungMs + everyMs else 0
        darkMs = if (isWanted && isFed && !isCatchingUp) darkMs + everyMs else 0
        return hungMs >= AFTER_MS || darkMs >= AFTER_MS
    }

    companion object {
        /** Well under the page's own 15 s for a start. A decoder takes half a second, on a slow TV maybe two. */
        const val AFTER_MS = 5000L
    }
}
