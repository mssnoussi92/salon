package household.salon.app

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
 * the player (AND-04), logins and the library's copy (AND-03b), files and other apps (AND-11).
 */
internal class Bridge(private val shell: Shell, private val log: (String) -> Unit) {
    interface Shell {
        /** `hello.ok`'s facts, without its `protocol`. */
        fun facts(): JSONObject
        val edges: Edges
        val hidden: Boolean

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
            message.type == "app.exit" -> shell.leave()
            common == null -> refuse(message, "unsupported")
            message.type == "session.meta" || message.type == "http.abort" -> Unit // Nothing plays, nothing is asked.
            message.type == "session.mode" && message.text("onLeave") == "stop" -> Unit
            else -> refuse(message, "unsupported")
        }
    }

    private fun greet(hello: Read.Message) {
        val theirs = hello.fields["protocol"] as Map<*, *>
        val newest = min(NEWEST, (theirs["newest"] as Double).toLong())
        common = newest.takeIf { it >= max(OLDEST, (theirs["oldest"] as Double).toLong()) }
        greeted = true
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
        log("> $type $ids" + if (message.has("to")) " to ${message.getLong("to")}" else "")
        to(message.put("type", type).put("id", ids).toString())
    }

    companion object {
        const val OLDEST = 1L
        const val NEWEST = 1L
    }
}
