package household.salon.app

import android.content.Context
import java.io.File
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import org.json.JSONObject

private const val AGAIN_MS = 200L

/** Android can refuse for a moment, its Keystore above all: it is asked again a moment later. */
internal fun <T> twice(work: () -> T): T = try {
    work()
} catch (_: Exception) {
    Thread.sleep(AGAIN_MS)
    work()
}

/**
 * What the app keeps for its page, outside the WebView's own storage (AND-03b): the accounts' [Logins]
 * and the [LibraryCopy]. One thing at a time and in the order the page asked, on a thread of their own.
 *
 * A failure is `failed` and nothing else, here and in the log: an exception's words could hold an
 * account's id or a path.
 */
internal class Kept(private val logins: Logins, private val library: LibraryCopy, private val line: Executor = LINE) {
    /** [answer] gets the type and the fields of the answer, on that thread. */
    fun take(message: Read.Message, answer: (String, JSONObject) -> Unit) = line.execute {
        val (type, fields) = try {
            done(message)
        } catch (_: TooLarge) {
            "error" to JSONObject().put("code", "too-large")
        } catch (_: Exception) {
            "error" to JSONObject().put("code", "failed")
        }
        answer(type, fields)
    }

    private fun done(message: Read.Message): Pair<String, JSONObject> {
        val account = message.text("account").orEmpty()
        when (message.type) {
            "secrets.get" -> return "secrets.value" to JSONObject().put("secrets", logins.read(account) ?: JSONObject.NULL)
            "secrets.set" -> logins.write(account, message.fields["secrets"] as Map<*, *>)
            "secrets.delete" -> logins.delete(account)
            "secrets.clear" -> logins.clear()
            "library.save" -> library.save(message.text("copy").orEmpty())
            "library.load" -> return "library.copy" to JSONObject().put("copy", library.load() ?: JSONObject.NULL)
            else -> return "error" to JSONObject().put("code", "unsupported")
        }
        return "ok" to JSONObject()
    }

    companion object {
        /** One for the process: a window that Android makes again waits behind what the last one asked. */
        private val LINE: Executor by lazy { Executors.newSingleThreadExecutor() }

        /** In the folder that Android leaves out of every backup by itself. */
        fun of(context: Context): Kept {
            val folder = context.noBackupFilesDir
            return Kept(Logins(File(folder, "logins"), AndroidKeyRing), LibraryCopy(File(folder, "library")))
        }
    }
}
