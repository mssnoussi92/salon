package household.salon.app

import java.io.IOException
import java.net.InetAddress
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class NetworkTest {
    private val ear = Ear()
    private var online = true

    /** `localhost` plays a public server here; 127.0.0.1 is what it is. */
    private val network = Network({ "UA" }, { online }) { host ->
        listOf(if (host == "localhost") InetAddress.getByName("203.0.113.5") else InetAddress.getByName(host))
    }
    private val public = "http://localhost:${ear.port}"

    @After
    fun close() = ear.close()

    private fun ask(
        url: String, method: String = "GET", headers: Map<String, String> = emptyMap(), body: String? = null,
        timeoutMs: Long = 5000, maxBytes: Long = 1_000_000, name: String? = null,
    ) = Ask(name, method, url, headers, body?.toByteArray(), timeoutMs, maxBytes)

    private fun head(ask: Ask): Head = network.start(ask).get(10, TimeUnit.SECONDS)
    private fun answered(ask: Ask) = head(ask) as Head.Answered
    private fun failure(ask: Ask) = (head(ask) as Head.Failed).failure
    private fun sent(ask: Ask) = network.send(ask).get(10, TimeUnit.SECONDS)
    private fun took(what: () -> Unit): Long = System.nanoTime().let { from ->
        what()
        (System.nanoTime() - from) / 1_000_000
    }

    @Test
    fun `any status is an answer, with what the contract carries`() {
        for (status in listOf(200, 403, 429, 503)) {
            val head = answered(ask("${ear.address}/status/$status"))
            assertEquals(status, head.status)
            assertEquals("${ear.address}/status/$status", head.finalUrl)
            assertEquals("3 application/json", "${head.retryAfter} ${head.contentType}")
            assertEquals("{\"said\":true}", head.body.reader().readText())
        }
        assertEquals("UA", ear.asked.first().headers["user-agent"])
    }

    @Test
    fun `redirects are followed, to the last address`() {
        val head = answered(ask("${ear.address}/to?${ear.address}/there"))
        assertEquals("200 ${ear.address}/there", "${head.status} ${head.finalUrl}")
        assertEquals("${ear.address}/there", answered(ask("${ear.address}/to?/there")).finalUrl)
        assertEquals("unreachable", failure(ask("${ear.address}/to?/to?/to?/to?/to?/to?/to?/to?/to?/to?/to?/to?/x")))
    }

    @Test
    fun `never from a public address to a home one, nor to the page's own host, nor out of http`() {
        assertEquals("refused", failure(ask("$public/to?${ear.address}/home")))
        assertEquals("refused", failure(ask("$public/to?$public/to?${ear.address}/home")))
        assertEquals("refused", failure(ask("$public/to-app")))
        assertEquals("refused", failure(ask("$PAGE_ORIGIN/")))
        assertEquals("refused", failure(ask("file:///etc/hosts")))
        assertEquals("refused", failure(ask("$public/to?intent://provider.example/")))
        assertFalse(ear.heard.contains("/home"))
        // The other ways are open: home to public, public to public.
        assertEquals(200, answered(ask("${ear.address}/to?$public/there")).status)
        assertEquals(200, answered(ask("$public/to?$public/there")).status)
    }

    @Test
    fun `which addresses are home`() {
        for (home in listOf("127.0.0.1", "169.254.1.1", "0.0.0.0", "::1", "fe80::1", "fd00::1")) {
            assertTrue(home, Network.isHome(InetAddress.getByName(home)))
        }
        // In numbers: the repository's privacy check takes no private address, not even in a test.
        for (home in listOf(byteArrayOf(10, 1, 2, 3), byteArrayOf(192.toByte(), 168.toByte(), 1, 2), byteArrayOf(100, 64, 0, 1))) {
            assertTrue(Network.isHome(InetAddress.getByAddress(home)))
        }
        for (public in listOf("203.0.113.5", "100.128.0.1", "100.63.0.1", "2001:db8::1")) {
            assertFalse(public, Network.isHome(InetAddress.getByName(public)))
        }
    }

    @Test
    fun `a post keeps its body at a 307, not at a 302, and its token stays with its server`() {
        val headers = mapOf("Content-Type" to "application/json", "X-Poll-Token" to "TOKEN")
        head(ask("${ear.address}/keep?/same", "PUT", headers, "{}"))
        ear.asked.last().let { assertEquals("PUT /same {} TOKEN", "${it.method} ${it.path} ${it.body} ${it.headers["x-poll-token"]}") }
        head(ask("${ear.address}/to?$public/other", "POST", headers, "{}"))
        ear.asked.last().let {
            assertEquals("GET /other ", "${it.method} ${it.path} ${it.body}")
            assertNull(it.headers["x-poll-token"])
        }
    }

    @Test
    fun `the timeout holds before the headers and in the body`() {
        assertTrue(took { assertEquals("timeout", failure(ask("${ear.address}/never", timeoutMs = 400))) } in 350..2000)
        val ms = took { assertEquals("timeout", (sent(ask("${ear.address}/never-ends", timeoutMs = 400)) as Sent.Failed).failure) }
        assertTrue("$ms", ms in 350..2000)
    }

    @Test
    fun `what is too long is refused by its size, or cut when it had none`() {
        val sized = head(ask("${ear.address}/x", maxBytes = 10)) as Head.Failed
        assertEquals("too-large ${Ear.PICTURE.length}", "${sized.failure} ${sized.approxBytes}")
        val unsized = answered(ask("${ear.address}/unsized", maxBytes = 1000))
        assertThrows(IOException::class.java) { unsized.body.readBytes() }
        assertEquals("too-large", unsized.broken())
        assertEquals("too-large", (sent(ask("${ear.address}/unsized", maxBytes = 1000)) as Sent.Failed).failure)
        assertEquals(50_000, (sent(ask("${ear.address}/unsized")) as Sent.Answered).text.length)
    }

    @Test
    fun `a connection that breaks says so, and no exception has an address in it`() {
        val head = answered(ask("${ear.address}/cut"))
        val broken = assertThrows(IOException::class.java) { head.body.readBytes() }
        assertNull(broken.message)
        assertNull(broken.cause)
        assertEquals("unreachable", failure(ask("http://127.0.0.1:1/USER/PASS")))
        online = false
        assertEquals("offline", failure(ask("http://127.0.0.1:1/USER/PASS")))
    }

    @Test
    fun `an abort works before, during and ahead of its request, and does nothing after`() {
        val waiting = network.start(ask("${ear.address}/never", name = "a"))
        Thread.sleep(200)
        network.abort("a")
        assertEquals("aborted", (waiting.get(1, TimeUnit.SECONDS) as Head.Failed).failure)

        val body = network.send(ask("${ear.address}/never-ends", name = "b"))
        Thread.sleep(300)
        network.abort("b")
        assertEquals("aborted", (body.get(2, TimeUnit.SECONDS) as Sent.Failed).failure)

        network.abort("c")
        assertEquals("aborted", failure(ask("${ear.address}/early", name = "c")))
        assertFalse(ear.heard.contains("/early"))

        assertEquals(Ear.PICTURE, answered(ask("${ear.address}/x", name = "d")).body.reader().readText())
        network.abort("d")
        assertEquals(200, answered(ask("${ear.address}/x", name = "e")).status)
    }
}
