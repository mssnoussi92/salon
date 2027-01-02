package household.salon.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Message
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import java.io.InputStream

/**
 * Salon's page in a WebView that shows nothing else (ADR-0021 §2, §10, §11). One [Page] is one
 * WebView: after its renderer's loss it is thrown away, and another takes its [place].
 */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
internal class Page(
    context: Context,
    private val files: PageFiles,
    /** The part after `#`, with it: the screen to open on. Empty for the start. */
    var place: String,
    private val bridge: Bridge,
    private val network: Network,
    private val onPlace: (String) -> Unit,
    private val onLost: (Page) -> Unit,
) {
    val web = WebView(context)

    init {
        // The film is under it. Where the page is clear and nothing plays, the window's own night shows.
        web.setBackgroundColor(Color.TRANSPARENT)
        web.isFocusableInTouchMode = true
        // Android lays a veil over a focused view after a key: over the whole page, here (AND-00).
        web.defaultFocusHighlightEnabled = false
        web.overScrollMode = View.OVER_SCROLL_NEVER
        web.isVerticalScrollBarEnabled = false
        web.isHorizontalScrollBarEnabled = false
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            mediaPlaybackRequiresUserGesture = false
            // With onCreateWindow's "no" below, every window.open is refused.
            setSupportMultipleWindows(true)
            // The TV's layout has 8 px letters on a 960 px page: the default floor would swell them.
            minimumFontSize = 1
            minimumLogicalFontSize = 1
            textZoom = 100
        }
        web.webViewClient = Client()
        web.webChromeClient = Chrome
        // §2's origin only, and the main frame only: Android checks the first, we check both.
        WebViewCompat.addWebMessageListener(web, "SalonNative", setOf(PAGE_ORIGIN)) { _, message, from, mainFrame, reply ->
            if (mainFrame && from.toString() == PAGE_ORIGIN && message.type == WebMessageCompat.TYPE_STRING) {
                message.data?.let { text -> bridge.hear(text) { reply.postMessage(it) } }
            }
        }
    }

    /** The address this WebView started on. */
    val opened = "$PAGE_ORIGIN/$place"

    fun open() = web.loadUrl(opened)

    fun close() {
        web.stopLoading()
        web.destroy()
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            if (request.isForMainFrame) bridge.asked()
            return answerTo(request)
        }

        private fun answerTo(request: WebResourceRequest): WebResourceResponse? = when {
            isPage(request.url) && request.url.path == "/native/" -> native(request)
            PageFiles.isOurs(request.url) -> files.answer(request.url)
            // The lock below comes first; this one is for what it isn't asked about.
            request.isForMainFrame -> PageFiles.empty(403, "Forbidden")
            else -> null
        }

        /** The page stays where it is. No other address, scheme or app is ever opened from it. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
            !(request.isForMainFrame && isPage(request.url))

        /** Another document: nothing the page before it said counts any more. */
        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) = bridge.started()

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            if (!isPage(Uri.parse(url))) return
            place = placeOf(url)
            onPlace(place)
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            onLost(this@Page)
            return true
        }
    }

    /**
     * A `GET` of the page or of its worker (NATIVE_GET, core/ports/native.ts): the real address is in a
     * header, so that Chromium has none to log, and only our own page can send one. On a thread of
     * Chromium's, held until the headers are there; the body follows as it comes.
     */
    private fun native(request: WebResourceRequest): WebResourceResponse {
        fun header(name: String) = request.requestHeaders.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value
        val url = header("X-Salon-Url")
        if (url == null || request.method != "GET") return PageFiles.empty(403, "Forbidden")
        if (!isAddress(url)) return answer(mapOf("X-Salon-Failure" to "refused"))
        val ask = Ask(
            name = header("X-Salon-Request"),
            method = "GET",
            url = url,
            headers = REQUEST_HEADERS.mapNotNull { name -> header(name)?.let { name to it } }.toMap(),
            body = null,
            timeoutMs = header("X-Salon-Timeout")?.toLongOrNull()?.coerceIn(1, LONGEST_MS) ?: LONGEST_MS,
            maxBytes = header("X-Salon-Max-Bytes")?.toLongOrNull() ?: Long.MAX_VALUE,
        )
        val head: Head = network.start(ask).get()
        return when (head) {
            is Head.Failed -> answer(
                mapOf("X-Salon-Failure" to head.failure, "X-Salon-Approx-Bytes" to head.approxBytes?.toString()),
            )
            is Head.Answered -> answer(
                mapOf(
                    "X-Salon-Status" to head.status.toString(),
                    "X-Salon-Final-Url" to head.finalUrl,
                    "X-Salon-Retry-After" to head.retryAfter,
                ),
                head.contentType,
                head.body,
            )
        }
    }

    /** Always a 200: a WebResourceResponse can't carry every status. */
    private fun answer(more: Map<String, String?>, contentType: String? = null, body: InputStream? = null) =
        PageFiles.empty(200, "OK").apply {
            val type = contentType?.split(';')?.map { it.trim() }.orEmpty()
            mimeType = type.firstOrNull()?.ifEmpty { null } ?: "application/octet-stream"
            encoding = type.firstOrNull { it.startsWith("charset=", ignoreCase = true) }?.substring("charset=".length)
            responseHeaders = responseHeaders + ("Cache-Control" to "no-store") +
                more.mapNotNull { (name, value) -> value?.let { name to it } }
            if (body != null) data = body
        }

    private object Chrome : WebChromeClient() {
        /** Swallowed, or it goes to Logcat: Chromium writes whole addresses in its messages. */
        override fun onConsoleMessage(message: ConsoleMessage): Boolean = true

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: Message) = false

        /** Without it, a grey "play" picture shows before a film. */
        override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
    }

    companion object {
        /** NATIVE_REQUEST_HEADERS: the only ones that go on. */
        private val REQUEST_HEADERS = listOf("Accept", "Content-Type", "X-Poll-Token")
        private const val LONGEST_MS = 600_000L

        fun isPage(url: Uri): Boolean = "${url.scheme}://${url.encodedAuthority}" == PAGE_ORIGIN

        fun placeOf(url: String): String = url.indexOf('#').let { if (it < 0) "" else url.substring(it) }
    }
}
