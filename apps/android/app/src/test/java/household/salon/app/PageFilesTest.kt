package household.salon.app

import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class PageFilesTest {
    private val files = PageFiles(RuntimeEnvironment.getApplication().assets)
    private fun answer(path: String) = files.answer(Uri.parse("$PAGE_ORIGIN$path"))

    @Test
    fun `the start is the web build's page, with the policy`() {
        val page = answer("/")
        assertEquals(200, page.statusCode)
        assertEquals("text/html", page.mimeType)
        assertEquals(PAGE_CSP, page.responseHeaders["Content-Security-Policy"])
        assertEquals("no-cache", page.responseHeaders["Cache-Control"])
        assertTrue(page.data.reader().readText().contains("id=\"app\""))
    }

    @Test
    fun `every file the page names is there, under its build's address`() {
        val page = answer("/").data.reader().readText()
        val named = Regex("(?:src|href)=\"(/[^\"]+)\"").findAll(page).map { it.groupValues[1] }.toList()
        assertTrue(named.any { it.endsWith(".js") })
        for (path in named) {
            assertEquals(path, 200, answer(path).statusCode)
            assertEquals(PAGE_CSP, answer(path).responseHeaders["Content-Security-Policy"])
        }
    }

    @Test
    fun `the policy lets the page call the app only`() {
        assertTrue(PAGE_CSP.contains("connect-src 'self';"))
        assertFalse(PAGE_CSP.contains("unsafe"))
    }

    @Test
    fun `what isn't there is a 404 of ours, never a question to the network`() {
        for (path in listOf("/nothing.js", "/api/v1/version", "/.vite/manifest.json", "/../AndroidManifest.xml", "/%2e%2e/x.js")) {
            assertEquals(path, 404, answer(path).statusCode)
        }
        assertEquals(404, files.answer(Uri.parse("https://appassets.androidplatform.net/")).statusCode)
        assertEquals(404, files.answer(Uri.parse("$PAGE_ORIGIN:8080/")).statusCode)
    }

    @Test
    fun `our host, and only it, is ours`() {
        assertTrue(PageFiles.isOurs(Uri.parse("https://APPASSETS.androidplatform.net/x")))
        assertFalse(PageFiles.isOurs(Uri.parse("http://provider.example:8080/")))
        assertFalse(PageFiles.isOurs(Uri.parse("http://appassets.androidplatform.net.provider.example/")))
        assertTrue(Page.isPage(Uri.parse("$PAGE_ORIGIN/#/home")))
        assertFalse(Page.isPage(Uri.parse(PAGE_ORIGIN.replace("//", "//USER@"))))
        assertFalse(Page.isPage(Uri.parse("$PAGE_ORIGIN:8080/")))
        assertFalse(Page.isPage(Uri.parse("https://appassets.androidplatform.net/")))
    }
}
