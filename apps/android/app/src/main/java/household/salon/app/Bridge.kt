package household.salon.app

import android.graphics.Rect
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.min
import org.json.JSONArray
import org.json.JSONObject

/** What the system's bars and the camera cover, in physical pixels. */
internal data class Edges(val top: Int = 0, val right: Int = 0, val bottom: Int = 0, val left: Int = 0)

/**
 * The app's side of `SalonNative` (ADR-0021 §5; core/ports/native.ts is the contract, and says what
 * each message means). On the main thread only. What later items bring is refused as `unsupported`:
 * files and other apps (AND-11).
 */
internal class Bridge(private val shell: Shell, private val log: (String) -> Unit) {
    interface Shell {
        /** `hello.ok`'s facts, without its `protocol`. */
        fun facts(): JSONObject
        val edges: Edges
        val hidden: Boolean

        /** Every call of the page goes through it. */
        val network: Network

        /** The logins and the library's copy. */
        val kept: Kept

        /** Opens a stream; [lock] sees to it that there is one at a time. */
        fun open(load: Load, to: Stream.Listener): Stream

        /** Where the picture is, for this stream and the ones to come. */
        fun arrange(place: Place)

        /** Runs it on the main thread, later. */
        fun later(action: () -> Unit)

        /** The page has said that the person leaves. */
        fun leave()
    }

    /** The way back to the page that spoke last: a page that is gone has none. */
    private var page: ((String) -> Unit)? = null
    private var ids = 0L

    /** `hello` has come. Before it, Back leaves the app and nothing else is heard. */
    private var greeted = false

    /** Documents asked for so far, and how many there were at the last `hello`. */
    private val documents = AtomicInteger()
    private var greetedAt = 0

    /** The protocol both sides speak; null when they have none in common. */
    private var common: Long? = null

    /** One more for each page: an answer on its way to the one before is dropped. */
    private var visit = 0

    private val lock = PlayerLock(shell::open, { shell.hidden }, ::say)

    fun hear(text: String, reply: (String) -> Unit) {
        page = reply
        when (val read = readPageMessage(text)) {
            is Read.Refusal -> refuse(read)
            is Read.Message -> {
                log("< $read")
                take(read)
            }
        }
    }

    private fun take(message: Read.Message) {
        when {
            message.type == "error" -> Unit // Never answered.
            message.type == "hello" -> greet(message)
            !greeted -> refuse(message, "not-ready")
            message.type == "app.exit" -> {
                lock.drop()
                shell.leave()
            }
            common == null -> refuse(message, "unsupported")
            message.type == "http.send" -> send(message)
            message.type == "http.abort" -> shell.network.abort(message.text("request").orEmpty())
            message.type == "player.layout" -> shell.arrange(placeOf(message))
            message.type.startsWith("player.") -> play(message)
            message.type.startsWith("secrets.") || message.type.startsWith("library.") -> keep(message)
            message.type == "session.meta" -> Unit // For the media session, AND-09.
            message.type == "session.mode" && message.text("onLeave") == "stop" -> Unit
            else -> refuse(message, "unsupported")
        }
    }

    private fun play(message: Read.Message) {
        val seq = requireNotNull(message.count("seq"))
        when (message.type) {
            "player.load" -> {
                val load = Load(
                    seq = seq,
                    address = Address(message.text("url")),
                    live = message.text("mode") == "live",
                    container = message.text("container").orEmpty(),
                    startAtSec = message.fields["startAtSec"] as? Double ?: 0.0,
                    muted = message.fields["muted"] == true,
                    paused = message.fields["paused"] == true,
                )
                if (!lock.load(load)) refuse(Read.Refusal(message.id, "invalid", listOf("seq")))
            }
            "player.play" -> lock.command(seq) { it.play() }
            "player.pause" -> lock.command(seq) { it.pause() }
            "player.seek" -> lock.command(seq) { it.seek(message.fields["sec"] as Double) }
            "player.mute" -> lock.command(seq) { it.mute(message.fields["muted"] == true) }
            "player.selectAudio" -> lock.command(seq) { it.selectAudio(message.text("track").orEmpty()) }
            "player.selectText" -> lock.command(seq) { it.selectText(message.text("track")) }
            "player.release" -> lock.release(seq)
        }
    }

    private fun keep(message: Read.Message) {
        val from = visit
        shell.kept.take(message) { type, answer ->
            shell.later { if (from == visit) say(type, answer.put("to", message.id)) }
        }
    }

    private fun placeOf(message: Read.Message): Place {
        fun Map<*, *>.whole(name: String) = (this[name] as Double).toInt()
        val subtitles = message.fields["subtitles"] as Map<*, *>
        return Place(
            rect = (message.fields["rect"] as? Map<*, *>)?.run {
                Rect(whole("x"), whole("y"), whole("x") + whole("w"), whole("y") + whole("h"))
            },
            crop = message.text("fit") == "cover",
            lift = subtitles.whole("lift"),
            size = subtitles.whole("size"),
        )
    }

    /** Two seconds after the app is hidden (US-47): the page has had its time. */
    fun stop() = lock.stop()

    /** One answer for each, even when it is aborted. */
    private fun send(message: Read.Message) {
        val from = visit
        val headers = (message.fields["headers"] as? Map<*, *>).orEmpty().entries
            .associate { it.key.toString() to it.value.toString() }
        val ask = Ask(
            name = message.text("request"),
            method = message.text("method").orEmpty(),
            url = message.text("url").orEmpty(),
            headers = headers,
            body = message.text("body").orEmpty().toByteArray(),
            timeoutMs = message.count("timeoutMs") ?: 0,
            // What a message can carry, whatever the page says.
            maxBytes = min(message.count("maxBytes") ?: MOST_BYTES, MOST_BYTES),
        )
        shell.network.send(ask).thenAccept { sent ->
            shell.later {
                if (from == visit) say("http.answer", JSONObject().put("to", message.id).put("result", resultOf(sent)))
            }
        }
    }

    private fun resultOf(sent: Sent): JSONObject = when (sent) {
        is Sent.Failed -> JSONObject().put("ok", false).put("failure", sent.failure).putOpt("approxBytes", sent.approxBytes)
        is Sent.Answered -> {
            val answer = JSONObject().put("ok", true)
                .put("status", sent.head.status)
                .put("finalUrl", sent.head.finalUrl)
                .putOpt("contentType", sent.head.contentType)
                .putOpt("retryAfter", sent.head.retryAfter)
                .put("body", sent.text)
            // Quotes take two characters inside a message.
            if (answer.toString().length < MAX_CHARS_LONG - 1024) {
                answer
            } else {
                JSONObject().put("ok", false).put("failure", "too-large")
            }
        }
    }

    private fun greet(hello: Read.Message) {
        val theirs = hello.fields["protocol"] as Map<*, *>
        val newest = min(NEWEST, (theirs["newest"] as Double).toLong())
        common = newest.takeIf { it >= max(OLDEST, (theirs["oldest"] as Double).toLong()) }
        greeted = true
        visit += 1
        // Android may say only later that the page before this one is gone.
        lock.drop()
        greetedAt = documents.get()
        ids = 0
        val protocol = JSONObject().put("oldest", OLDEST).put("newest", NEWEST)
        say("hello.ok", shell.facts().put("to", hello.id).put("protocol", protocol))
        edges(shell.edges)
        if (shell.hidden) lifecycle(hidden = true)
    }

    /** The WebView asks for a document: before any word of it. On any thread. */
    fun asked() {
        documents.incrementAndGet()
    }

    /** Android says that a document has started, sometimes after that document's own `hello`. */
    fun started() {
        if (!greeted || greetedAt != documents.get()) gone()
    }

    /** There is another page, or its renderer is lost: everything starts again at a `hello`. */
    fun gone() {
        page = null
        visit += 1
        lock.drop()
        shell.network.abortAll()
        greeted = false
        common = null
    }

    /** False: there is no page to ask, and Back leaves the app. */
    fun back(): Boolean {
        if (greeted) say("back")
        return greeted
    }

    /** False: nobody has heard it. */
    fun key(action: String, phase: String): Boolean {
        if (greeted) say("key", JSONObject().put("action", action).put("phase", phase))
        return greeted
    }

    fun lifecycle(hidden: Boolean) {
        if (!greeted) return
        say("lifecycle", JSONObject().put("state", if (hidden) "hidden" else "visible").put("playsOn", false))
    }

    fun edges(edges: Edges) {
        if (!greeted) return
        val (top, right, bottom, left) = edges
        say("insets", JSONObject().put("top", top).put("right", right).put("bottom", bottom).put("left", left))
    }

    private fun refuse(message: Read.Message, code: String) = refuse(Read.Refusal(message.id, code))

    private fun refuse(refusal: Read.Refusal) {
        val error = JSONObject().put("code", refusal.code)
        refusal.to?.let { error.put("to", it) }
        refusal.fields?.let { error.put("fields", JSONArray(it)) }
        say("error", error)
    }

    private fun say(type: String, message: JSONObject = JSONObject()) {
        val to = page ?: return
        ids += 1
        // Not this one: it comes twice a second.
        if (type != "player.time") {
            log("> $type $ids" + listOf("to", "seq").filter(message::has).joinToString("") { " $it ${message.getLong(it)}" })
        }
        to(message.put("type", type).put("id", ids).toString())
    }

    companion object {
        const val OLDEST = 1L
        const val NEWEST = 2L
        private const val MOST_BYTES = 10L * 1024 * 1024
    }
}
