package household.salon.measure

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.net.Uri
import android.os.SystemClock
import android.view.KeyEvent
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

const val PAGE_ORIGIN = "http://appassets.androidplatform.net"

/**
 * Which page: Salon as it was before UI-21, the web build's switch off; the same with everything costly
 * taken off (page/measure-light.css); a page of our own that does as little as it can (page/bare.js);
 * the lists and walls drawn again for the TV (UI-21), the build's switch on; the same without the
 * parts of the look that cost something (page/measure-flat.css); the same whose pictures never come
 * (page/measure.js). All but the first get their pictures
 * at the size they are shown ([Small]).
 */
enum class Look(val address: String, val small: Boolean) {
    PAGE("/?ui=tv&stage=off", false),
    LIGHT("/?ui=tv&stage=off&measure=light", true),
    BARE("/bare.html", true),
    NEXT("/?ui=tv&stage=on", true),
    FLAT("/?ui=tv&stage=on&measure=flat", true),
    NOPICS("/?ui=tv&stage=on&measure=nopics", true),
}

/** The production build of Salon, from the APK, in a see-through WebView (ADR-0021 §1 to §3). */
@SuppressLint("SetJavaScriptEnabled")
class PageStage(
    private val activity: Activity,
    private val report: Report,
    private val overVideo: Boolean,
    private val look: Look = Look.PAGE,
) : Stage {
    override val name = "page"
    private val web = WebView(activity)
    override val view: View get() = web
    override var index = -1
        private set
    override var columns = 1
        private set
    override var onFocus: () -> Unit = {}

    /** The first focus on Home, for the cold start. */
    var onHome: () -> Unit = {}

    private var hello = CompletableDeferred<Unit>()
    private val waiting = HashMap<String, CompletableDeferred<Any?>>()
    private var asked = 0
    private var frames = 0L
    private var reply: androidx.webkit.JavaScriptReplyProxy? = null
    private var list = ""
    private var home = false

    private val loader = WebViewAssetLoader.Builder()
        .setHttpAllowed(true)
        .addPathHandler("/", ::file)
        .build()

    init {
        web.setBackgroundColor(Color.TRANSPARENT)
        web.isFocusableInTouchMode = true
        // Android lays a veil of 30 % white over a focused view after a key: over the whole page, here.
        web.defaultFocusHighlightEnabled = false
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            // Salon's TV layout has 8 px letters on a 960 px page: the default floor would swell them.
            minimumFontSize = 1
            minimumLogicalFontSize = 1
            // The launcher's token: the TV's limits, whatever this WebView calls itself.
            userAgentString = "$userAgentString SalonLauncher/1"
        }
        web.webViewClient = Client()
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean = true
        }
        WebViewCompat.addWebMessageListener(web, "SalonMeasure", setOf(PAGE_ORIGIN)) { _, message, _, _, proxy ->
            reply = proxy
            hear(message)
        }
        load()
    }

    private fun load() {
        web.loadUrl(PAGE_ORIGIN + look.address)
    }

    private fun hear(message: WebMessageCompat) {
        val json = JSONObject(message.data ?: return)
        when (json.getString("what")) {
            "hello" -> {
                report.line(
                    "page",
                    "look" to look.name.lowercase(),
                    "width" to json.get("width"),
                    "ratio" to json.get("ratio"),
                )
                if (overVideo) script("document.documentElement.setAttribute('data-measure','video')")
                hello.complete(Unit)
            }
            "focus" -> {
                val inList = list.isNotEmpty() && json.getString("id").contains(list) &&
                    !json.getString("id").endsWith("-star")
                index = if (inList) json.getInt("index") else -1
                onFocus()
                if (!home && json.getString("at").startsWith("#/home")) {
                    home = true
                    onHome()
                }
            }
            "done" -> waiting.remove(json.getString("id"))?.complete(json.opt("value"))
            "failed" -> waiting.remove(json.getString("id"))
                ?.completeExceptionally(IllegalStateException(json.optString("value")))
            "late" -> report.line(
                "late", "where" to json.get("where"), "ms" to json.get("ms"), "at" to json.get("at"),
            )
            else -> report.line("page-says", "value" to json)
        }
    }

    private fun script(code: String) = web.evaluateJavascript(code, null)

    /** Asks the page's helper (tools/android-measure/page/measure.js) to do something. */
    suspend fun ask(act: String, vararg args: Pair<String, String>): Any? {
        withTimeout(60_000) { hello.await() }
        asked += 1
        val id = "c$asked"
        val answer = CompletableDeferred<Any?>()
        waiting[id] = answer
        val json = JSONObject().put("id", id).put("act", act)
        for ((name, value) in args) json.put(name, value)
        requireNotNull(reply).postMessage(json.toString())
        return withTimeout(90_000) { answer.await() }
    }

    override suspend fun open(screen: String) {
        val large = Catalogue.large(activity, if (screen == "wall") "wall" else "list")
        columns = if (screen == "wall") 6 else 1
        list = ask(
            "open",
            "tab" to if (screen == "wall") "movies" else "live",
            "category" to large.id,
            "name" to large.name,
        ) as String
        web.requestFocus()
        // The header or the rail has the focus: arrows to the list, and back from the star when it
        // went too far. One at a time, each one waited for: a slow TV would add them up.
        var (id, tile) = where()
        var path = id
        repeat(8) {
            if (id.contains(list) && !id.endsWith("-star")) {
                if (screen != "rail" || id.endsWith("/rail")) {
                    index = tile
                    return
                }
                // The 1,800 categories beside the channels: one arrow back from their list.
                list = "/rail"
            }
            val code = when {
                id.endsWith("-star") || list == "/rail" -> KeyEvent.KEYCODE_DPAD_LEFT
                id.isEmpty() || id.startsWith("header/") -> KeyEvent.KEYCODE_DPAD_DOWN
                else -> KeyEvent.KEYCODE_DPAD_RIGHT
            }
            val now = SystemClock.uptimeMillis()
            press(KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, 0))
            press(KeyEvent(now, now, KeyEvent.ACTION_UP, code, 0))
            val before = id
            var tries = 0
            while (id == before && tries < 50) {
                delay(100)
                tries += 1
                where().let { (nowId, nowTile) ->
                    id = nowId
                    tile = nowTile
                }
            }
            path += " $id"
        }
        error("the focus didn't reach the $screen: $path")
    }

    private suspend fun where(): Pair<String, Int> {
        val at = ask("where") as? JSONObject
        return at?.optString("id").orEmpty() to (at?.optInt("index") ?: -1)
    }

    override fun press(event: KeyEvent) {
        web.dispatchKeyEvent(event)
    }

    /** Back is a step of the page's history (the launcher's token asks for it). */
    fun back() {
        if (web.canGoBack()) web.goBack()
    }

    /** The page answers a message after the keys that came before it. */
    override suspend fun caughtUp() {
        ask("where")
    }

    override fun whenShown(done: (ready: Long, at: Long) -> Unit) {
        frames += 1
        web.postVisualStateCallback(frames, object : WebView.VisualStateCallback() {
            override fun onComplete(requestId: Long) {
                val ready = SystemClock.uptimeMillis()
                web.whenDrawn { at -> done(ready, at) }
            }
        })
    }

    override fun close() {
        web.stopLoading()
        web.destroy()
    }

    /** The files of the APK, with the CSP of 03 §7.3 on the page and its workers. */
    private fun file(path: String): WebResourceResponse? {
        // Vite's addresses: /r/<buildId>/assets/…
        val name = path.replace(Regex("^r/[^/]+/"), "").ifEmpty { "index.html" }
        val stream = try {
            activity.assets.open("web/$name")
        } catch (_: IOException) {
            return null
        }
        val type = TYPES[name.substringAfterLast('.')] ?: "application/octet-stream"
        return WebResourceResponse(type, "utf-8", 200, "OK", mapOf("Content-Security-Policy" to CSP), stream)
    }

    /**
     * ADR-0021 §3: the page asks here with the real address in a header; the answer is always 200
     * and the real status travels in a header.
     */
    private fun native(request: WebResourceRequest): WebResourceResponse {
        val address = request.requestHeaders.entries
            .firstOrNull { it.key.equals("X-Salon-Url", ignoreCase = true) }?.value
            ?: return missing()
        val connection = URL(address).openConnection() as HttpURLConnection
        val status = connection.responseCode
        val body = if (status >= 400) connection.errorStream else connection.inputStream
        val headers = mapOf(
            "X-Salon-Status" to status.toString(),
            "X-Salon-Final-Url" to connection.url.toString(),
            "X-Salon-Retry-After" to connection.getHeaderField("Retry-After").orEmpty(),
        )
        return WebResourceResponse(
            "application/octet-stream", null, 200, "OK", headers,
            body ?: ByteArrayInputStream(ByteArray(0)),
        )
    }

    private fun missing() = WebResourceResponse(
        "text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)),
    )

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            if (request.url.host != Uri.parse(PAGE_ORIGIN).host) {
                return if (look.small) Small.answer(request.url) else null
            }
            if (request.url.path?.contains("data-worker") == true) report.line("worker", "asked" to true)
            if (request.url.path == "/native/") return native(request)
            return loader.shouldInterceptRequest(request.url) ?: missing()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            // Row 8 needs the reason: a refusal by our own rule, not a name nobody resolved. The page's
            // own files come from the APK, so only the mock's redirect can fail at the page's host.
            if (request.url.host == Uri.parse(PAGE_ORIGIN).host || request.url.path == "/to-app") {
                report.line("redirect", "path" to request.url.path, "error" to error.description.toString())
            }
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            report.line("renderer-gone", "crashed" to detail.didCrash())
            report.state("failed")
            activity.finish()
            return true
        }
    }

    private companion object {
        val TYPES = mapOf(
            "html" to "text/html",
            "js" to "text/javascript",
            "css" to "text/css",
            "json" to "application/json",
            "svg" to "image/svg+xml",
            "woff2" to "font/woff2",
        )
        const val CSP = "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self'; " +
            "img-src 'self' http: https: data: blob:; media-src 'self' http: https: blob:; " +
            "connect-src 'self' http: https:; font-src 'self'; object-src 'none'; base-uri 'none'; " +
            "form-action 'self'; frame-ancestors 'none'"
    }
}
