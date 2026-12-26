package household.salon.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** `/native/` and `http.send` with Android's own HTTP and WebView; the rules are in NetworkTest. */
@RunWith(AndroidJUnit4::class)
class NativeTest : InTheApp() {
    private val ear = Ear()

    @After
    fun closeEar() = ear.close()

    private fun get(path: String, more: String = ""): Any? = jsLater(
        "fetch('/native/', { headers: { 'X-Salon-Url': '${ear.address}$path', 'X-Salon-Timeout': '5000' $more } })" +
            ".then(async r => [r.status, r.headers.get('X-Salon-Status'), r.headers.get('X-Salon-Failure'), " +
            "await r.text().then(t => t.length, () => 'broken')].join(' '))",
    )

    @Test
    fun aRequestWithoutTheAddressIsRefused() {
        openCheckPage()
        assertEquals(403, jsLater("fetch('/native/').then(r => r.status)"))
        assertEquals("refused", picture("/native/"))
        assertEquals("200  refused 0", jsLater(REFUSED))
    }

    @Test
    fun thePageGetsTheRealAnswer() {
        openCheckPage()
        assertEquals("200 403  13", get("/status/403"))
        assertEquals("200 200  50000", get("/unsized"))
        assertEquals("200 200  broken", get("/cut"))
        assertEquals("200 200  broken", get("/unsized", ", 'X-Salon-Max-Bytes': '1000'"))
        assertEquals("200  too-large 0", get("/x", ", 'X-Salon-Max-Bytes': '10'"))
        assertEquals("200  timeout 0", get("/never", ", 'X-Salon-Timeout': '500'"))
        assertEquals("200 200  broken", get("/never-ends", ", 'X-Salon-Timeout': '1000'"))
        get("/x", ", 'X-Poll-Token': 'TOKEN', 'X-Other': 'no'")
        val asked = ear.asked.last().headers
        assertEquals("TOKEN", asked["x-poll-token"])
        assertEquals(setOf("host", "connection", "user-agent", "accept", "accept-encoding", "x-poll-token"), asked.keys)
        assertTrue(requireNotNull(asked["user-agent"]).contains("Chrome/"))
    }

    @Test
    fun theWorkerGetsItToo() {
        openCheckPage()
        val said = jsLater(
            "new Promise(done => { const w = new Worker('/check/fetcher.js'); w.onmessage = e => done(e.data); " +
                "w.postMessage({ 'X-Salon-Url': '${ear.address}/status/200' }); })",
        )
        assertEquals("200  application/json 13", said)
    }

    /** ADR-0021 §3 needs them side by side: Chromium holds a thread for each until its headers come. */
    @Test
    fun manyRequestsGoTogether() {
        openCheckPage()
        val ms = jsLater(
            "(async () => { const from = performance.now(); await Promise.all([...Array(12)].map((_, i) => " +
                "fetch('/native/', { headers: { 'X-Salon-Url': '${ear.address}/late' + i } }).then(r => r.text()))); " +
                "return Math.round(performance.now() - from); })()",
        ) as Int
        assertTrue("12 requests of 1 s took $ms ms", ms < 5000)
    }

    @Test
    fun anAbortEndsARequestThatWaits() {
        openCheckPage()
        js("window.heard = []; SalonNative.onmessage = e => { heard.push(JSON.parse(e.data)); }; 0")
        js("window.say = m => SalonNative.postMessage(JSON.stringify(m)); 0")
        js("say({ type: 'hello', id: 1, protocol: { oldest: 1, newest: 1 }, buildId: 'b' }); 0")
        eventually("hello is answered") { js("heard.length") as Int >= 2 }
        js("setTimeout(() => say({ type: 'http.abort', id: 2, request: 'r-1' }), 500); 0")
        assertEquals("200  aborted 0", get("/never", ", 'X-Salon-Request': 'r-1'"))
        js(
            "heard.length = 0; say({ type: 'http.send', id: 3, request: 'r-2', method: 'PUT', " +
                "url: '${ear.address}/status/201', headers: { 'Content-Type': 'application/json' }, body: '{\"é\":1}', timeoutMs: 5000 }); 0",
        )
        eventually("http.send is answered") { js("heard.length") == 1 }
        assertEquals("http.answer 3 201 {\"said\":true}", js("[heard[0].type, heard[0].to, heard[0].result.status, heard[0].result.body].join(' ')"))
        assertEquals("PUT", ear.asked.last().method)
    }

    @Test
    fun noAddressReachesLogcat() {
        openCheckPage()
        shell("logcat -c")
        assertEquals("200  unreachable 0", jsLater(REFUSED.replace("file:///x", "http://127.0.0.1:1/SALONUSER/SALONPASS")))
        assertEquals("200  unreachable 0", jsLater(REFUSED.replace("file:///x", "http://nowhere.invalid/SALONUSER/SALONPASS")))
        assertEquals("200 200  broken", get("/cut", ", 'X-Salon-Request': 'SALONUSER'"))
        assertEquals("200 200  71", get("/SALONUSER/SALONPASS").toString().replace("${Ear.PICTURE.length}", "71"))
        val log = shell("logcat -d -b all")
        assertEquals(emptyList<String>(), log.lines().filter { it.contains("SALONUSER") || it.contains("SALONPASS") })
    }

    private companion object {
        const val REFUSED = "fetch('/native/', { headers: { 'X-Salon-Url': 'file:///x' } }).then(async r => " +
            "[r.status, r.headers.get('X-Salon-Status'), r.headers.get('X-Salon-Failure'), (await r.text()).length].join(' '))"
    }
}
