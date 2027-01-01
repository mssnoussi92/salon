package household.salon.app

import java.io.File
import java.io.IOException
import java.util.Properties
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.xmlpull.v1.XmlPullParser

/** The logins and the library's copy, on real files and with real AES; the Keystore itself is KeptTest's. */
@RunWith(RobolectricTestRunner::class)
class KeptRulesTest {
    @get:Rule
    val disk = TemporaryFolder()

    private val one = "00112233445566778899aabbccddeeff"
    private val two = "ffeeddccbbaa99887766554433221100"
    private val login = mapOf("username" to "USER", "password" to "PASS")
    private val ring = FakeKeyRing()
    private val folder by lazy { File(disk.root, "logins") }
    private val logins by lazy { Logins(folder, ring) }
    private val copies by lazy { File(disk.root, "library") }
    private val library by lazy { LibraryCopy(copies) }

    private fun Logins.words(account: String) = read(account)?.run { "${opt("username")} ${opt("password")}" }
    private fun bytesOf(account: String) = File(folder, account).readBytes()
    private fun keyOf(account: String) = String(bytesOf(account), 1, 36)

    @Test
    fun `a login comes back whole, and only the fields the contract has`() {
        assertNull(logins.read(one))
        logins.write(one, login + mapOf("token" to "é\n\"", "other" to "x", "mac" to null))
        logins.write(two, mapOf("mac" to "MAC"))
        // As after a start: nothing is kept in memory.
        val again = Logins(folder, ring)
        assertEquals("""{"username":"USER","password":"PASS","token":"é\n\""}""", again.read(one).toString())
        assertEquals("""{"mac":"MAC"}""", again.read(two).toString())
        assertEquals(setOf(keyOf(one), keyOf(two)), ring.keys.keys)
    }

    @Test
    fun `nothing on the disk is plain, and no two writings are the same`() {
        logins.write(one, login)
        val first = bytesOf(one)
        logins.write(one, login)
        val second = bytesOf(one)
        for (bytes in listOf(first, second)) {
            val text = String(bytes, Charsets.ISO_8859_1)
            assertFalse(text.contains("USER") || text.contains("PASS") || text.contains("username"))
        }
        assertEquals(listOf<Byte>(1, 12), listOf(first[0], first[37]))
        assertFalse(first.slice(38 until 50) == second.slice(38 until 50))
        assertEquals(listOf(one), folder.list().orEmpty().toList())
        // Each has a key of its own, whose name doesn't say the account, and the first is gone.
        assertFalse(String(first, 1, 36) == keyOf(one))
        assertEquals(setOf(keyOf(one)), ring.keys.keys)
        assertFalse(keyOf(one).contains(one))
    }

    @Test
    fun `a login moved to another account's place doesn't open there`() {
        logins.write(one, login)
        logins.write(two, login)
        // Its key comes with it: the account is part of what is signed.
        File(folder, one).copyTo(File(folder, two), overwrite = true)
        assertThrows(Exception::class.java) { logins.read(two) }
        // Typed again there, it leaves the other its key.
        logins.write(two, login)
        assertEquals("USER PASS", logins.words(one))
    }

    @Test
    fun `a key that is gone is that account's matter, and typing the login again repairs it`() {
        logins.write(one, login)
        logins.write(two, login)
        ring.keys.remove(keyOf(one))
        repeat(2) { assertThrows(Exception::class.java) { logins.read(one) } }
        // Reading makes no key and removes nothing.
        assertEquals(setOf(keyOf(two)), ring.keys.keys)
        assertTrue(File(folder, one).exists())
        assertEquals("USER PASS", logins.words(two))
        logins.write(one, login + ("password" to "PASS2"))
        assertEquals("USER PASS2", logins.words(one))
        assertEquals("USER PASS", logins.words(two))
    }

    @Test
    fun `a damaged file fails, whatever is damaged in it`() {
        logins.write(one, login)
        val whole = bytesOf(one)
        val damaged = listOf(whole.copyOf(0), whole.copyOf(1), whole.copyOf(20), whole.copyOf(37), whole.copyOf(45)) +
            listOf(0, 1, 37, 38, 51, whole.size - 1).map { at ->
                whole.copyOf().also { it[at] = (it[at].toInt() xor 1).toByte() }
            }
        for (bytes in damaged) {
            File(folder, one).writeBytes(bytes)
            assertThrows(Exception::class.java) { logins.read(one) }
        }
        File(folder, one).writeBytes(whole)
        assertEquals("USER PASS", logins.words(one))
    }

    @Test
    fun `a Keystore that refuses once is asked again`() {
        logins.write(one, login)
        ring.refusals = 1
        assertEquals("USER PASS", logins.words(one))
        ring.refusals = 1
        logins.write(one, login + ("password" to "PASS2"))
        assertEquals("USER PASS2", logins.words(one))
        assertEquals(setOf(keyOf(one)), ring.keys.keys)
    }

    @Test
    fun `a login that can't be written leaves the one that was there, and its key`() {
        logins.write(one, login)
        // The Keystore refuses every time: to make a key, to drop it, to make the next.
        ring.refusals = 3
        assertThrows(Exception::class.java) { logins.write(one, mapOf("username" to "OTHER")) }
        assertEquals(0, ring.refusals)
        assertEquals("USER PASS", logins.words(one))
        // The key is made, and the file can't be: a full disk.
        val inTheWay = File(folder, "$one.new").apply { mkdir() }
        assertThrows(Exception::class.java) { logins.write(one, mapOf("username" to "OTHER")) }
        assertEquals("USER PASS", logins.words(one))
        assertEquals(setOf(keyOf(one)), ring.keys.keys)
        inTheWay.delete()
        logins.write(one, login + ("password" to "PASS2"))
        assertEquals("USER PASS2", logins.words(one))
    }

    @Test
    fun `what the person removes is gone, even when the Keystore keeps its key`() {
        logins.write(one, login)
        logins.write(two, login)
        File(folder, "$one.new").writeBytes(byteArrayOf(1))
        ring.refusals = 1
        logins.delete(one)
        assertNull(logins.read(one))
        assertEquals(listOf(two), folder.list().orEmpty().toList())
        logins.delete(one)
        logins.clear()
        assertNull(logins.read(two))
        assertEquals(0, ring.keys.size)
        logins.clear()
    }

    @Test
    fun `the library's last copy comes back, and the one before it when the last is damaged`() {
        assertNull(library.load())
        library.save("first é")
        library.save("second")
        assertEquals("second", LibraryCopy(copies).load())
        File(copies, "last").run { writeBytes(readBytes().also { it[it.size - 6] = 7 }) }
        assertEquals("first é", library.load())
        // The damaged one never takes the place of the good one before it.
        library.save("third")
        assertEquals("third", library.load())
        File(copies, "last").writeBytes(byteArrayOf())
        assertEquals("first é", library.load())
        // Stopped between the two moves.
        File(copies, "last").delete()
        assertEquals("first é", library.load())
        // One that can't be read now may be there: it isn't "none".
        File(copies, "last").mkdir()
        assertEquals("first é", library.load())
        File(copies, "before").delete()
        assertThrows(Exception::class.java) { library.load() }
        // Both damaged, and for ever: there is nothing to give back.
        File(copies, "last").run { delete(); writeBytes(byteArrayOf(1, 2, 3)) }
        File(copies, "before").writeBytes(byteArrayOf())
        assertNull(library.load())
    }

    @Test
    fun `a last copy that can't be read for a moment is asked for again, and never written over`() {
        var refusals = 0
        val library = LibraryCopy(copies) { file ->
            if (file.name == "last" && refusals > 0) {
                refusals -= 1
                throw IOException()
            }
            file.inputStream()
        }
        library.save("older")
        library.save("newer")
        refusals = 1
        assertEquals("newer", library.load())
        refusals = 1
        library.save("newest")
        // For longer than that: the one before it is given, and the last stays as it is.
        refusals = 4
        assertEquals("newer", library.load())
        assertThrows(IOException::class.java) { library.save("since then") }
        assertEquals(0, refusals)
        assertEquals("newest", library.load())
        library.save("since then")
        File(copies, "last").delete()
        assertEquals("newest", library.load())
    }

    @Test
    fun `an empty copy leaves nothing`() {
        library.save("")
        library.save("first")
        library.save("second")
        library.save("")
        assertNull(library.load())
        assertEquals(0, copies.list().orEmpty().size)
    }

    @Test
    fun `a copy that couldn't be given back isn't taken`() {
        library.save("before")
        // Each takes two characters in a message, and the page writes the last one as one.
        for (sign in listOf("\"", "/")) {
            assertThrows(TooLarge::class.java) { library.save(sign.repeat(MAX_CHARS_LONG / 2)) }
        }
        assertEquals("before", library.load())
        val most = "/".repeat(5 * 1024 * 1024)
        library.save(most)
        val answer = JSONObject().put("type", "library.copy").put("id", Int.MAX_VALUE).put("to", 1).put("copy", library.load())
        assertTrue(answer.toString().length <= MAX_CHARS_LONG)
    }

    private val kept by lazy { Kept(logins, library) { it.run() } }
    private fun ask(text: String): JSONObject {
        var said: JSONObject? = null
        kept.take(readPageMessage(text) as Read.Message) { type, fields -> said = fields.put("type", type) }
        return requireNotNull(said)
    }

    @Test
    fun `each message gets the contract's answer, and a failure is a code without a word`() {
        fun get(account: String) = ask("""{"type":"secrets.get","id":1,"account":"$account"}""").toString()
        assertEquals("""{"secrets":null,"type":"secrets.value"}""", get(one))
        assertEquals(
            """{"type":"ok"}""",
            ask("""{"type":"secrets.set","id":2,"account":"$one","secrets":{"username":"USER","more":"x"}}""").toString(),
        )
        assertEquals("""{"secrets":{"username":"USER"},"type":"secrets.value"}""", get(one))
        ring.keys.clear()
        assertEquals("""{"code":"failed","type":"error"}""", get(one))
        for (type in listOf("secrets.delete", "secrets.clear")) {
            assertEquals("""{"type":"ok"}""", ask("""{"type":"$type","id":3,"account":"$one"}""").toString())
        }
        assertEquals("""{"secrets":null,"type":"secrets.value"}""", get(one))
        assertEquals("""{"copy":null,"type":"library.copy"}""", ask("""{"type":"library.load","id":4}""").toString())
        assertEquals("""{"type":"ok"}""", ask("""{"type":"library.save","id":5,"copy":"text"}""").toString())
        assertEquals("""{"copy":"text","type":"library.copy"}""", ask("""{"type":"library.load","id":6}""").toString())
        val long = "/".repeat(6 * 1024 * 1024)
        assertEquals(
            """{"code":"too-large","type":"error"}""",
            ask("""{"type":"library.save","id":7,"copy":"$long"}""").toString(),
        )
    }

    @Test
    fun `no backup and no transfer to another device takes anything`() {
        // The manifest as it is in the app, the libraries' own merged in.
        val built = Properties()
        requireNotNull(javaClass.classLoader?.getResourceAsStream(BUILT)).use { built.load(it) }
        val manifest = File(built.getProperty("android_merged_manifest")).readText()
        assertTrue(manifest.contains("android:allowBackup=\"false\""))
        assertTrue(manifest.contains("android:dataExtractionRules=\"@xml/no_backup\""))
        assertFalse(manifest.contains("fullBackupContent") || manifest.contains("backupAgent"))

        val rules = mutableMapOf<String, MutableSet<String>>()
        var section = ""
        RuntimeEnvironment.getApplication().resources.getXml(R.xml.no_backup).use { xml ->
            while (xml.next() != XmlPullParser.END_DOCUMENT) {
                if (xml.eventType != XmlPullParser.START_TAG) continue
                when (xml.name) {
                    "cloud-backup", "device-transfer" -> section = xml.name
                    "exclude" -> {
                        // A path would leave out that path only.
                        assertNull(xml.getAttributeValue(null, "path"))
                        rules.getOrPut(section) { mutableSetOf() } += xml.getAttributeValue(null, "domain")
                    }
                    else -> assertEquals("data-extraction-rules", xml.name)
                }
            }
        }
        val inside = setOf("root", "file", "database", "sharedpref")
        val all = inside + inside.map { "device_$it" } + "external"
        assertEquals(mapOf("cloud-backup" to all, "device-transfer" to all), rules)
    }

    private companion object {
        /** What Android's build tells Robolectric. */
        const val BUILT = "com/android/tools/test_config.properties"
    }
}
