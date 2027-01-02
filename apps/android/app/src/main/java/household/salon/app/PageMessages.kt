package household.salon.app

/**
 * What the page may say (core/ports/native.ts, core/schemas/native.ts: the contract). The same rules in
 * Kotlin, in the same order; both test packages/test-fixtures/salon-native/messages.json. A refusal has
 * a code and field names, never a value.
 */
internal sealed interface Read {
    class Message(val type: String, val id: Long, val fields: Map<String, Any?>) : Read {
        fun text(field: String): String? = fields[field] as? String
        fun count(field: String): Long? = (fields[field] as? Double)?.toLong()

        /** Its type and numbers: all that a log may hold of it. */
        override fun toString(): String = "$type $id" + (count("seq")?.let { " seq $it" } ?: "")
    }

    class Refusal(val to: Long?, val code: String, val fields: List<String>? = null) : Read
}

/** The dotted names of what is wrong with a value; `""` is the value itself. Empty: it is right. */
private typealias Rule = (Any?) -> List<String>

private object Absent

private val ITSELF = listOf("")
private fun rule(right: (Any?) -> Boolean): Rule = { if (right(it)) emptyList() else ITSELF }
private fun optional(rule: Rule): Rule = { if (it === Absent) emptyList() else rule(it) }
private fun nullable(rule: Rule): Rule = { if (it == null) emptyList() else rule(it) }
private fun text(longest: Int = Int.MAX_VALUE, least: Int = 0) =
    rule { it is String && it.length in least..longest }
private fun text(longest: Int, shape: Regex) = rule { it is String && it.length <= longest && shape.containsMatchIn(it) }
private fun oneOf(vararg words: String) = rule { it in words }
private fun number(least: Double, most: Double) = rule { it is Double && it in least..most }
private fun whole(least: Long, most: Long) =
    rule { it is Double && it % 1 == 0.0 && it in least.toDouble()..most.toDouble() }
private val flag = rule { it is Boolean }
private val yes = rule { it == true }

/** Other fields are dropped, or refused when it is [strict]. */
private fun shape(vararg fields: Pair<String, Rule>, strict: Boolean = false): Rule = { value ->
    if (value !is Map<*, *>) {
        ITSELF
    } else {
        val wrong = fields.flatMap { (name, rule) ->
            rule(if (value.containsKey(name)) value[name] else Absent).map { if (it.isEmpty()) name else "$name.$it" }
        }
        val known = fields.map { it.first }
        wrong + if (strict) value.keys.filter { it !in known }.map { it.toString() } else emptyList()
    }
}

private const val MAX_SAFE = 9_007_199_254_740_991
private val count = whole(1, MAX_SAFE)
private val pixels = whole(-100_000, 100_000)
private val size = whole(0, 100_000)
private val seconds = number(0.0, 1e9)
private val address: Rule = text(8192, Regex("^https?://[^/?#\\s]", RegexOption.IGNORE_CASE))
internal fun isAddress(text: String): Boolean = address(text).isEmpty()
private val title = text(500)
private val mimeType = text(100, Regex("^[\\w.+-]+/[\\w.+-]+$"))
private val request = text(64, Regex("^[\\w-]+$"))
private val account = text(32, Regex("^[0-9a-f]{32}$"))
private val seq = "seq" to count
private val protocol: Rule = { value ->
    shape("oldest" to count, "newest" to count)(value).ifEmpty {
        val range = value as Map<*, *>
        if (range["oldest"] as Double <= range["newest"] as Double) emptyList() else ITSELF
    }
}

private val RULES: Map<String, Rule> = mapOf(
    "hello" to shape("protocol" to protocol, "buildId" to text(100)),
    "player.load" to shape(
        seq,
        "url" to address,
        "mode" to oneOf("live", "vod"),
        "container" to text(10, Regex("^[a-z0-9]*$")),
        "startAtSec" to optional(seconds),
        "muted" to optional(flag),
        "paused" to optional(flag),
    ),
    "player.play" to shape(seq),
    "player.pause" to shape(seq),
    "player.seek" to shape(seq, "sec" to seconds),
    "player.mute" to shape(seq, "muted" to flag),
    "player.selectAudio" to shape(seq, "track" to text(200, 1)),
    "player.selectText" to shape(seq, "track" to nullable(text(200, 1))),
    "player.release" to shape(seq),
    "player.layout" to shape(
        "rect" to nullable(shape("x" to pixels, "y" to pixels, "w" to size, "h" to size)),
        "fit" to oneOf("contain", "cover"),
        "subtitles" to shape("lift" to size, "size" to whole(50, 300)),
    ),
    "session.meta" to shape("title" to title, "line" to optional(title), "live" to flag),
    "session.mode" to shape(
        "onLeave" to oneOf("stop", "picture-in-picture", "sound-only"),
        "now" to optional(yes),
    ),
    "http.send" to shape(
        "request" to request,
        "method" to oneOf("POST", "PUT"),
        "url" to address,
        "headers" to optional(
            shape(
                "Accept" to optional(text(1000)),
                "Content-Type" to optional(text(1000)),
                "X-Poll-Token" to optional(text(1000)),
                strict = true,
            ),
        ),
        "body" to optional(text()),
        "timeoutMs" to whole(1, 600_000),
        "maxBytes" to optional(whole(0, MAX_SAFE)),
    ),
    "http.abort" to shape("request" to request),
    "secrets.get" to shape("account" to account),
    "secrets.set" to shape(
        "account" to account,
        "secrets" to shape(
            "username" to optional(text()),
            "password" to optional(text()),
            "mac" to optional(text()),
            "token" to optional(text()),
        ),
    ),
    "secrets.delete" to shape("account" to account),
    "secrets.clear" to shape(),
    "library.save" to shape("copy" to text()),
    "library.load" to shape(),
    "app.openExternal" to shape("url" to address, "mimeType" to mimeType, "title" to title),
    "app.saveFile" to shape("name" to text(100, Regex("^[^/\\\\]+$")), "mimeType" to mimeType, "text" to text()),
    "app.exit" to shape(),
    "error" to shape(
        "to" to optional(count),
        "code" to oneOf(
            "malformed", "too-large", "unknown-type", "invalid", "not-ready", "unsupported", "no-app",
            "cancelled", "failed",
        ),
        "fields" to optional(rule { it is List<*> && it.size <= MAX_FIELDS && it.all { f -> f is String && f.length <= 100 } }),
    ),
)

/** Names kept for later items: known, and not done. */
private val LATER = setOf(
    "app.update", "downloads.add", "downloads.pause", "downloads.resume", "downloads.remove",
    "downloads.list", "downloads.changed",
)
private val LONG = setOf("http.send", "http.answer", "library.save", "library.copy", "app.saveFile")
private const val MAX_FIELDS = 10
internal const val MAX_CHARS_USUAL = 64 * 1024
internal const val MAX_CHARS_LONG = 10 * 1024 * 1024 + 64 * 1024

/** One message, in this order: its length, its JSON, its `id` and type, its fields. */
internal fun readPageMessage(text: String): Read {
    if (text.length > MAX_CHARS_LONG) return Read.Refusal(null, "too-large")
    val raw = readJson(text) as? Map<*, *> ?: return Read.Refusal(null, "malformed")
    val id = raw["id"].takeIf { count(it).isEmpty() } as Double? ?: return Read.Refusal(null, "malformed")
    val to = id.toLong()
    val type = raw["type"] as? String ?: return Read.Refusal(to, "malformed")
    if (type in LATER) return Read.Refusal(to, "unsupported")
    val rule = RULES[type] ?: return Read.Refusal(to, "unknown-type")
    if (text.length > MAX_CHARS_USUAL && type !in LONG) return Read.Refusal(to, "too-large")
    val wrong = rule(raw).filter { it.isNotEmpty() }.distinct()
    if (wrong.isNotEmpty()) return Read.Refusal(to, "invalid", wrong.take(MAX_FIELDS))
    return Read.Message(type, to, raw.entries.associate { it.key.toString() to it.value })
}
