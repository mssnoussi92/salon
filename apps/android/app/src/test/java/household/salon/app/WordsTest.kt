package household.salon.app

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class WordsTest {
    private fun failure(code: Int, container: String = "ts", cause: Throwable? = null) =
        failureOf(PlaybackException("http://provider.example/USER/PASS", cause, code), container)

    private fun status(code: Int) = IOException(
        InvalidResponseCodeException(code, null, null, emptyMap(), DataSpec(android.net.Uri.EMPTY), ByteArray(0)),
    )

    @Test
    fun `an error has the contract's kind, its status and its number`() {
        assertEquals(Failure("http", 403, 2004), failure(PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS, cause = status(403)))
        assertEquals(Failure("http", null, 2004), failure(PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS, cause = status(884)))
        assertEquals(Failure("timeout", null, 2002), failure(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT))
        for (code in listOf(1000, 1002, 1003, 1004, 2000, 2001, 2006, 2008)) assertEquals("network", failure(code).kind)
        for (code in listOf(4001, 4003, 4005, 4006, 5001, 5002)) assertEquals("decode", failure(code).kind)
        assertEquals("format", failure(6001).kind)
    }

    @Test
    fun `words in place of a film are the provider's doing, a container nobody reads isn't`() {
        for (container in listOf("ts", "m3u8", "mkv", "avi", "")) assertEquals("network", failure(3003, container).kind)
        for (container in listOf("wmv", "rmvb")) assertEquals("format", failure(3003, container).kind)
    }

    @Test
    fun `an error says nothing else`() {
        assertEquals(setOf("kind", "httpStatus", "code"), failure(2004, cause = status(403)).toJson().keys().asSequence().toSet())
        assertEquals(setOf("kind"), Failure("aborted").toJson().keys().asSequence().toSet())
        assertEquals("""{"kind":"decode","code":4005,"soundAlone":true}""", Failure("decode", null, 4005, true).toJson().toString())
    }

    private fun group(mimeType: String, support: Int, selected: Boolean = false, language: String? = null, label: String? = null) =
        Tracks.Group(
            TrackGroup(Format.Builder().setSampleMimeType(mimeType).setLanguage(language).setLabel(label).build()),
            /* adaptiveSupported = */ false, intArrayOf(support), booleanArrayOf(selected),
        )

    private val film = Tracks(
        listOf(
            group(MimeTypes.VIDEO_H264, C.FORMAT_HANDLED, selected = true),
            group(MimeTypes.AUDIO_DTS, C.FORMAT_UNSUPPORTED_SUBTYPE, language = "fre", label = "Son d'origine"),
            group(MimeTypes.AUDIO_AAC, C.FORMAT_HANDLED, selected = true, language = "ara"),
            group(MimeTypes.APPLICATION_SUBRIP, C.FORMAT_HANDLED, language = "und"),
        ),
    )

    @Test
    fun `tracks have a name, a language, and a word when they can't play`() {
        val said = tracksOf(film)
        assertEquals(
            """[{"id":"audio:1","lang":"fr","label":"Son d'origine","playable":false},{"id":"audio:2","lang":"ar","isDefault":true}]""",
            said.getJSONArray("audio").toString(),
        )
        assertEquals("""[{"id":"text:3"}]""", said.getJSONArray("text").toString())
    }

    @Test
    fun `only a track that plays is taken by its name`() {
        assertNotNull(trackNamed(film, C.TRACK_TYPE_AUDIO, "audio:2"))
        assertNotNull(trackNamed(film, C.TRACK_TYPE_TEXT, "text:3"))
        for (name in listOf("audio:1", "audio:0", "audio:3", "audio:9", "text:3", "")) {
            assertNull(name, trackNamed(film, C.TRACK_TYPE_AUDIO, name))
        }
    }

    @Test
    fun `a picture is lost when nothing here decodes any of it`() {
        assertFalse(isPictureLost(film))
        assertFalse(isPictureLost(Tracks(listOf(group(MimeTypes.AUDIO_AAC, C.FORMAT_HANDLED)))))
        assertFalse(isPictureLost(Tracks(listOf(group(MimeTypes.VIDEO_H265, C.FORMAT_EXCEEDS_CAPABILITIES)))))
        assertTrue(isPictureLost(Tracks(listOf(group(MimeTypes.VIDEO_AV1, C.FORMAT_UNSUPPORTED_SUBTYPE), film.groups[2]))))
    }

    @Test
    fun `the picture fits its box, or fills it`() {
        assertEquals(1600 to 900, Stage.fitted(1600, 1200, 16f / 9, crop = false))
        assertEquals(2133 to 1200, Stage.fitted(1600, 1200, 16f / 9, crop = true))
        assertEquals(1440 to 1080, Stage.fitted(1920, 1080, 4f / 3, crop = false))
        assertEquals(1920 to 1440, Stage.fitted(1920, 1080, 4f / 3, crop = true))
        assertEquals(1920 to 1080, Stage.fitted(1920, 1080, 0f, crop = true))
        assertEquals(0 to 0, Stage.fitted(0, 0, 1f, crop = false))
    }

    @Test
    fun `the subtitles' letters are those of a wide picture in the box`() {
        fun pixels(width: Int, height: Int) = Stage.letters(width, height) * height
        assertEquals(57.6f, pixels(1920, 1080), 0.1f)
        // An upright phone's picture, and a phone on its side, wider than 16:9.
        assertEquals(32.4f, pixels(1080, 607), 0.1f)
        assertEquals(57.6f, pixels(2400, 1080), 0.1f)
        // A Fold's whole window, upright: as big as over its picture in the page.
        assertEquals(pixels(1879, 1057), pixels(1879, 2346), 0.1f)
        // Before the page has a size.
        assertEquals(0.0533f, Stage.letters(0, 0), 0f)
    }
}
