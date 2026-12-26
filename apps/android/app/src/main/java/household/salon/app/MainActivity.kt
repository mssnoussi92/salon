package household.salon.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity

/** The app's one window (ADR-0021 §1): Salon's page, or a [Notice] when there can't be one. */
class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    private val files by lazy { PageFiles(assets) }
    private val falls = Falls(SystemClock::elapsedRealtime)
    private var started = false

    /** Where the last page was, for the next one. */
    private var place = ""

    internal var page: Page? = null
        private set
    internal var notice: Notice? = null
        private set

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        place = savedInstanceState?.getString(PLACE).orEmpty()
        root = FrameLayout(this)
        root.setBackgroundColor(getColor(R.color.night))
        setContentView(root)
    }

    override fun onStart() {
        super.onStart()
        started = true
        // The first start; back from the store with a new WebView; a page lost while nobody looked.
        if (page == null) open()
    }

    override fun onStop() {
        started = false
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(PLACE, page?.place ?: place)
    }

    override fun onDestroy() {
        page?.close()
        page = null
        super.onDestroy()
    }

    private fun open() {
        val webView = WebView.getCurrentWebViewPackage()
        if (!isWebViewEnough(webView?.versionName)) {
            val sentence = webView?.versionName
                ?.let { getString(R.string.webview_old, LOWEST_WEBVIEW, it) }
                ?: getString(R.string.webview_missing)
            say(Notice(this, sentence, R.string.webview_update) { openStore(it, webView?.packageName ?: WEBVIEW) })
            return
        }
        WebView.setWebContentsDebuggingEnabled(false)
        val next = Page(this, files, place, ::lost)
        page = next
        show(next.web)
        notice = null
        next.web.requestFocus()
        next.open()
    }

    /** Android has ended the page's process, or it fell. The WebView is of no more use. */
    private fun lost(gone: Page) {
        if (gone !== page) return
        place = gone.place
        page = null
        root.removeView(gone.web)
        gone.close()
        when {
            falls.another() -> say(
                Notice(this, getString(R.string.keeps_stopping), R.string.try_again) {
                    falls.forget()
                    open()
                },
            )
            started -> open()
            // else onStart opens it.
        }
    }

    private fun openStore(from: Notice, packageName: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$packageName")))
        } catch (_: ActivityNotFoundException) {
            from.sayOnly(R.string.no_store)
        }
    }

    private fun say(words: Notice) {
        notice = words
        show(words)
        words.takeFocus()
    }

    private fun show(view: View) {
        root.removeAllViews()
        root.addView(view, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }

    private companion object {
        const val PLACE = "place"
        const val WEBVIEW = "com.google.android.webview"
    }
}
