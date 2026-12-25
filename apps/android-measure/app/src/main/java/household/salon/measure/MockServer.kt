package household.salon.measure

import android.app.Service
import android.content.Intent
import android.content.res.AssetManager
import android.os.Binder
import android.os.IBinder
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import kotlin.concurrent.thread

/**
 * The provider, inside the APK: the TV needs neither the laptop nor the Internet. It answers on
 * the loopback address only, in a process of its own, from assets/ (written by
 * tools/android-measure/prepare.ts and media.sh).
 */
class MockServer : Service() {
    private var server: ServerSocket? = null

    override fun onBind(intent: Intent?): IBinder = Binder()

    override fun onCreate() {
        super.onCreate()
        val socket = ServerSocket(PORT, 32, InetAddress.getByName(HOST))
        server = socket
        thread(name = "mock", isDaemon = true) {
            while (!socket.isClosed) {
                val client = try {
                    socket.accept()
                } catch (_: IOException) {
                    break
                }
                thread(name = "mock-client", isDaemon = true) { serve(client) }
            }
        }
    }

    override fun onDestroy() {
        server?.close()
        super.onDestroy()
    }

    /** One connection, kept open between requests as a real panel does. */
    private fun serve(client: Socket) {
        try {
            client.use {
                it.tcpNoDelay = true
                val input = BufferedInputStream(it.getInputStream())
                val output = BufferedOutputStream(it.getOutputStream(), 64 * 1024)
                while (true) {
                    val request = readLine(input) ?: return
                    val headers = HashMap<String, String>()
                    while (true) {
                        val line = readLine(input) ?: return
                        if (line.isEmpty()) break
                        headers[line.substringBefore(':').trim().lowercase()] =
                            line.substringAfter(':').trim()
                    }
                    val parts = request.split(' ')
                    if (parts.size < 2) return
                    answer(parts[0], parts[1], headers, output)
                    output.flush()
                }
            }
        } catch (_: IOException) {
            // The other side went away: a cancelled picture, a zap.
        }
    }

    private fun answer(
        method: String,
        target: String,
        headers: Map<String, String>,
        out: OutputStream,
    ) {
        if (method == "OPTIONS") {
            head(out, "204 No Content", null, 0, "Access-Control-Allow-Headers: *")
            return
        }
        val path = target.substringBefore('?')
        when {
            path == "/player_api.php" -> api(query(target), out)
            path.startsWith("/img/") -> picture(path, out)
            path == "/film.mp4" -> file("media/film.mp4", "video/mp4", headers["range"], out)
            path == "/a.ts" -> file("media/a.ts", "video/mp2t", headers["range"], out)
            path == "/b.ts" -> file("media/b.ts", "video/mp2t", headers["range"], out)
            path == "/big" -> big(out)
            // Row 8: someone on the network sends the page to its own address.
            path == "/to-app" -> head(out, "302 Found", null, 0, "Location: $PAGE_ORIGIN/measure.css")
            else -> head(out, "404 Not Found", null, 0, "Retry-After: 7")
        }
    }

    private fun query(target: String): Map<String, String> =
        target.substringAfter('?', "").split('&').filter { it.contains('=') }.associate {
            it.substringBefore('=') to URLDecoder.decode(it.substringAfter('='), "UTF-8")
        }

    private fun api(query: Map<String, String>, out: OutputStream) {
        val action = query["action"]
        val category = query["category_id"]
        val name = when {
            action == null -> "account.json"
            category == null -> "$action.json"
            else -> "$action.$category.json"
        }
        // The made-up categories have the same few channels, all of them (prepare.ts).
        val bytes = stored(name) ?: stored("$action.small.json") ?: "[]".toByteArray()
        head(out, "200 OK", "application/json", bytes.size.toLong())
        out.write(bytes)
    }

    private fun stored(name: String): ByteArray? = try {
        if (name.contains('/')) null else assets.open("mock/$name").use { it.readBytes() }
    } catch (_: IOException) {
        null
    }

    /**
     * /img/logo/10039.png: each item has its own address, so no cache helps by luck; the bytes are
     * one of the drawn pictures.
     */
    private fun picture(path: String, out: OutputStream) {
        val poster = path.startsWith("/img/poster/")
        val number = path.substringAfterLast('/').substringBefore('.').toIntOrNull() ?: 0
        val folder = if (poster) "poster" else "logo"
        val names = pictures.getOrPut(folder) { assets.list("media/$folder")?.sorted().orEmpty() }
        if (names.isEmpty()) {
            head(out, "404 Not Found", null, 0)
            return
        }
        val name = "media/$folder/${names[number % names.size]}"
        file(name, if (poster) "image/jpeg" else "image/png", null, out)
    }

    private val pictures = java.util.concurrent.ConcurrentHashMap<String, List<String>>()

    private fun file(name: String, type: String, range: String?, out: OutputStream) {
        assets.openFd(name).use { descriptor ->
            val size = descriptor.length
            val from = range?.substringAfter("bytes=", "")?.substringBefore('-')?.toLongOrNull() ?: 0L
            val to = range?.substringAfter('-', "")?.toLongOrNull() ?: (size - 1)
            val input = assets.open(name, AssetManager.ACCESS_RANDOM)
            input.use {
                skip(it, from)
                val length = to - from + 1
                if (range == null) {
                    head(out, "200 OK", type, length, "Accept-Ranges: bytes")
                } else {
                    head(out, "206 Partial Content", type, length, "Content-Range: bytes $from-$to/$size")
                }
                copy(it, out, length)
            }
        }
    }

    private fun skip(input: InputStream, bytes: Long) {
        var left = bytes
        while (left > 0) {
            val done = input.skip(left)
            if (done <= 0) return
            left -= done
        }
    }

    private fun copy(input: InputStream, out: OutputStream, length: Long) {
        val buffer = ByteArray(64 * 1024)
        var left = length
        while (left > 0) {
            val read = input.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
            if (read < 0) return
            out.write(buffer, 0, read)
            left -= read
        }
    }

    private fun big(out: OutputStream) {
        head(out, "200 OK", "application/json", BIG_BYTES.toLong())
        val chunk = ByteArray(60_000) { ' '.code.toByte() }
        repeat(BIG_BYTES / chunk.size) { out.write(chunk) }
    }

    private fun head(out: OutputStream, status: String, type: String?, length: Long, vararg more: String) {
        val lines = buildList {
            add("HTTP/1.1 $status")
            add("Access-Control-Allow-Origin: *")
            if (type != null) add("Content-Type: $type")
            add("Content-Length: $length")
            addAll(more)
        }
        out.write((lines.joinToString("\r\n") + "\r\n\r\n").toByteArray())
    }

    private fun readLine(input: InputStream): String? {
        val line = StringBuilder()
        while (true) {
            val byte = input.read()
            if (byte < 0) return null
            if (byte == '\n'.code) return line.toString().trimEnd('\r')
            line.append(byte.toChar())
        }
    }

    companion object {
        const val HOST = "127.0.0.1"
        const val PORT = 8899
        const val ORIGIN = "http://$HOST:$PORT"
        const val BIG_BYTES = 12_000_000
    }
}
