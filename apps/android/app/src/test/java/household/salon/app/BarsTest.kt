package household.salon.app

import android.os.Looper
import java.time.Duration
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class BarsTest {
    private val said = mutableListOf<String>()
    private val bars = Bars { said += if (it) "away" else "there" }
    private fun pass(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    @Test
    fun `away with a film, there half a second after it`() {
        bars.arrange(whole = true)
        assertEquals(emptyList<String>(), said)
        bars.open()
        assertEquals(listOf("away"), said)
        bars.closed()
        pass(Bars.BACK_AFTER_MS - 1)
        assertEquals(listOf("away"), said)
        pass(1)
        assertEquals(listOf("away", "there"), said)
    }

    @Test
    fun `a zap doesn't make them blink`() {
        bars.open()
        repeat(3) {
            bars.closed()
            pass(Bars.BACK_AFTER_MS - 1)
            bars.open()
        }
        pass(5000)
        assertEquals(listOf("away"), said)
    }

    @Test
    fun `a film in a part of the page leaves them there`() {
        bars.arrange(whole = false)
        bars.open()
        assertEquals(emptyList<String>(), said)
        // The phone is turned on its side, and back.
        bars.arrange(whole = true)
        bars.arrange(whole = false)
        assertEquals(listOf("away", "there"), said)
        bars.closed()
        bars.arrange(whole = true)
        pass(5000)
        assertEquals(listOf("away", "there"), said)
    }
}
