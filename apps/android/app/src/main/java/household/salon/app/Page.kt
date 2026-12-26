package household.salon.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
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
    private val onLost: (Page) -> Unit,
) {
    val web = WebView(context)

    init {
        web.setBackgroundColor(context.getColor(R.color.night))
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
    }

    /** The address this WebView started on. */
    val opened = "$PAGE_ORIGIN/$place"

    fun open() = web.loadUrl(opened)

    fun close() {
        web.stopLoading()
        web.destroy()
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = when {
            PageFiles.isOurs(request.url) -> files.answer(request.url)
            // The lock below comes first; this one is for what it isn't asked about.
            request.isForMainFrame -> PageFiles.empty(403, "Forbidden")
            else -> null
        }

        /** The page stays where it is. No other address, scheme or app is ever opened from it. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
            !(request.isForMainFrame && isPage(request.url))

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            if (isPage(Uri.parse(url))) place = placeOf(url)
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            onLost(this@Page)
            return true
        }
    }

    private object Chrome : WebChromeClient() {
        /** Swallowed, or it goes to Logcat: Chromium writes whole addresses in its messages. */
        override fun onConsoleMessage(message: ConsoleMessage): Boolean = true

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: Message) = false

        /** Without it, a grey "play" picture shows before a film. */
        override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
    }

    companion object {
        fun isPage(url: Uri): Boolean = "${url.scheme}://${url.encodedAuthority}" == PAGE_ORIGIN

        fun placeOf(url: String): String = url.indexOf('#').let { if (it < 0) "" else url.substring(it) }
    }
}
