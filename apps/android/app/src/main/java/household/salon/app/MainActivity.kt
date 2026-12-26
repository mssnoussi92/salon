package household.salon.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/** The app's one window (ADR-0021 §1): Salon's page, or a [Notice] when there can't be one. */
class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    private val files by lazy { PageFiles(assets) }
    private val falls = Falls(SystemClock::elapsedRealtime)
    private var started = false

    /** Where the last page was, for the next one. */
    private var place = ""
    private var covered = Edges()
    private val facts by lazy { Facts.of(this).toString() }
    private val calls = Network({ userAgent }, ::isOnline)

    /** What the page's own requests would say: a provider sees the same device as in a browser. */
    private val userAgent by lazy { WebSettings.getDefaultUserAgent(this) }
    private val bridge = Bridge(
        object : Bridge.Shell {
            override fun facts() = JSONObject(facts)
            override val edges get() = covered
            override val hidden get() = shown.hidden
            override val network get() = calls
            override fun later(action: () -> Unit) = runOnUiThread(action)
            override fun leave() = finish()
        },
    ) { Log.i("Salon", it) }
    private val shown: Shown = Shown(bridge) { pause -> page?.web?.run { if (pause) onPause() else onResume() } }

    internal var page: Page? = null
        private set
    internal var notice: Notice? = null
        private set

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val clear = SystemBarStyle.dark(Color.TRANSPARENT)
        enableEdgeToEdge(clear, clear)
        place = savedInstanceState?.getString(PLACE).orEmpty()
        root = Root()
        root.setBackgroundColor(getColor(R.color.night))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, all -> edges(all) }
        onBackPressedDispatcher.addCallback(this) { if (!bridge.back()) finish() }
    }

    override fun onStart() {
        super.onStart()
        started = true
        shown.show()
        // The first start; back from the store with a new WebView; a page lost while nobody looked.
        if (page == null) open()
    }

    override fun onStop() {
        started = false
        shown.hide()
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(PLACE, page?.place ?: place)
    }

    override fun onDestroy() {
        shown.end()
        bridge.gone()
        page?.close()
        page = null
        super.onDestroy()
    }

    /** For AND-04, while the picture moves (ADR-0021 §6). */
    internal fun keepScreenOn(on: Boolean) =
        if (on) window.addFlags(FLAG_KEEP_SCREEN_ON) else window.clearFlags(FLAG_KEEP_SCREEN_ON)

    /**
     * The page is drawn under the system's bars and told where they are. The keyboard is another
     * matter: the page ends above it.
     */
    private fun edges(all: WindowInsetsCompat): WindowInsetsCompat {
        val bars = all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
        val keyboard = all.getInsets(WindowInsetsCompat.Type.ime()).bottom
        root.setPadding(0, 0, 0, keyboard)
        val now = Edges(bars.top, bars.right, if (keyboard > 0) 0 else bars.bottom, bars.left)
        if (now != covered) {
            covered = now
            bridge.edges(now)
        }
        return WindowInsetsCompat.Builder(all).setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE).build()
    }

    private fun isOnline(): Boolean = getSystemService(ConnectivityManager::class.java).activeNetwork != null

    private fun open() {
        val webView = WebView.getCurrentWebViewPackage()
        if (!isWebViewEnough(webView?.versionName) || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            val sentence = webView?.versionName
                ?.let { getString(R.string.webview_old, LOWEST_WEBVIEW, it) }
                ?: getString(R.string.webview_missing)
            say(Notice(this, sentence, R.string.webview_update) { openStore(it, webView?.packageName ?: WEBVIEW) })
            return
        }
        WebView.setWebContentsDebuggingEnabled(false)
        val next = Page(this, files, place, bridge, calls, ::lost)
        page = next
        show(next.web)
        notice = null
        next.web.requestFocus()
        next.open()
    }

    /** Android has ended the page's process, or it fell. The WebView is of no more use. */
    private fun lost(gone: Page) {
        if (gone !== page) return
        bridge.gone()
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

    /** A key that Chromium keeps for itself goes by the bridge; every other one is the WebView's. */
    private inner class Root : FrameLayout(this@MainActivity) {
        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            val action = Keys.actionOf(event)
            if (action != null && bridge.key(action, Keys.phaseOf(event))) return true
            return super.dispatchKeyEvent(event)
        }
    }

    private companion object {
        const val PLACE = "place"
        const val WEBVIEW = "com.google.android.webview"
    }
}
