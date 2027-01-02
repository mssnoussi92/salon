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
    fun `between two streams of the player's screen they stay away, until it is left`() {
        bars.at("#/play/live/1")
        // The film's place comes after: a phone held upright shows its bars all along.
        assertEquals(emptyList<String>(), said)
        bars.open()
        bars.closed()
        pass(5000)
        bars.at("#/play/live/2")
        bars.open()
        assertEquals(listOf("away"), said)
        // Left with the film still on: half a second after it, as ever.
        bars.at("#/live")
        bars.closed()
        pass(Bars.BACK_AFTER_MS)
        assertEquals(listOf("away", "there"), said)

        bars.at("#/play/vod/3?acc=1")
        bars.open()
        bars.closed()
        pass(5000)
        bars.at("")
        assertEquals(listOf("away", "there", "away", "there"), said)
    }

    @Test
    fun `a swipe brings them for a while`() {
        bars.seen(true)
        bars.open()
        bars.seen(false)
        pass(Bars.GO_AFTER_MS * 2)
        assertEquals(listOf("away"), said)
        bars.seen(true)
        pass(Bars.GO_AFTER_MS - 1)
        // The film's place is said again, and the window's insets too.
        bars.arrange(whole = true)
        bars.seen(true)
        assertEquals(listOf("away"), said)
        pass(1)
        assertEquals(listOf("away", "away"), said)
        bars.seen(false)

        // By the swipe that is Back: at once, and not again later.
        bars.seen(true)
        bars.back()
        assertEquals(listOf("away", "away", "away"), said)
        bars.seen(false)
        bars.back()
        pass(Bars.GO_AFTER_MS * 2)
        assertEquals(listOf("away", "away", "away"), said)

        // Shown by a swipe, and then the film ends: they stay.
        bars.seen(true)
        bars.closed()
        pass(Bars.GO_AFTER_MS * 2)
        bars.back()
        assertEquals(listOf("away", "away", "away", "there"), said)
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
