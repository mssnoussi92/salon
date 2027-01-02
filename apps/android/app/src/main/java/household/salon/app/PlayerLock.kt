package household.salon.app

import org.json.JSONObject

/** A stream's address: a login is in it. It prints nothing of itself, and is forgotten at the release. */
internal class Address(private var text: String?) {
    /** Null once the load is over. */
    @Synchronized fun read(): String? = text

    @Synchronized fun forget() {
        text = null
    }

    override fun toString() = "<redacted>"
}

/** One `player.load` of the page. */
internal class Load(
    val seq: Long,
    val address: Address,
    val live: Boolean,
    val container: String,
    val startAtSec: Double,
    val muted: Boolean,
    /** Its picture, and not a sound before the page's `player.play`. */
    val paused: Boolean,
)

/** Why a stream ends: `player.error`, without an address or an exception's words. */
internal data class Failure(
    val kind: String,
    val httpStatus: Int? = null,
    val code: Int? = null,
    val soundAlone: Boolean = false,
) {
    fun toJson(): JSONObject = JSONObject().put("kind", kind).putOpt("httpStatus", httpStatus).putOpt("code", code)
        .apply { if (soundAlone) put("soundAlone", true) }
}

/** One open stream. On the main thread, both ways. */
internal interface Stream {
    interface Listener {
        /** A `player.*` event, without its `seq`. */
        fun say(type: String, fields: JSONObject = JSONObject())

        /** It can't go on: it will be closed. */
        fun failed(why: Failure)
    }

    fun play()
    fun pause()
    fun seek(sec: Double)
    fun mute(on: Boolean)
    fun selectAudio(track: String)
    fun selectText(track: String?)

    /** [closed] comes once, later: no connection is left, and nothing can open one. */
    fun close(closed: () -> Unit)
}

/**
 * The second lock on the provider's one stream (AGENTS.md rule 4, ADR-0021 §4; the rules are in
 * core/ports/native.ts, "The player"). It holds whatever the page says, and when there is no page: a
 * stream is opened only once the one before it is closed, and each load ends with one `released`. The
 * fake app of packages/test-fixtures keeps the same rules for the page's tests. On the main thread.
 */
internal class PlayerLock(
    private val open: (Load, Stream.Listener) -> Stream,
    private val isHidden: () -> Boolean,
    private val tell: (type: String, fields: JSONObject) -> Unit,
) {
    private class Held(val load: Load) {
        lateinit var stream: Stream
        var closing = false

        /** The page that asked for it is gone: nobody is told that it is closed. */
        var orphan = false
    }

    private var now: Held? = null

    /** The load that waits for [now] to be closed, and what the page has said to it meanwhile. */
    private var next: Load? = null
    private val orders = mutableListOf<(Stream) -> Unit>()
    private var lastSeq = 0L

    /** False: its `seq` has been used. */
    fun load(load: Load): Boolean {
        if (load.seq <= lastSeq) return false
        lastSeq = load.seq
        if (isHidden()) {
            refuse(load)
            return true
        }
        // One that never opened has no connection: it is released as it is replaced.
        forgetNext()
        next = load
        if (now == null) openNext() else close()
        return true
    }

    /** For the load it names, and dropped in silence when that one is over. */
    fun command(seq: Long, order: (Stream) -> Unit) {
        val held = now
        when {
            next?.seq == seq -> orders += order
            held != null && held.load.seq == seq && !held.closing -> order(held.stream)
        }
    }

    fun release(seq: Long) {
        if (next?.seq == seq) forgetNext() else if (now?.load?.seq == seq) close()
    }

    /** The app's own stop, two seconds after it is hidden. */
    fun stop() {
        forgetNext()
        close()
    }

    /** The page is gone, or says `hello` again: its streams are closed, and nobody is told. */
    fun drop() {
        next?.address?.forget()
        next = null
        orders.clear()
        lastSeq = 0
        now?.orphan = true
        close()
    }

    private fun openNext() {
        val load = next ?: return
        next = null
        // The person has left while it waited.
        if (isHidden()) {
            orders.clear()
            refuse(load)
            return
        }
        val held = Held(load)
        now = held
        held.stream = open(
            load,
            object : Stream.Listener {
                override fun say(type: String, fields: JSONObject) {
                    if (held === now && !held.closing) tell(type, fields.put("seq", load.seq))
                }

                override fun failed(why: Failure) {
                    if (held !== now || held.closing) return
                    say("player.error", why.toJson())
                    close()
                }
            },
        )
        val waiting = orders.toList()
        orders.clear()
        waiting.forEach { it(held.stream) }
    }

    private fun close() {
        val held = now ?: return
        if (held.closing) return
        held.closing = true
        held.stream.close {
            now = null
            if (held.orphan) held.load.address.forget() else release(held.load)
            openNext()
        }
    }

    private fun forgetNext() {
        val load = next ?: return
        next = null
        orders.clear()
        release(load)
    }

    private fun refuse(load: Load) {
        tell("player.error", Failure("aborted").toJson().put("seq", load.seq))
        release(load)
    }

    private fun release(load: Load) {
        load.address.forget()
        tell("player.released", JSONObject().put("seq", load.seq))
    }
}
