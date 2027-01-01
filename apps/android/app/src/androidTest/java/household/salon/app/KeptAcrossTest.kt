package household.salon.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Write, kill, read: two runs of `am instrument`, each a process of its own, with `-e kept write` and then
 * `-e kept read` (android.yml). In any other run there is nothing to do here.
 */
@RunWith(AndroidJUnit4::class)
class KeptAcrossTest {
    private val step = InstrumentationRegistry.getArguments().getString("kept")
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val kept = Kept.of(context)
    private val account = "\"account\":\"0123456789abcdef0123456789abcdef\""

    private fun ask(text: String): String {
        val said = CompletableFuture<String>()
        kept.take(readPageMessage("{\"id\":1,$text}") as Read.Message) { type, fields: JSONObject -> said.complete("$type $fields") }
        return said.get(30, TimeUnit.SECONDS)
    }

    @Test
    fun write() {
        assumeTrue(step == "write")
        assertEquals("ok {}", ask("\"type\":\"secrets.set\",$account,\"secrets\":{\"username\":\"USER\",\"password\":\"PASS\"}"))
        assertEquals("ok {}", ask("\"type\":\"library.save\",\"copy\":\"text\""))
    }

    @Test
    fun read() {
        assumeTrue(step == "read")
        assertEquals("secrets.value {\"secrets\":{\"username\":\"USER\",\"password\":\"PASS\"}}", ask("\"type\":\"secrets.get\",$account"))
        assertEquals("library.copy {\"copy\":\"text\"}", ask("\"type\":\"library.load\""))
        assertEquals("ok {}", ask("\"type\":\"secrets.clear\""))
        assertEquals("ok {}", ask("\"type\":\"library.save\",\"copy\":\"\""))
        assertEquals(0, File(context.noBackupFilesDir, "logins").list().orEmpty().size)
    }
}
