package household.salon.app

import android.net.Uri
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.Inet6Address
import java.net.InetAddress
import java.net.MalformedURLException
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** One request of the page. It prints nothing of itself: its address may hold a login. */
internal class Ask(
    /** The page's name for it, never used twice: `http.abort` takes it. */
    val name: String?,
    val method: String,
    val url: String,
    val headers: Map<String, String>,
    val body: ByteArray?,
    val timeoutMs: Long,
    val maxBytes: Long,
)

/** How a request goes, once its headers are there or can't be. [failure] is a NativeHttpFailure. */
internal sealed interface Head {
    class Failed(val failure: String, val approxBytes: Long? = null) : Head
    class Answered(
        val status: Int,
        val finalUrl: String,
        val contentType: String?,
        val retryAfter: String?,
        /** Ends with an IOException, without a word, when it is cut, late, aborted or too long. */
        val body: InputStream,
    ) : Head
}

/** What became of an `http.send`. */
internal sealed interface Sent {
    class Failed(val failure: String, val approxBytes: Long?) : Sent
    class Answered(val head: Head.Answered, val text: String) : Sent
}

/**
 * Every call of the page to the provider and to the home server (ADR-0021 §3), through Android's own
 * HTTP. Not the pictures, not the player. It follows redirects itself, `http(s)` only and never from a
 * public address to a home one, and holds each call to its timeout and its size, body included.
 * Nothing here logs, and no exception of the network leaves it: their texts have addresses in them.
 */
internal class Network(
    private val userAgent: () -> String,
    private val isOnline: () -> Boolean,
    private val resolve: (String) -> List<InetAddress> = { InetAddress.getAllByName(it).toList() },
) {
    private val threads = Executors.newCachedThreadPool { Thread(it, "salon-net").apply { isDaemon = true } }
    private val clock = ScheduledThreadPoolExecutor(1) { Thread(it, "salon-net-clock").apply { isDaemon = true } }
        .apply { removeOnCancelPolicy = true }
    private val calls = ConcurrentHashMap.newKeySet<Call>()

    /** Aborts that came before their request: page and worker have two ways in. */
    private val early = ConcurrentHashMap.newKeySet<String>()

    /** Its head comes within the timeout, whatever the network does. */
    fun start(ask: Ask): CompletableFuture<Head> = begin(Call(ask))

    private fun begin(call: Call): CompletableFuture<Head> {
        val ask = call.ask
        calls += call
        call.watch()
        if (ask.name != null && early.remove(ask.name)) call.end("aborted") else threads.execute(call::run)
        return call.head
    }

    /** The same, read to its end as a browser does: UTF-8, without a BOM. For `http.answer`. */
    fun send(ask: Ask): CompletableFuture<Sent> {
        val sent = CompletableFuture<Sent>()
        val call = Call(ask)
        // Said at once, not when a blocked read gives up.
        call.broken.thenAccept { sent.complete(Sent.Failed(it.failure, it.approxBytes)) }
        begin(call).thenAcceptAsync(
            { head: Head ->
                if (head is Head.Answered) {
                    try {
                        val text = head.body.use { String(it.readBytes(), Charsets.UTF_8).removePrefix("\uFEFF") }
                        sent.complete(Sent.Answered(head, text))
                    } catch (_: IOException) {
                        // The call has said why.
                    }
                }
            },
            threads,
        )
        return sent
    }

    /** By the page's name for it, either way in. */
    fun abort(name: String) {
        // Over, unknown, or still on its way: a name is never used twice, so it is kept a moment. Kept
        // first, looked for next: a request that starts meanwhile sees one or the other.
        early += name
        clock.schedule({ early -= name }, EARLY_MS, TimeUnit.MILLISECONDS)
        calls.filter { it.ask.name == name }.forEach { it.end("aborted") }
    }

    /** The page is gone, and nobody reads the answers. */
    fun abortAll() = calls.forEach { it.end("aborted") }

    private inner class Call(val ask: Ask) {
        val head = CompletableFuture<Head>()
        private val deadline = System.nanoTime() + ask.timeoutMs * 1_000_000

        /** Why it ended before its body did. The first reason counts: the others come from our closing. */
        val broken = CompletableFuture<Head.Failed>()

        @Volatile private var connection: HttpURLConnection? = null
        private var alarm: ScheduledFuture<*>? = null

        fun watch() {
            alarm = clock.schedule({ end("timeout") }, ask.timeoutMs, TimeUnit.MILLISECONDS)
        }

        /** Before the head: [failure] is the answer. After it: the body breaks. */
        fun end(failure: String, approxBytes: Long? = null) {
            val why = Head.Failed(failure, approxBytes)
            if (!broken.complete(why)) return
            alarm?.cancel(false)
            calls -= this
            head.complete(why)
            // Never on the caller's thread: closing a socket may be the main thread's crash.
            connection?.let { threads.execute(it::disconnect) }
        }

        fun run() {
            try {
                follow()
            } catch (_: MalformedURLException) {
                // A redirect to `intent:` and the like.
                end("refused")
            } catch (_: SocketTimeoutException) {
                // The socket's limit is the call's own: it may come just before the alarm.
                end("timeout")
            } catch (_: IOException) {
                end(if (isOnline()) "unreachable" else "offline")
            } catch (_: RuntimeException) {
                // Android's HTTP throws a few for addresses and headers it can't read.
                end("unreachable")
            }
        }

        private fun follow() {
            var url = URL(ask.url)
            var method = ask.method
            var body = ask.body
            var headers = ask.headers
            var fromPublic = false
            repeat(MAX_HOPS) {
                if (!isAllowed(url)) return end("refused")
                val home = resolve(url.host.trim('[', ']')).any(::isHome)
                if (fromPublic && home) return end("refused")
                fromPublic = fromPublic || !home

                val call = open(url, method, headers, body) ?: return
                val status = call.responseCode
                val next = if (status in REDIRECTS) call.getHeaderField("Location") else null
                if (next == null) return answer(call, status)
                call.disconnect()
                val target = URL(url, next)
                if (method != "GET" && status !in KEEPS_METHOD) {
                    method = "GET"
                    body = null
                    headers = headers - "Content-Type"
                }
                // A token is for the server it was given for.
                if (target.authority != url.authority || target.protocol != url.protocol) headers = headers - "X-Poll-Token"
                url = target
            }
            end("unreachable")
        }

        /** Null: it was ended meanwhile. */
        private fun open(url: URL, method: String, headers: Map<String, String>, body: ByteArray?): HttpURLConnection? {
            val left = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()).coerceIn(1, Int.MAX_VALUE.toLong()).toInt()
            val call = url.openConnection() as HttpURLConnection
            connection = call
            if (broken.isDone) return null
            call.instanceFollowRedirects = false
            call.useCaches = false
            call.connectTimeout = left
            call.readTimeout = left
            call.requestMethod = method
            call.setRequestProperty("User-Agent", userAgent())
            headers.forEach(call::setRequestProperty)
            if (body != null) {
                call.doOutput = true
                call.outputStream.use { it.write(body) }
            }
            return call
        }

        private fun answer(call: HttpURLConnection, status: Int) {
            if (status !in 100..599) return end("unreachable")
            val size = call.contentLengthLong
            if (size > ask.maxBytes) return end("too-large", size)
            val body = (if (status >= 400) call.errorStream else call.inputStream) ?: ByteArray(0).inputStream()
            val answered = Head.Answered(
                status,
                printable(call.url.toString()).replace(" ", "%20"),
                call.contentType?.let(::printable)?.take(200),
                call.getHeaderField("Retry-After")?.let(::printable)?.take(100),
                Body(body, size),
            )
            if (!head.complete(answered)) call.disconnect()
        }

        private inner class Body(private val from: InputStream, private val size: Long) : InputStream() {
            private var count = 0L

            override fun read(): Int {
                val one = ByteArray(1)
                return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and 0xff
            }

            override fun read(into: ByteArray, at: Int, most: Int): Int {
                if (broken.isDone) throw IOException()
                val got = try {
                    from.read(into, at, most)
                } catch (_: SocketTimeoutException) {
                    end("timeout")
                    throw IOException()
                } catch (_: IOException) {
                    end("unreachable")
                    throw IOException()
                }
                if (got < 0) {
                    if (count < size) {
                        end("unreachable")
                        throw IOException()
                    }
                    over()
                    return -1
                }
                count += got
                if (count > ask.maxBytes) {
                    end("too-large")
                    throw IOException()
                }
                return got
            }

            /** Read to its end: the connection may serve again. */
            private fun over() {
                alarm?.cancel(false)
                calls -= this@Call
            }

            override fun close() {
                if (this@Call in calls) end("aborted")
            }
        }
    }

    companion object {
        private const val MAX_HOPS = 10
        private const val EARLY_MS = 60_000L
        private val REDIRECTS = setOf(301, 302, 303, 307, 308)
        private val KEEPS_METHOD = setOf(307, 308)

        /** The app has the page's host for itself (§2). */
        private fun isAllowed(url: URL) = url.protocol in setOf("http", "https") && url.host.isNotEmpty() &&
            !PageFiles.isOurs(Uri.parse("http://${url.host}/"))

        /** This device, the home's network, or the tailnet: what a public server must not lead us to. */
        fun isHome(address: InetAddress): Boolean {
            val bytes = address.address
            return address.isLoopbackAddress || address.isAnyLocalAddress || address.isLinkLocalAddress ||
                address.isSiteLocalAddress || address.isMulticastAddress ||
                // 100.64.0.0/10: the provider's own network, and Tailscale's.
                (bytes.size == 4 && bytes[0].toInt() == 100 && (bytes[1].toInt() and 0xc0) == 64) ||
                // fc00::/7
                (address is Inet6Address && (bytes[0].toInt() and 0xfe) == 0xfc)
        }

        /** Fit for a header: a server may write anything in a `Location`. */
        private fun printable(text: String): String = text.toByteArray().joinToString("") {
            val code = it.toInt() and 0xff
            if (code in 0x20..0x7e) code.toChar().toString() else "%%%02X".format(code)
        }
    }
}
