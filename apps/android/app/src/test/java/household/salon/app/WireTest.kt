package household.salon.app

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource.HttpDataSourceException
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import java.io.File
import java.net.InetAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The player's connections, without the player. Its real ones are PlayerTest's, on an emulator. */
@RunWith(RobolectricTestRunner::class)
class WireTest {
    private val film = ByteArray(200_000) { (it % 251).toByte() }
    private val panel = Panel(callersPorts = ::openPorts) { film }
    private val ear = Ear()
    private val wires = mutableListOf<Wire>()
    private val lines = mutableListOf<DataSource>()

    @After
    fun close() {
        // As Media3 does, whatever happened: a place is free once each line is closed.
        lines.forEach { it.close() }
        wires.forEach(::cut)
        panel.close()
        ear.close()
    }

    /**
     * The ports of the lines that are open at our end, as on the emulators (WithStreams): on a busy runner a
     * goodbye was seen missing for 2 ms after the next caller. A line that is closed has no inode any more.
     */
    private fun openPorts(): Set<Int> = listOf("tcp", "tcp6")
        .flatMap { File("/proc/self/net/$it").readLines().drop(1) }
        .map { it.trim().split(Regex("\\s+")) }
        .filter { it[9] != "0" }
        .map { it[1].substringAfterLast(':').toInt(16) }
        .toSet()

    /** Who is at the panel, and still there from our end. */
    private fun held(): List<Int> = openPorts().let { ours -> panel.callers.filter { it in ours } }

    /** `localhost` plays a public server here, as in NetworkTest. */
    private fun wire(address: String, endless: Boolean = false) = Wire(
        Address(address), endless, { "UA" },
        Way { host -> listOf(InetAddress.getByName(if (host == "localhost") "203.0.113.5" else host)) },
    ).also { wires += it }
    private fun wireTo(way: String, endless: Boolean = false) = wire("${panel.address}/$way/USER/PASS/film", endless)
    private fun Wire.line() = createDataSource().also { lines += it }
    private fun cut(wire: Wire) = CountDownLatch(1).let { done ->
        wire.cut { done.countDown() }
        assertTrue(done.await(5, TimeUnit.SECONDS))
    }

    private val load = Uri.parse("${Wire.SCHEME}://load/1")
    private fun part(from: Long, uri: Uri = load) = DataSpec.Builder().setUri(uri).setPosition(from).build()
    private fun DataSource.rest(): ByteArray {
        val into = ByteArray(film.size + 1)
        var got = 0
        while (true) {
            val more = read(into, got, into.size - got)
            if (more == C.RESULT_END_OF_INPUT) return into.copyOf(got)
            got += more
        }
    }

    @Test
    fun `it reads a film, or a part of it, whatever the server makes of parts`() {
        for (way in listOf("movie", "plain")) {
            for (from in listOf(0, 150_000)) {
                val line = wireTo(way).line()
                assertEquals(way, film.size - from.toLong(), line.open(part(from.toLong())))
                assertArrayEquals(film.copyOfRange(from, film.size), line.rest())
                // The parts of a playlist are beside where the answer came from.
                assertEquals("/t/$way/film", line.uri?.path)
                line.close()
                cut(wires.last())
            }
        }
        val end = wireTo("movie").line()
        assertEquals(0, end.open(part(film.size.toLong())))
        assertEquals(C.RESULT_END_OF_INPUT, end.read(ByteArray(9), 0, 9))
    }

    @Test
    fun `a channel has no length, whatever its server says`() {
        val line = wireTo("movie", endless = true).line()
        assertEquals(C.LENGTH_UNSET.toLong(), line.open(part(0)))
        assertEquals(film.size, line.rest().size)
    }

    @Test
    fun `each try asks for the real address, so its token is fresh`() {
        val line = wireTo("movie").line()
        repeat(2) {
            line.open(part(0))
            line.close()
        }
        assertEquals(listOf("movie/film", "movie/film"), panel.asked.toList())
        // Left, then asked again.
        assertEquals("${panel.overlaps}", 1, panel.most)
    }

    @Test
    fun `an error has the status, and no address anywhere in it`() {
        val said = mutableListOf<Throwable>()
        val no = wireTo("say-403")
        said += assertThrows(InvalidResponseCodeException::class.java) { no.line().open(part(0)) }
            .also { assertEquals(403, it.responseCode) }
        assertFalse(no.answered)
        cut(no)
        val nobody = wire("http://127.0.0.1:1/USER/PASS")
        said += assertThrows(HttpDataSourceException::class.java) { nobody.line().open(part(0)) }
        cut(nobody)
        val broken = wireTo("cut").line()
        broken.open(part(0))
        assertTrue(wires.last().answered)
        said += assertThrows(HttpDataSourceException::class.java) { broken.rest() }
        for (error in said) {
            assertNull(error.cause)
            assertEquals(Uri.EMPTY, (error as HttpDataSourceException).dataSpec.uri)
            assertFalse(error.stackTraceToString().contains("USER"))
        }
    }

    @Test
    fun `a load that has been in public never goes home, its later parts neither`() {
        val public = "http://localhost:${ear.port}"
        assertThrows(HttpDataSourceException::class.java) {
            wire("$public/to?${ear.address}/home").line().open(part(0))
        }
        cut(wires.last())
        val playlist = wire("$public/list").line()
        playlist.open(part(0))
        playlist.close()
        assertThrows(HttpDataSourceException::class.java) {
            playlist.open(part(0, Uri.parse("${ear.address}/home")))
        }
        cut(wires.last())
        assertFalse(ear.heard.contains("/home"))
    }

    @Test
    fun `from home it may go anywhere, and again at each try`() {
        // A tuner on the shelf, which leads out. A film with its index at the end asks twice at once.
        val line = wire("${ear.address}/to?http://localhost:${ear.port}/there").line()
        repeat(2) {
            line.open(part(0))
            line.close()
        }
        assertEquals(2, ear.heard.count { it == "/there" })
        // What comes from there still doesn't lead home.
        assertThrows(HttpDataSourceException::class.java) { line.open(part(0, Uri.parse("${ear.address}/home"))) }
        assertFalse(ear.heard.contains("/home"))
    }

    @Test
    fun `cut ends what hangs, and nothing opens after it`() {
        val wire = wireTo("hang")
        val line = wire.line()
        val ended = CountDownLatch(1)
        thread {
            runCatching { line.open(part(0)) }
            ended.countDown()
        }
        while (panel.asked.isEmpty()) Thread.sleep(10)
        cut(wire)
        assertTrue(ended.await(1, TimeUnit.SECONDS))
        assertEquals(emptyList<Int>(), held())
        assertThrows(HttpDataSourceException::class.java) { wire.line().open(part(0)) }
        assertEquals(1, panel.asked.size)
    }

    @Test
    fun `a player that hangs and never closes its line doesn't keep the place for ever`() {
        val stuck = wireTo("live", endless = true)
        stuck.line().open(part(0))
        assertEquals(1, held().size)
        val done = CountDownLatch(1)
        stuck.cut { done.countDown() }
        assertFalse(done.await(2, TimeUnit.SECONDS))
        assertTrue(done.await(3, TimeUnit.SECONDS))
        assertEquals(emptyList<Int>(), held())
        wireTo("movie").line().open(part(0))
        assertEquals("${panel.overlaps}", 1, panel.most)
        // And it opens nothing more, should it wake up.
        assertThrows(HttpDataSourceException::class.java) { stuck.line().open(part(0)) }
        assertEquals(listOf("live/film", "movie/film"), panel.asked.toList())
    }

    @Test
    fun `no load connects while another has a place, whoever opened it`() {
        val first = wireTo("movie").line()
        first.open(part(0))
        val second = wireTo("plain").line()
        val opened = CountDownLatch(1)
        thread {
            second.open(part(0))
            opened.countDown()
        }
        assertFalse(opened.await(300, TimeUnit.MILLISECONDS))
        first.close()
        // Between two parts of a film the place is still its own.
        assertFalse(opened.await(300, TimeUnit.MILLISECONDS))
        cut(wires.first())
        assertTrue(opened.await(2, TimeUnit.SECONDS))
        assertEquals("${panel.overlaps}", 1, panel.most)
    }
}
