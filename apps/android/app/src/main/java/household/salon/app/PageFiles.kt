package household.salon.app

import android.content.res.AssetManager
import android.net.Uri
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.IOException

/**
 * The page's address in the app (ADR-0021 §2; NATIVE_PAGE_ORIGIN in core/ports/native.ts). **It never
 * changes:** the library belongs to it.
 */
internal const val PAGE_ORIGIN = "http://appassets.androidplatform.net"

/**
 * 03 §7.3's policy with `connect-src 'self'`: the page and its worker reach the provider through the
 * app only (ADR-0021 §3). Pictures still load directly.
 */
internal const val PAGE_CSP =
    "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self'; " +
        "img-src 'self' http: https: data: blob:; media-src 'self' http: https: blob:; " +
        "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; " +
        "form-action 'self'; frame-ancestors 'none'"

/** The web build, from the APK. Asked on Chromium's own threads: it keeps nothing. */
internal class PageFiles(private val assets: AssetManager) {
    private val loader = WebViewAssetLoader.Builder()
        .setHttpAllowed(true)
        .addPathHandler("/", ::file)
        .build()

    /** Always an answer for our own host: null would let the network give one. */
    fun answer(url: Uri): WebResourceResponse =
        (if (url.scheme == "http") loader.shouldInterceptRequest(url) else null) ?: empty(404, "Not Found")

    private fun file(path: String): WebResourceResponse? {
        // Vite's addresses are /r/<buildId>/assets/…; there is one build in the APK.
        val name = path.replace(BUILD, "").ifEmpty { "index.html" }
        if (name.split('/').any { it.startsWith(".") }) return null
        val type = TYPES[name.substringAfterLast('.', "")] ?: return null
        val body = try {
            assets.open("web/$name")
        } catch (_: IOException) {
            return null
        }
        val headers = HEADERS + ("Cache-Control" to if (name.startsWith("assets/")) FOR_EVER else "no-cache")
        return WebResourceResponse(type, if (type.startsWith("image/")) null else "utf-8", 200, "OK", headers, body)
    }

    companion object {
        private val HOST = Uri.parse(PAGE_ORIGIN).host

        fun isOurs(url: Uri): Boolean = url.host.equals(HOST, ignoreCase = true)

        fun empty(status: Int, reason: String) = WebResourceResponse(
            "text/plain", "utf-8", status, reason, HEADERS, ByteArrayInputStream(ByteArray(0)),
        )

        private val BUILD = Regex("^r/[^/]+/")
        private const val FOR_EVER = "public, max-age=31536000, immutable"
        private val HEADERS = mapOf(
            "Content-Security-Policy" to PAGE_CSP,
            "Referrer-Policy" to "no-referrer",
            "X-Content-Type-Options" to "nosniff",
        )

        /** What a web build holds. Anything else isn't ours to give. */
        private val TYPES = mapOf(
            "html" to "text/html",
            "js" to "text/javascript",
            "css" to "text/css",
            "json" to "application/json",
            "svg" to "image/svg+xml",
            "png" to "image/png",
            "webp" to "image/webp",
            "ico" to "image/x-icon",
            "woff2" to "font/woff2",
            "txt" to "text/plain",
        )
    }
}
