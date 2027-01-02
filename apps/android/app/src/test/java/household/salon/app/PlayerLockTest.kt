package household.salon.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The rules of core/ports/native.ts, "The player": the same as the fake app's, which the page is tested with. */
@RunWith(RobolectricTestRunner::class)
class PlayerLockTest {
    private val streams = mutableListOf<FakeStream>()
    private val said = mutableListOf<String>()
    private var hidden = false
    private val lock = PlayerLock({ load, to -> FakeStream(load, to).also { streams += it } }, { hidden }) { type, fields ->
        said += listOf(type.removePrefix("player."), fields.opt("kind"), fields.get("seq")).filterNotNull().joinToString(" ")
    }

    private fun load(seq: Long) = lock.load(Load(seq, Address(ADDRESS), live = true, container = "ts", startAtSec = 0.0, muted = false, paused = false))
    private fun opened() = streams.map { it.load.seq }

    @Test
    fun `a load waits until the one before it is closed`() {
        load(1)
        load(2)
        assertEquals(listOf(1L), opened())
        assertTrue(streams[0].isClosing)
        assertEquals(emptyList<String>(), said)
        streams[0].closed()
        assertEquals(listOf("released 1"), said)
        assertEquals(listOf(1L, 2L), opened())
    }

    @Test
    fun `only the last of those that wait is opened, and each is released once`() {
        for (seq in 1L..5L) load(seq)
        assertEquals(listOf("released 2", "released 3", "released 4"), said)
        streams[0].closed()
        assertEquals(listOf(1L, 5L), opened())
        lock.release(5)
        lock.release(5)
        streams[1].closed()
        assertEquals(listOf("released 2", "released 3", "released 4", "released 1", "released 5"), said)
        assertEquals(2, streams.size)
    }

    @Test
    fun `a seq is used once, and may come back after the page`() {
        assertTrue(load(3))
        assertFalse(load(3))
        assertFalse(load(2))
        lock.drop()
        assertTrue(load(1))
    }

    @Test
    fun `an old load says nothing more but that it is released`() {
        load(1)
        val old = streams[0].to
        load(2)
        old.say("player.playing")
        old.failed(Failure("network"))
        streams[0].closed()
        old.say("player.ended")
        old.failed(Failure("network"))
        streams[1].to.say("player.firstFrame")
        assertEquals(listOf("released 1", "firstFrame 2"), said)
        assertFalse(streams[1].isClosing)
    }

    @Test
    fun `an error closes the stream by itself`() {
        load(1)
        streams[0].to.failed(Failure("http", 403, 2004))
        streams[0].to.failed(Failure("network"))
        assertTrue(streams[0].isClosing)
        lock.release(1)
        streams[0].closed()
        assertEquals(listOf("error http 1", "released 1"), said)
    }

    @Test
    fun `an order reaches the load it names, also one that waits, and no other`() {
        load(1)
        load(2)
        lock.command(1) { it.play() }
        lock.command(2) { it.mute(true) }
        lock.command(2) { it.pause() }
        lock.command(3) { it.play() }
        assertEquals(emptyList<String>(), streams[0].heard)
        streams[0].closed()
        assertEquals(listOf("mute true", "pause"), streams[1].heard)
        load(3)
        lock.command(3) { it.play() }
        load(4)
        streams[1].closed()
        assertEquals(emptyList<String>(), streams[2].heard)
    }

    @Test
    fun `hidden it opens nothing, and its own stop ends what plays and what waits`() {
        load(1)
        load(2)
        hidden = true
        lock.stop()
        streams[0].closed()
        load(3)
        assertEquals(listOf("released 2", "released 1", "error aborted 3", "released 3"), said)
        assertEquals(1, streams.size)
        hidden = false
        load(4)
        assertEquals(listOf(1L, 4L), opened())
    }

    @Test
    fun `one that waits isn't opened when the app is hidden meanwhile`() {
        load(1)
        load(2)
        lock.command(2) { it.pause() }
        hidden = true
        streams[0].closed()
        assertEquals(listOf("released 1", "error aborted 2", "released 2"), said)
        hidden = false
        load(3)
        assertEquals(listOf(1L, 3L), opened())
        assertEquals(emptyList<String>(), streams[1].heard)
    }

    @Test
    fun `a page that is gone hears nothing, and the next one still waits for the connection`() {
        load(1)
        load(2)
        lock.drop()
        lock.drop()
        load(1)
        assertEquals(1, streams.size)
        streams[0].closed()
        assertEquals(emptyList<String>(), said)
        streams[1].to.say("player.playing")
        assertEquals(listOf("playing 1"), said)
    }

    @Test
    fun `an address prints nothing, and is forgotten with its load`() {
        load(1)
        load(2)
        load(3)
        val address = streams[0].load.address
        assertEquals(ADDRESS, address.read())
        for (text in listOf("$address", "${streams[0].load}", "${Failure("http", 403)}")) assertFalse(text, text.contains("USER"))
        streams[0].closed()
        assertNull(address.read())
        lock.drop()
        streams[1].closed()
        assertNull(streams[1].load.address.read())
    }

    private companion object {
        const val ADDRESS = "http://provider.example:8080/live/USER/PASS/1.ts"
    }
}
