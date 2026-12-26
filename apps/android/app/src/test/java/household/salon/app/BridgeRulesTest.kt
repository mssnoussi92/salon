package household.salon.app

import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

/** The contract's own samples: what TypeScript takes and refuses, Kotlin does too. */
@RunWith(RobolectricTestRunner::class)
class BridgeRulesTest {
    private val samples = JSONObject(
        requireNotNull(javaClass.classLoader?.getResource("messages.json")).readText(),
    )

    private class Shell : Bridge.Shell {
        var left = false
        override fun facts(): JSONObject = Facts.of(RuntimeEnvironment.getApplication())
        override val edges = Edges(top = 96)
        override var hidden = false
        val ear = Ear()
        override val network = Network({ "UA" }, { true })
        override fun later(action: () -> Unit) {
            waiting += action
        }
        val waiting = LinkedBlockingQueue<() -> Unit>()
        override fun leave() {
            left = true
        }
    }

    private val shell = Shell()
    private val log = mutableListOf<String>()
    private val said = mutableListOf<JSONObject>()
    private val bridge = Bridge(shell) { log += it }

    private fun say(text: String): List<JSONObject> {
        said.clear()
        bridge.hear(text) { said += JSONObject(it) }
        return said.toList()
    }
    private fun hello(oldest: Int = 1, newest: Int = 1) =
        say("""{"type":"hello","id":1,"protocol":{"oldest":$oldest,"newest":$newest},"buildId":"b"}""")
    private fun JSONArray.objects() = (0 until length()).map(::getJSONObject)

    @Test
    fun `every valid sample is taken`() {
        val valid = samples.getJSONObject("page").getJSONArray("valid").objects()
        assertTrue(valid.size > 25)
        for (sample in valid) {
            val read = readPageMessage(sample.toString())
            assertTrue("$sample", read is Read.Message)
            assertEquals(sample.getString("type"), (read as Read.Message).type)
        }
    }

    @Test
    fun `every refused sample is refused with the same code and the same fields`() {
        for (sample in samples.getJSONObject("page").getJSONArray("refused").objects()) {
            val why = sample.getString("why")
            val text = if (sample.has("text")) sample.getString("text") else sample.getJSONObject("message").toString()
            val read = readPageMessage(text)
            assertTrue(why, read is Read.Refusal)
            read as Read.Refusal
            assertEquals(why, sample.getString("code"), read.code)
            assertEquals(why, if (sample.has("to")) sample.getLong("to") else null, read.to)
            val fields = sample.optJSONArray("fields")?.let { all -> (0 until all.length()).map(all::getString) }
            assertEquals(why, fields, read.fields)
        }
    }

    @Test
    fun `what isn't strict JSON, or is too long, is refused before it is looked at`() {
        for (text in listOf("{type:'app.exit',id:1}", "{\"type\":\"app.exit\",\"id\":1} x", "", "null", "[".repeat(9999))) {
            assertEquals(text.take(30), "malformed", (readPageMessage(text) as Read.Refusal).code)
        }
        val long = "x".repeat(MAX_CHARS_USUAL)
        assertEquals("too-large", (readPageMessage("""{"type":"player.selectAudio","id":7,"seq":1,"track":"$long"}""") as Read.Refusal).code)
        assertTrue(readPageMessage("""{"type":"library.save","id":7,"copy":"$long"}""") is Read.Message)
        assertEquals("too-large", (readPageMessage("x".repeat(MAX_CHARS_LONG + 1)) as Read.Refusal).code)
    }

    @Test
    fun `hello gets the facts the contract names, then the edges`() {
        val (ok, insets) = hello()
        val sample = samples.getJSONObject("app").getJSONArray("valid").getJSONObject(0)
        assertEquals("hello.ok", ok.getString("type"))
        assertEquals(sample.keys().asSequence().toSet(), ok.keys().asSequence().toSet())
        for (part in listOf("app", "memory", "decoders", "outputs", "protocol")) {
            assertEquals(part, sample.getJSONObject(part).keys().asSequence().toSet(), ok.getJSONObject(part).keys().asSequence().toSet())
        }
        assertEquals("touch", ok.getString("ui"))
        assertEquals("insets 96", "${insets.getString("type")} ${insets.getInt("top")}")
        assertEquals(listOf(1, 2), listOf(ok.getInt("id"), insets.getInt("id")))
    }

    @Test
    fun `before hello nothing is taken and Back is the app's`() {
        assertEquals("not-ready", say("""{"type":"player.play","id":1,"seq":1}""").single().getString("code"))
        assertFalse(bridge.back())
        assertFalse(bridge.key("menu", "down"))
        hello()
        assertTrue(bridge.back())
        assertEquals("back", said.last().getString("type"))
        bridge.gone()
        assertFalse(bridge.back())
        assertEquals("not-ready", say("""{"type":"app.exit","id":1}""").single().getString("code"))
        assertFalse(shell.left)
    }

    @Test
    fun `a page that says hello before Android says it has started is kept, the next one starts anew`() {
        bridge.asked()
        hello()
        bridge.started()
        assertTrue(bridge.back())
        bridge.asked()
        bridge.started()
        assertFalse(bridge.back())
        hello()
        assertTrue(bridge.back())
    }

    @Test
    fun `without a common protocol the page can only leave`() {
        assertEquals("hello.ok", hello(oldest = 2, newest = 3).first().getString("type"))
        assertEquals("unsupported", say("""{"type":"session.mode","id":2,"onLeave":"stop"}""").single().getString("code"))
        say("""{"type":"app.exit","id":3}""")
        assertTrue(shell.left)
    }

    @Test
    fun `a page that says hello to a hidden app hears it`() {
        shell.hidden = true
        val last = hello().last()
        assertEquals("lifecycle hidden", "${last.getString("type")} ${last.getString("state")}")
    }

    @Test
    fun `what later items bring is unsupported, an error is never answered`() {
        hello()
        val quiet = setOf("hello", "error", "app.exit", "session.meta", "http.abort", "http.send")
        for (sample in samples.getJSONObject("page").getJSONArray("valid").objects()) {
            if (sample.getString("type") in quiet) continue
            val error = say(sample.toString()).single()
            assertEquals("$sample", "unsupported", error.getString("code"))
            assertEquals(sample.getInt("id"), error.getInt("to"))
        }
        assertEquals(0, say("""{"type":"error","id":9,"code":"malformed"}""").size)
        assertEquals(0, say("""{"type":"session.mode","id":10,"onLeave":"stop"}""").size)
    }

    private fun post(id: Int, path: String, more: String = "") = say(
        """{"type":"http.send","id":$id,"request":"w-$id","method":"POST","url":"${shell.ear.address}$path","body":"{}","timeoutMs":5000$more}""",
    )

    private fun answer(): JSONObject {
        said.clear()
        requireNotNull(shell.waiting.poll(5, TimeUnit.SECONDS)).invoke()
        return said.single()
    }

    @Test
    fun `http-send gets one answer, with the contract's fields`() {
        hello()
        assertEquals(0, post(5, "/status/429").size)
        val answer = answer()
        assertEquals("http.answer 5", "${answer.getString("type")} ${answer.getInt("to")}")
        val sample = samples.getJSONObject("app").getJSONArray("valid").objects().first { it.optString("type") == "http.answer" }
        val result = answer.getJSONObject("result")
        assertEquals(sample.getJSONObject("result").keys().asSequence().toSet(), result.keys().asSequence().toSet())
        assertEquals("429 3 {\"said\":true}", "${result.getInt("status")} ${result.getString("retryAfter")} ${result.getString("body")}")
        assertEquals("POST {}", shell.ear.asked.single().let { "${it.method} ${it.body}" })

        post(6, "/x", ""","maxBytes":3""")
        assertEquals("too-large", answer().getJSONObject("result").getString("failure"))
        post(7, "/never")
        say("""{"type":"http.abort","id":8,"request":"w-7"}""")
        assertEquals("aborted", answer().getJSONObject("result").getString("failure"))
    }

    @Test
    fun `an answer for a page that is gone goes nowhere`() {
        hello()
        post(5, "/never")
        bridge.gone()
        hello()
        said.clear()
        requireNotNull(shell.waiting.poll(5, TimeUnit.SECONDS)).invoke()
        assertEquals(0, said.size)
    }

    @Test
    fun `a log line has a type and numbers, nothing else`() {
        hello()
        for (part in listOf("valid", "refused")) {
            for (sample in samples.getJSONObject("page").getJSONArray(part).objects()) {
                say(if (sample.has("text")) sample.getString("text") else (sample.optJSONObject("message") ?: sample).toString())
            }
        }
        assertTrue(log.contains("< player.load 2 seq 1"))
        for (line in log) assertTrue(line, Regex("[<>] [a-zA-Z.]+ \\d+( seq \\d+| to \\d+)?").matches(line))
        assertFalse(log.any { it.contains("rewind") || it.contains("constructor") })
    }
}
