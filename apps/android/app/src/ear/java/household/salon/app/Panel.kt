package household.salon.app

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/**
 * A provider that stands in for the real ones, on the tests' own loopback: it sends a login's address
 * elsewhere with a token, as they do, and counts who is connected. Under `/<way>/USER/PASS/`:
 * - `movie/<file>`: the file, whole or in parts; `live/<file>`: the file, then silence, never an end;
 * - `hls/<file>`: a playlist and what it names (`hls-2/…`, another one); `plain/<file>`: whole, whatever part is asked for;
 * - `say-<status>/…`, `hang/…` (no answer), `words/…` (a 200 with a page in it);
 * - `keep/<file>`: as `movie`, but the line that sends elsewhere stays until the player leaves it;
 * - `cut/<file>`: breaks in the middle, once; `cuts/<file>`: there, and at once each time after.
 * `/player_api.php?…` gets what [api] says. A `live` playlist is one of `hls`.
 *
 * [callersPorts]: the ports of the lines that the caller's own process has open. On a busy emulator a goodbye
 * was seen missing for 4 to 17 ms after the next caller; a test that runs in that process can look at its
 * end of the line instead. Without it, what is seen from here counts.
 */
internal class Panel(
    private val api: (String) -> String? = { null },
    private val callersPorts: (() -> Set<Int>)? = null,
    private val file: (String) -> ByteArray,
) : AutoCloseable {
    private val door = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val address = "http://127.0.0.1:${door.localPort}"

    /** `<way>/<file>`, with the part asked for; the ways in with a login, not the ones with a token. */
    val asked = CopyOnWriteArrayList<String>()

    /** Every connection, both ways in. A playlist's parts come side by side: [most] isn't for them. */
    private val calls = CopyOnWriteArrayList<Call>()
    private val there: List<Call> get() = calls.filter { !it.isAnswered && !isOver(it.socket) }
    val open: Int get() = there.size

    /** The port of each one who is there. */
    val callers: List<Int> get() = there.map { it.socket.port }

    /** The most there were at one time, looked at as each one comes. */
    @Volatile var most = 0
        private set

    /** Who was still there when another one came, and for how long after: for a test that fails. */
    val overlaps = CopyOnWriteArrayList<String>()

    /** How often one came after another, with a look at the caller's own ports. */
    @Volatile private var looks = 0

    /** The lines that the caller still had open then, each with the one that came: `old > new`. */
    private val held = CopyOnWriteArrayList<String>()

    /** Those of two streams. A playlist's own parts may come side by side: they are one load. */
    val heldByTwo: List<String> get() = held.filterNot { pair ->
        val (old, new) = pair.split(" > ").map { it.substringBefore('/') }
        old == new && old.startsWith("hls")
    }

    /** How many had left when the next one came, and their goodbye hadn't arrived. */
    @Volatile private var lateGoodbyes = 0

    /** Everyone who came so far, by the caller's port. */
    private val earlier = mutableMapOf<Int, Call>()

    /** For the run's log. */
    val story: String get() = "$looks times one line after another: an older one still held ${held.size} times $held, its goodbye late $lateGoodbyes times"
    private val cutOnce = CopyOnWriteArrayList<String>()

    private class Call(val socket: Socket) {
        @Volatile var asks = "nothing yet"

        /** `<way>/<file>`, by either way in. */
        val name: String get() = asks.substringBefore('?').replace(Regex("^/(t/)?([^/]+)(/SALONUSER/SALONPASS)?/"), "$2/")

        /** All is said, and we are closing it ourselves: nobody watches anything on it. */
        @Volatile var isAnswered = false
    }

    init {
        thread(isDaemon = true) {
            while (!door.isClosed) {
                val call = Call(runCatching { door.accept() }.getOrNull() ?: break)
                val came = System.nanoTime()
                // The one before has said goodbye before this one came, or it hasn't.
                val seen = there
                val ports = callersPorts?.invoke()
                val before = seen.filter { ports == null || it.socket.port in ports }
                lateGoodbyes += seen.size - before.size
                // Not the last one alone: a playlist may have two lines open when the next stream comes.
                if (ports != null && earlier.isNotEmpty()) looks += 1
                earlier -= call.socket.port
                val stillOpen = if (ports == null) emptyList() else earlier.filterKeys { it in ports }.values.toList()
                earlier[call.socket.port] = call
                most = maxOf(most, before.size + 1)
                // Read before anyone looks at it: [isOver] is for what comes after a request.
                val lines = try {
                    call.socket.soTimeout = 5000
                    request(call.socket.getInputStream())
                } catch (_: IOException) {
                    // The player has gone.
                    call.socket.close()
                    continue
                }
                calls += call
                call.asks = lines.first().substringAfter(' ').substringBefore(" HTTP")
                held += stillOpen.map { "${it.name} > ${call.name}" }
                if (before.isNotEmpty()) explain(call, before, came)
                thread(isDaemon = true) {
                    try {
                        call.socket.use { serve(call, lines) }
                    } catch (_: IOException) {
                        // The player has gone.
                    }
                    calls -= call
                }
            }
        }
    }

    private fun explain(call: Call, before: List<Call>, came: Long) = before.forEach { old ->
        thread(isDaemon = true) {
            while (!isOver(old.socket) && System.nanoTime() - came < 2_000_000_000) Thread.sleep(1)
            overlaps += "${call.asks} came, ${old.asks} was there ${(System.nanoTime() - came) / 1_000_000} ms more"
        }
    }

    /** After its request a player says nothing more: what can be read is its leaving. */
    private fun isOver(call: Socket): Boolean = synchronized(call) {
        if (call.isClosed) return true
        try {
            call.soTimeout = 1
            call.getInputStream().read() < 0
        } catch (_: SocketTimeoutException) {
            false
        } catch (_: IOException) {
            true
        }
    }

    private fun request(from: InputStream): List<String> {
        val head = ByteArrayOutputStream()
        while (!head.toString("ISO-8859-1").endsWith("\r\n\r\n")) {
            val next = from.read()
            if (next < 0) throw IOException()
            head.write(next)
        }
        return head.toString("ISO-8859-1").trim().lines()
    }

    private fun serve(from: Call, lines: List<String>) {
        val call = from.socket
        val path = lines.first().split(' ')[1]
        val range = lines.firstOrNull { it.startsWith("Range:", ignoreCase = true) }?.substringAfter("bytes=")
        if (path.startsWith("/t/")) return send(call, path.removePrefix("/t/").substringBefore('?'), range)
        if (path.startsWith("/player_api.php?")) {
            from.isAnswered = true
            val said = api(path) ?: return call.say("404 Not Found")
            return call.say("200 OK", "Content-Type: application/json", "Connection: close", body = said.toByteArray())
        }
        val (way, _, _, name) = path.removePrefix("/").split('/', limit = 4)
        asked += listOfNotNull("$way/$name", range).joinToString(" ")
        from.isAnswered = way != "hang" && way != "keep"
        when {
            way.startsWith("say-") -> call.say("${way.removePrefix("say-")} Said", body = "no".toByteArray())
            way == "hang" -> wait(call)
            way == "words" -> call.say("200 OK", "Content-Type: text/html", body = "<p>Too many screens</p>".toByteArray())
            else -> {
                val next = if (way == "live" && name.endsWith(".m3u8")) "hls" else way
                call.say("302 Found", "Location: $address/t/$next/$name?token=SALONTOKEN")
                if (way == "keep") wait(call)
            }
        }
    }

    private fun send(call: Socket, path: String, range: String?) {
        val way = path.substringBefore('/')
        val name = path.substringAfter('/')
        val all = file(name)
        if (way == "live") {
            call.getOutputStream().apply {
                write("HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\n\r\n".toByteArray())
                write(all)
                flush()
            }
            return wait(call)
        }
        val from = if (way == "plain") 0 else range?.substringBefore('-')?.toInt() ?: 0
        if (from >= all.size) return call.say("416 Range", "Content-Range: bytes */${all.size}")
        val to = if (way == "plain") all.size else range?.substringAfter('-')?.toIntOrNull()?.plus(1) ?: all.size
        val part = all.copyOfRange(from, minOf(to, all.size))
        val isCut = way == "cuts" || way == "cut" && cutOnce.addIfAbsent(name)
        val most = if (!isCut) part.size else if (from > 0) 0 else part.size / 2
        if (range == null || way == "plain") {
            call.say("200 OK", body = part, most = most)
        } else {
            call.say("206 Part", "Content-Range: bytes $from-${from + part.size - 1}/${all.size}", body = part, most = most)
        }
        // Not a goodbye, a line that breaks.
        if (isCut) call.setSoLinger(true, 0)
    }

    private fun wait(call: Socket) {
        while (!isOver(call)) Thread.sleep(20)
    }

    private fun Socket.say(status: String, vararg headers: String, body: ByteArray = ByteArray(0), most: Int = body.size) =
        getOutputStream().run {
            write(
                (listOf("HTTP/1.1 $status", "Content-Length: ${body.size}") + headers)
                    .joinToString("\r\n", postfix = "\r\n\r\n").toByteArray(),
            )
            write(body, 0, most)
            flush()
        }

    override fun close() {
        door.close()
        calls.forEach { runCatching { it.socket.close() } }
    }
}
