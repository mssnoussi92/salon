package household.salon.app

import android.util.JsonReader
import android.util.JsonToken
import java.io.IOException
import java.io.StringReader

/**
 * One JSON text as maps, lists, strings, doubles, booleans and null, or null when it isn't JSON. Strict,
 * where `org.json` takes unquoted words and whatever follows the end.
 */
internal fun readJson(text: String): Any? = try {
    JsonReader(StringReader(text)).use { reader ->
        val value = reader.value(0)
        if (reader.peek() == JsonToken.END_DOCUMENT) value else null
    }
} catch (_: IOException) {
    null
} catch (_: IllegalStateException) {
    null
} catch (_: NumberFormatException) {
    null
}

/** No message goes this deep; a stack that overflows would take the app with it. */
private const val DEEPEST = 16

private fun JsonReader.value(depth: Int): Any? {
    if (depth > DEEPEST) throw IOException("too deep")
    return when (peek()) {
        JsonToken.BEGIN_OBJECT -> buildMap {
            beginObject()
            while (hasNext()) put(nextName(), value(depth + 1))
            endObject()
        }
        JsonToken.BEGIN_ARRAY -> buildList {
            beginArray()
            while (hasNext()) add(value(depth + 1))
            endArray()
        }
        JsonToken.STRING -> nextString()
        JsonToken.NUMBER -> nextDouble()
        JsonToken.BOOLEAN -> nextBoolean()
        JsonToken.NULL -> {
            nextNull()
            null
        }
        else -> throw IOException("not a value")
    }
}
