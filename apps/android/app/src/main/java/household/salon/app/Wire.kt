package household.salon.app

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource.HttpDataSourceException
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import androidx.media3.datasource.HttpUtil
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.thread
import kotlin.concurrent.withLock
import kotlin.math.min

/**
 * Every connection of one load, and the end of them all (ADR-0021 §3, §4). Media3 knows the load as
 * `salon-media://load/<seq>` and asks here; the real address is looked up at each new try, so that the
 * provider gives a fresh token. Redirects follow [Way]. No exception that leaves here has an address in
 * it, nor the one it came from: Media3 keeps them, and a log would print them.
 *
 * [cut] is what `player.released` stands on: it ends when no connection of this load is left, also when
 * the player hangs and never closes its own. And whatever the app's windows do, one that Android makes
 * again included, no load connects while another still has the [holder]'s place.
 */
internal class Wire(
    private val address: Address,
    /** A channel in one piece: it has no length, whatever its server says. */
    private val endless: Boolean,
    private val userAgent: () -> String,
    private val way: Way = Way(),
) : DataSource.Factory {
    /** Something has come. Before that, trying again is the page's business. */
    @Volatile var answered = false
        private set

    // Under [lock].
    private val calls = mutableSetOf<HttpURLConnection>()
    private var isCut = false

    override fun createDataSource(): DataSource = Line()

    /**
     * [done] comes on a thread of its own: closing a socket isn't for the main one. A player stops its
     * decoder before it closes its lines, and some never come back from that: after [HANGS_MS] they
     * aren't waited for. All their sockets are closed by then, by us, and none can open.
     */
    fun cut(done: () -> Unit) {
        lock.withLock {
            isCut = true
            changed.signalAll()
        }
        thread(name = "salon-cut") {
            val from = System.nanoTime()
            var isFree = false
            while (true) {
                val left = lock.withLock { calls.toList() }
                // Again and again: one that isn't connected yet doesn't hear the first time.
                val areClosed = left.map(::disconnect).all { it }
                val hangs = areClosed && System.nanoTime() - from > HANGS_MS * 1_000_000
                if (!isFree && (left.isEmpty() || hangs)) {
                    isFree = true
                    lock.withLock {
                        if (holder === this) holder = null
                        changed.signalAll()
                    }
                    done()
                }
                if (left.isEmpty()) break
                lock.withLock { if (calls.isNotEmpty()) changed.await(if (isFree) 1000 else 50, TimeUnit.MILLISECONDS) }
            }
        }
    }

    private fun enter(call: HttpURLConnection) = lock.withLock {
        while (!isCut && holder != null && holder !== this) changed.await()
        if (isCut) throw IOException()
        holder = this
        calls += call
    }

    private fun leave(call: HttpURLConnection) = lock.withLock {
        calls -= call
        changed.signalAll()
    }

    /** False: not this time. Android's HTTP isn't made for two threads; the next turn does it. */
    private fun disconnect(call: HttpURLConnection): Boolean = try {
        call.disconnect()
        true
    } catch (_: RuntimeException) {
        false
    }

    /** One connection at a time. Each is closed after use: none waits in a pool where we can't see it. */
    private inner class Line : BaseDataSource(/* isNetwork = */ true) {
        private var call: HttpURLConnection? = null
        private var body: InputStream? = null
        private var at: Uri? = null
        private var left = 0L
        private var started = false

        /** Where the answer came from: the parts of a playlist are beside it. */
        override fun getUri(): Uri? = at

        override fun open(dataSpec: DataSpec): Long = guarded(HttpDataSourceException.TYPE_OPEN) {
            transferInitializing(dataSpec)
            val isGiven = dataSpec.uri.scheme == SCHEME
            val from = if (isGiven) address.read() else dataSpec.uri.toString()
            val call = follow(URL(from ?: throw IOException()), way.Walk(isGiven), dataSpec)
            val status = call.responseCode
            val range = call.getHeaderField("Content-Range")
            left = when {
                status in 200..299 -> {
                    body = call.inputStream
                    val missed = if (status == 200) dataSpec.position else 0L
                    skip(missed)
                    when {
                        endless -> UNKNOWN
                        dataSpec.length != UNKNOWN -> dataSpec.length
                        else -> HttpUtil.getContentLength(call.getHeaderField("Content-Length"), range)
                            .let { if (it == UNKNOWN) it else it - missed }
                    }
                }
                // Asked for what follows the last byte: there is nothing.
                status == 416 && dataSpec.position == HttpUtil.getDocumentSize(range) -> 0L
                else -> throw InvalidResponseCodeException(status, null, null, emptyMap(), NOWHERE, ByteArray(0))
            }
            answered = true
            at = Uri.parse(call.url.toString())
            started = true
            transferStarted(dataSpec)
            left
        }

        private fun follow(start: URL, walk: Way.Walk, dataSpec: DataSpec): HttpURLConnection {
            var url = start
            repeat(Way.MAX_HOPS) {
                if (!walk.mayGo(url)) throw lost(PlaybackException.ERROR_CODE_IO_NO_PERMISSION, HttpDataSourceException.TYPE_OPEN)
                val call = url.openConnection() as HttpURLConnection
                enter(call)
                this.call = call
                call.instanceFollowRedirects = false
                call.useCaches = false
                call.connectTimeout = PATIENCE_MS
                call.readTimeout = PATIENCE_MS
                // Only ours: what Media3 would add asks for titles inside the sound.
                call.setRequestProperty("User-Agent", userAgent())
                call.setRequestProperty("Accept-Encoding", "identity")
                call.setRequestProperty("Connection", "close")
                HttpUtil.buildRangeRequestHeader(dataSpec.position, dataSpec.length)?.let { call.setRequestProperty("Range", it) }
                val next = if (call.responseCode in Way.REDIRECTS) call.getHeaderField("Location") else null
                if (next == null) return call
                hangUp()
                url = URL(url, next)
            }
            throw IOException()
        }

        /** The server has no ranges: it sends the film from its start. */
        private fun skip(bytes: Long) {
            var still = bytes
            val into = ByteArray(if (bytes > 0) 64 * 1024 else 0)
            while (still > 0) {
                val got = body!!.read(into, 0, min(still, into.size.toLong()).toInt())
                if (got < 0) throw lost(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE, HttpDataSourceException.TYPE_OPEN)
                still -= got
            }
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int = when {
            length == 0 -> 0
            left == 0L -> C.RESULT_END_OF_INPUT
            else -> guarded(HttpDataSourceException.TYPE_READ) {
                val from = body ?: throw IOException()
                val got = from.read(buffer, offset, if (left == UNKNOWN) length else min(left, length.toLong()).toInt())
                when {
                    got >= 0 -> {
                        if (left != UNKNOWN) left -= got
                        bytesTransferred(got)
                        got
                    }
                    left == UNKNOWN -> C.RESULT_END_OF_INPUT
                    else -> throw IOException()
                }
            }
        }

        override fun close() {
            hangUp()
            at = null
            if (started) transferEnded()
            started = false
        }

        private fun hangUp() {
            val over = call ?: return
            // First: closing the body of a film alone would read on for a while.
            disconnect(over)
            try {
                body?.close()
            } catch (_: IOException) {
            } catch (_: RuntimeException) {
            }
            body = null
            call = null
            leave(over)
        }

        private fun <T> guarded(type: Int, action: () -> T): T = try {
            action()
        } catch (known: HttpDataSourceException) {
            hangUp()
            throw known
        } catch (_: SocketTimeoutException) {
            hangUp()
            throw lost(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT, type)
        } catch (_: IOException) {
            hangUp()
            throw lost(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, type)
        } catch (_: RuntimeException) {
            // Android's HTTP throws a few when it is cut, and for headers it can't read.
            hangUp()
            throw lost(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, type)
        }
    }

    companion object {
        const val SCHEME = "salon-media"
        private const val UNKNOWN = C.LENGTH_UNSET.toLong()

        /** Longer than the page waits for a first picture (15 s) or for a stalled one (10 s). */
        private const val PATIENCE_MS = 20_000

        /** Less than the page waits for a release (5 s). */
        private const val HANGS_MS = 3_000L
        private val NOWHERE = DataSpec(Uri.EMPTY)

        private val lock = ReentrantLock()
        private val changed = lock.newCondition()

        /** The load that may have connections. */
        private var holder: Wire? = null

        private fun lost(code: Int, type: Int) = HttpDataSourceException(NOWHERE, code, type)
    }
}
