package household.salon.app

import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Tracks
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import org.json.JSONArray
import org.json.JSONObject

// What Media3 says, in the words of core/ports/native.ts.

/** The containers Media3 reads. Another one that it can't read is a format; one of these isn't. */
private val READABLE = setOf("", "ts", "m3u8", "mp4", "m4v", "mov", "mkv", "webm", "avi", "flv", "mpg", "mpeg", "mp3", "aac")

/**
 * A provider that has no place left may answer with a page instead of a film: words that aren't the
 * container asked for are a `network` failure, as on the web, and the page looks at the account.
 */
internal fun failureOf(error: PlaybackException, container: String): Failure {
    val status = generateSequence<Throwable>(error) { it.cause }.take(10)
        .filterIsInstance<InvalidResponseCodeException>().firstOrNull()?.responseCode
    val code = error.errorCode
    val kind = when {
        status != null -> "http"
        code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "timeout"
        code in 3000..3999 -> if (container in READABLE) "network" else "format"
        code in 4000..5999 -> "decode"
        // A film under a key of its own.
        code in 6000..6999 -> "format"
        else -> "network"
    }
    return Failure(kind, status?.takeIf { it in 100..599 }, code)
}

/** The film has a picture, and nothing here decodes it. Playing its sound alone isn't watching it. */
internal fun isPictureLost(tracks: Tracks): Boolean =
    tracks.containsType(C.TRACK_TYPE_VIDEO) && !tracks.isTypeSupported(C.TRACK_TYPE_VIDEO, /* allowExceedsCapabilities = */ true)

/** `player.tracks`. A track's name is its place in the film: the same from one opening to the next. */
internal fun tracksOf(tracks: Tracks): JSONObject =
    JSONObject().put("audio", listed(tracks, C.TRACK_TYPE_AUDIO)).put("text", listed(tracks, C.TRACK_TYPE_TEXT))

private fun listed(tracks: Tracks, type: Int) = JSONArray(
    tracks.groups.withIndex().filter { it.value.type == type }.take(MAX_TRACKS).map { (at, group) ->
        val format = group.getTrackFormat(0)
        JSONObject().put("id", trackName(type, at))
            .putOpt("lang", format.language?.take(100)?.takeIf { it != C.LANGUAGE_UNDETERMINED })
            .putOpt("label", format.label?.take(200))
            .apply {
                if (group.isSelected) put("isDefault", true)
                if (!group.isSupported(true)) put("playable", false)
            }
    },
)

/** Null: the film has no such track, or nothing here plays it. */
internal fun trackNamed(tracks: Tracks, type: Int, name: String): Tracks.Group? =
    tracks.groups.withIndex().firstOrNull { (at, group) -> group.type == type && trackName(type, at) == name }
        ?.value?.takeIf { it.isSupported(true) }

private fun trackName(type: Int, at: Int) = (if (type == C.TRACK_TYPE_AUDIO) "audio:" else "text:") + at
private const val MAX_TRACKS = 200
