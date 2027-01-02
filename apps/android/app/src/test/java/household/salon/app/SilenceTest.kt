package household.salon.app

import org.junit.Assert.assertEquals
import org.junit.Test

/** Made-up counts, one look every half second: after how many it is a silence, or null. */
class SilenceTest {
    private val silence = Silence(everyMs = 500)

    private fun look(wanted: Boolean = true, answers: Boolean = true, fed: Boolean = true, buffering: Boolean = true, skipped: Int = 0) =
        silence.look(wanted, answers, fed, buffering, skipped)

    private fun silentAfter(looks: Int, look: (Int) -> Boolean): Int? = (1..looks).firstOrNull(look)

    @Test
    fun `a thread that doesn't answer, fed or not`() = assertEquals(10, silentAfter(60) { look(answers = false, fed = false) })

    @Test
    fun `enough of the film and no picture`() = assertEquals(10, silentAfter(60) { look() })

    @Test
    fun `not a provider that takes its time`() = assertEquals(null, silentAfter(60) { look(fed = false) })

    @Test
    fun `not a person who has paused, and the time starts again with them`() {
        assertEquals(null, silentAfter(9) { look() })
        assertEquals(null, silentAfter(60) { look(wanted = false, answers = false) })
        assertEquals(10, silentAfter(60) { look() })
    }

    @Test
    fun `each has its own time`() {
        assertEquals(null, silentAfter(6) { look(answers = false, fed = false) })
        assertEquals(null, silentAfter(9) { look() })
    }

    /** 400 pictures after the last full one, by a decoder that does 40 a second. */
    @Test
    fun `not a film that catches up from its last full picture, until the decoder stops`() {
        assertEquals(null, silentAfter(20) { look(skipped = it * 20) })
        assertEquals(10, silentAfter(60) { look(skipped = 400) })
    }

    @Test
    fun `pictures skipped for want of a place to show them are no excuse`() =
        assertEquals(10, silentAfter(60) { look(buffering = false, skipped = it * 12) })
}
