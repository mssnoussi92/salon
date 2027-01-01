package household.salon.app

import java.io.IOException
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/** What [Ear] was asked: the first line, the headers by their names in small letters, the body. */
internal class Heard(val method: String, val path: String, val headers: Map<String, String>, val body: String)

/**
 * "The network" of the tests, unit and emulator, on their own loopback: it writes down what it is
 * asked. `/to-app` and `/to?<address>` redirect, `/late` answers after 1 s, `/never` doesn't, `/cut` breaks
 * in the middle, `/status/<n>` has that status; then [json], if it has one; the rest gets a small picture.
 */
internal class Ear(private val json: (String) -> String? = { null }) : AutoCloseable {
    private val door = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val port = door.localPort
    val address = "http://127.0.0.1:$port"
    val asked = CopyOnWriteArrayList<Heard>()
    val heard: List<String> get() = asked.map { it.path }

    init {
        thread(isDaemon = true) {
            while (!door.isClosed) {
                val call = runCatching { door.accept() }.getOrNull() ?: break
                thread(isDaemon = true) {
                    try {
                        call.use(::serve)
                    } catch (_: IOException) {
                        // The caller has gone.
                    }
                }
            }
        }
    }

    private fun serve(call: Socket) {
        val from = call.getInputStream().bufferedReader(Charsets.ISO_8859_1)
        val (method, path) = from.readLine()?.split(' ') ?: return
        val headers = generateSequence { from.readLine()?.ifEmpty { null } }
            .associate { it.substringBefore(':').lowercase() to it.substringAfter(':').trim() }
        val body = CharArray(headers["content-length"]?.toInt() ?: 0)
        var got = 0
        while (got < body.size) got += from.read(body, got, body.size - got).also { if (it < 0) return }
        asked += Heard(method, path, headers, String(body))
        answer(path, call.getOutputStream())
    }

    private fun answer(path: String, to: OutputStream) {
        when {
            path == "/to-app" -> to.say("302 Found", "Location: $PAGE_ORIGIN/check/dot.svg")
            path.startsWith("/to?") -> to.say("302 Found", "Location: ${path.substringAfter('?')}")
            path.startsWith("/keep?") -> to.say("307 Temporary Redirect", "Location: ${path.substringAfter('?')}")
            path.startsWith("/status/") -> to.say(
                "${path.substringAfterLast('/')} Said", "Retry-After: 3", "Content-Type: application/json", body = "{\"said\":true}",
            )
            path == "/cut" -> {
                to.write("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\nthe start".toByteArray())
                to.flush()
            }
            path == "/unsized" -> to.write(("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n" + "x".repeat(50_000)).toByteArray())
            path == "/never" -> Thread.sleep(60_000)
            path == "/never-ends" -> {
                to.write("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\nthe start".toByteArray())
                to.flush()
                Thread.sleep(60_000)
            }
            else -> {
                if (path.startsWith("/late")) Thread.sleep(1000)
                val said = json(path)
                if (said != null) to.say("200 OK", "Content-Type: application/json", body = said)
                else to.say("200 OK", "Content-Type: image/svg+xml", body = PICTURE)
            }
        }
    }

    private fun OutputStream.say(status: String, vararg headers: String, body: String = "") = write(
        (listOf("HTTP/1.1 $status", "Access-Control-Allow-Origin: *", "Connection: close", "Content-Length: ${body.length}") + headers)
            .joinToString("\r\n", postfix = "\r\n\r\n$body").toByteArray(),
    )

    override fun close() = door.close()

    companion object {
        const val PICTURE = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"8\" height=\"8\"/>"
    }
}
