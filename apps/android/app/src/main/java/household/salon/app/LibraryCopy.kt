package household.salon.app

import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import java.util.zip.ZipException
import org.json.JSONObject

/** All of it or nothing: what was there stays until the new bytes are on the disk. */
internal fun writeWhole(file: File, bytes: ByteArray) {
    Files.createDirectories(requireNotNull(file.parentFile).toPath())
    val next = File(file.path + ".new")
    next.outputStream().use {
        it.write(bytes)
        it.fd.sync()
    }
    Files.move(next.toPath(), file.toPath(), ATOMIC_MOVE)
}

/** The app's answer wouldn't fit in a message: a copy that could never be given back isn't taken. */
internal class TooLarge : IOException()

/**
 * The page's library in a file of the app's (ADR-0021 §2; AND-03b), for a page that has lost its own.
 * The app never reads what is in it. The one before the last stays too, and serves when the last is
 * damaged: gzip's own checksum tells. An empty copy means that the person wants none: both go.
 */
internal class LibraryCopy(private val folder: File, private val stream: (File) -> InputStream = { it.inputStream() }) {
    private val last = File(folder, "last")
    private val before = File(folder, "before")

    /** Throws when Android can't read the last one now: it may be newer than the page knows, and stays. */
    fun save(copy: String) {
        if (copy.isEmpty()) {
            for (file in folder.listFiles().orEmpty()) Files.deleteIfExists(file.toPath())
            return
        }
        if (quoted(copy) > MAX_CHARS_LONG - 1024) throw TooLarge()
        val bytes = ByteArrayOutputStream().also { out ->
            GZIPOutputStream(out).use { it.write(copy.toByteArray()) }
        }.toByteArray()
        // Never a damaged one over the good one before it. Stopped between the two moves, `before` serves.
        if (last.exists() && twice { isWhole(last) }) Files.move(last.toPath(), before.toPath(), ATOMIC_MOVE)
        writeWhole(last, bytes)
    }

    /**
     * The last one, asked for twice before the one before it is given instead. Null: there is nothing to
     * give back. None was ever kept, it was emptied, or both are damaged, and will be for ever. Throws when
     * Android can't read one now: the page then leaves it as it is, and asks again.
     */
    fun load(): String? {
        var unread: IOException? = null
        for (file in listOf(last, before).filter { it.exists() }) {
            try {
                return twice { whole(file) { String(it.readBytes()) } } ?: continue
            } catch (caught: IOException) {
                unread = caught
            }
        }
        return unread?.let { throw it }
    }

    private fun isWhole(file: File): Boolean = whole(file) { unpacked ->
        val some = ByteArray(16 * 1024)
        do {
            val read = unpacked.read(some)
        } while (read >= 0)
    } != null

    /** Null: [file] is damaged, and will be for ever. Throws when Android can't read it now. */
    private fun <T> whole(file: File, read: (InputStream) -> T): T? = try {
        stream(file).use { read(GZIPInputStream(it)) }
    } catch (_: ZipException) {
        null
    } catch (_: EOFException) {
        null
    }

    /** How long it is as [JSONObject] writes it, without building it. */
    private fun quoted(text: String): Int = text.sumOf(::width)

    private fun width(sign: Char): Int = when {
        sign == '"' || sign == '\\' || sign == '/' -> 2
        sign < ' ' -> 6
        else -> 1
    }
}
