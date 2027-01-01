package household.salon.app

import android.security.NetworkSecurityPolicy
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PageTest : InTheApp() {
    private val network = Ear()

    @After
    fun closeNetwork() = network.close()

    @Test
    fun salonOpensFromTheApk() {
        eventually("Salon draws something") { js("document.querySelector('#app > *') !== null") == true }
        assertEquals(PAGE_ORIGIN, js("location.origin"))
    }

    @Test
    fun theAppSendsThePolicyWithThePageAndItsWorker() {
        openCheckPage()
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        val worker = requireNotNull(assets.list("web/assets")).single { it.startsWith("data-worker") }
        for (path in listOf("/", "/assets/$worker", "/r/any/assets/$worker")) {
            val policy = jsLater("fetch('$path').then(r => r.status + ' ' + r.headers.get('Content-Security-Policy'))")
            assertEquals(path, "200 $PAGE_CSP", policy)
        }
    }

    @Test
    fun thePolicyHolds() {
        openCheckPage()
        js("window.broken = []; addEventListener('securitypolicyviolation', e => broken.push(e.effectiveDirective)); 0")
        assertEquals("rejected", jsLater("fetch('${network.address}/USER')"))
        js("{ const s = document.createElement('script'); s.textContent = 'window.inline = 1'; document.body.append(s); } 0")
        eventually("both are told") { js("broken.length") == 2 }
        assertTrue((js("broken.join()") as String).contains("connect-src"))
        assertEquals("undefined", js("typeof inline"))
        assertEquals("refused", worker("${network.address}/USER"))
        assertEquals(emptyList<String>(), network.heard)
    }

    @Test
    fun nobodyOnTheNetworkAnswersForThePagesHost() {
        val policy = NetworkSecurityPolicy.getInstance()
        assertFalse(policy.isCleartextTrafficPermitted("appassets.androidplatform.net"))
        assertTrue(policy.isCleartextTrafficPermitted("provider.example"))
        openCheckPage()
        assertEquals("shown", picture("/check/dot.svg"))
        assertEquals("shown", picture("${network.address}/poster"))
        assertEquals("refused", picture("${network.address}/to-app"))
        assertEquals(listOf("/poster", "/to-app"), network.heard)
    }

    @Test
    fun navigationElsewhereIsRefused() {
        openCheckPage()
        val there = network.address
        for (way in listOf(
            "location.href = '$there/href'",
            "location.replace('$there/replace')",
            "window.open('$there/open')",
            "{ const a = document.createElement('a'); a.href = '$there/link'; document.body.append(a); a.click(); }",
            "{ const a = document.createElement('a'); a.href = '$there/file'; a.download = 'x'; a.click(); }",
            "{ const f = document.createElement('iframe'); f.src = '$there/frame'; document.body.append(f); }",
            "{ const f = document.createElement('form'); f.action = '$there/form'; f.method = 'post'; " +
                "document.body.append(f); f.submit(); }",
            "location.href = 'intent://provider.example/#Intent;scheme=http;end'",
            "location.href = 'file:///data/local/tmp/x'",
        )) {
            js("$way; 0")
            Thread.sleep(300)
        }
        Thread.sleep(1500)
        assertEquals("/check/page.html check", js("location.pathname + ' ' + document.title"))
        // What the lock isn't asked about, a load of the app's own, stops at the second one.
        val web = page().web
        web.post { web.loadUrl("$there/load") }
        Thread.sleep(1500)
        assertEquals(emptyList<String>(), network.heard)
    }

    @Test
    fun aLostRendererBringsTheSameScreenBackAndThreeAskThePerson() {
        repeat(2) {
            standAt42()
            val gone = page()
            crash(gone)
            eventually("another WebView") { look { a -> a.page != null && a.page !== gone } }
            assertEquals("$PAGE_ORIGIN/#/check/42", page().opened)
        }
        standAt42()
        crash(page())
        eventually("the app asks") { look { it.notice != null } }
        assertNull(look { it.page })
        look { it.notice!!.getChildAt(1).performClick() }
        assertNull(look { it.notice })
        assertEquals("$PAGE_ORIGIN/#/check/42", page().opened)
        eventually("the page is back") { js("location.pathname") == "/" }
    }

    private fun standAt42() {
        openCheckPage()
        js("location.hash = '#/check/42'; 0")
        eventually("the app knows the place") { page().place == "#/check/42" }
    }

    private fun crash(page: Page) = page.web.post { page.web.loadUrl("chrome://crash") }

    @Test
    fun nothingOfThePageReachesLogcat() {
        openCheckPage()
        shell("logcat -c")
        val secret = "SALONUSER/SALONPASS"
        val closed = "http://127.0.0.1:1/$secret"
        assertEquals("refused", picture(closed))
        assertEquals("shown", picture("${network.address}/$secret"))
        assertEquals("rejected", jsLater("fetch('$closed')"))
        assertEquals(404, jsLater("fetch('/$secret').then(r => r.status)"))
        assertEquals("refused", worker(closed))
        js("console.error('$secret'); console.log('$secret'); setTimeout(() => { throw new Error('$secret'); }); 0")
        js("Promise.reject(new Error('$secret')); location.href = '$closed'; window.open('$closed'); 0")
        js("{ const v = document.createElement('video'); v.src = '$closed'; v.play().catch(() => 0); } 0")
        Thread.sleep(3000)
        Log.i("SalonTest", "the end of the page's noise")
        var log = ""
        eventually("the log is readable") {
            log = shell("logcat -d -b all")
            log.contains("the end of the page's noise")
        }
        val told = log.lines().filter { it.contains("SALONUSER") || it.contains("SALONPASS") }
        assertEquals(emptyList<String>(), told)
    }

    /** A worker of the app's own files asks for this address, then fails out loud. */
    private fun worker(address: String): Any? = jsLater(
        "new Promise(done => { const w = new Worker('/check/worker.js'); " +
            "w.onmessage = e => done(e.data); w.postMessage('$address'); })",
    )
}
