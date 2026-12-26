package household.salon.app

/**
 * Counts the renderer's losses. One is Android short of memory: the page comes back by itself. Several
 * close together would go on for ever: the person is asked.
 */
internal class Falls(private val now: () -> Long) {
    private val recent = ArrayDeque<Long>()

    /** True: too many, too close. */
    fun another(): Boolean {
        val at = now()
        recent.addLast(at)
        while (at - recent.first() > WITHIN_MS) recent.removeFirst()
        return recent.size >= TOO_MANY
    }

    fun forget() = recent.clear()

    companion object {
        const val TOO_MANY = 3
        const val WITHIN_MS = 120_000L
    }
}
