package household.salon.measure

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.roundToInt

/**
 * The provider's picture at the size it is shown, made on the device: the light pages ask for the
 * same address, and the app answers with a smaller file. A 500 × 500 logo shown 45 pixels high costs a
 * page a megabyte and its decoding; Compose's loader does the same for its own screens.
 */
object Small {
    /** The largest use of each on the two screens, in pixels of 1920 × 1080: a poster, the large logo. */
    private const val POSTER_WIDTH = 206
    private const val POSTER_HEIGHT = 309
    private const val LOGO = 180

    /** Null: not a picture, the WebView fetches it itself. */
    fun answer(address: Uri, share: Float): WebResourceResponse? {
        val path = address.path.orEmpty()
        val poster = path.startsWith("/img/poster/")
        if (!poster && !path.startsWith("/img/logo/")) return null
        val width = ((if (poster) POSTER_WIDTH else LOGO) * share).roundToInt()
        val height = ((if (poster) POSTER_HEIGHT else LOGO) * share).roundToInt()
        val type = if (poster) "image/jpeg" else "image/png"
        return WebResourceResponse(type, null, Later { make(address.toString(), width, height, poster) })
    }

    private fun make(address: String, width: Int, height: Int, poster: Boolean): ByteArray {
        val connection = URL(address).openConnection() as HttpURLConnection
        val bytes = connection.inputStream.use { it.readBytes() }
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        var sample = 1
        while (options.outWidth / (sample * 2) >= width && options.outHeight / (sample * 2) >= height) sample *= 2
        options.inJustDecodeBounds = false
        options.inSampleSize = sample
        val whole = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return bytes
        val shown = Bitmap.createScaledBitmap(whole, width, height, true)
        val file = ByteArrayOutputStream()
        shown.compress(if (poster) Bitmap.CompressFormat.JPEG else Bitmap.CompressFormat.PNG, 85, file)
        if (shown !== whole) whole.recycle()
        shown.recycle()
        return file.toByteArray()
    }

    /** The work is done when the WebView reads, on one of its reading threads: it asks one by one. */
    private class Later(make: () -> ByteArray) : InputStream() {
        private val made by lazy { ByteArrayInputStream(make()) }

        override fun read(): Int = made.read()

        override fun read(into: ByteArray, offset: Int, length: Int): Int = made.read(into, offset, length)

        override fun available(): Int = made.available()
    }
}
