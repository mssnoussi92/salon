package household.salon.app

import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/** "The network", on the emulator's own loopback: it writes down what it is asked. */
internal class Ear : AutoCloseable {
    private val door = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val address = "http://127.0.0.1:${door.localPort}"
    val heard = CopyOnWriteArrayList<String>()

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
        val lines = call.getInputStream().bufferedReader()
        val path = lines.readLine()?.split(' ')?.getOrNull(1) ?: return
        do {
            val header = lines.readLine()
        } while (!header.isNullOrEmpty())
        heard += path
        call.getOutputStream().write(answer(path).toByteArray())
    }

    private fun answer(path: String): String {
        if (path.startsWith("/to-app")) {
            return "HTTP/1.1 302 Found\r\nLocation: $PAGE_ORIGIN/check/dot.svg\r\n$END\r\n"
        }
        val svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"8\" height=\"8\"/>"
        return "HTTP/1.1 200 OK\r\nContent-Type: image/svg+xml\r\nContent-Length: ${svg.length}\r\n$END\r\n$svg"
    }

    override fun close() = door.close()

    private companion object {
        const val END = "Access-Control-Allow-Origin: *\r\nConnection: close\r\n"
    }
}
