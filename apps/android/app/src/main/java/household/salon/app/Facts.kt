package household.salon.app

import android.app.ActivityManager
import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/** What `hello.ok` says of the app and of the device (NativeFacts, core/ports/native.ts). */
internal object Facts {
    /** Slow to ask for, and the same as long as the app lives. */
    private val decoders: JSONObject by lazy {
        val codecs = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { !it.isEncoder }
        JSONObject().put("video", video(codecs)).put("audio", audio(codecs))
    }

    /**
     * At each `hello`, so that a soundbar plugged in since is there. Whether a film's sound plays isn't
     * read here: the player says it of each track, at each load (`playable`).
     */
    fun of(context: Context): JSONObject {
        val app = context.packageManager.getPackageInfo(context.packageName, 0)
        val memory = ActivityManager.MemoryInfo()
        val activities = context.getSystemService(ActivityManager::class.java)
        activities.getMemoryInfo(memory)
        return JSONObject()
            .put(
                "app",
                JSONObject().put("versionName", app.versionName.orEmpty().take(100))
                    .put("versionCode", androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(app)),
            )
            .put("sdkInt", Build.VERSION.SDK_INT)
            .put("ui", if (isTv(context)) "tv" else "touch")
            .put(
                "memory",
                JSONObject().put("totalMb", memory.totalMem / (1024 * 1024)).put("lowRam", activities.isLowRamDevice),
            )
            // Each later item adds its own (NATIVE_FEATURES).
            .put("features", JSONArray())
            .put("decoders", decoders)
            .put("outputs", JSONObject().put("audio", outputs(context)))
    }

    /** Android's own word, never a guess from the screen's size. */
    fun isTv(context: Context): Boolean =
        context.getSystemService(UiModeManager::class.java).currentModeType == Configuration.UI_MODE_TYPE_TELEVISION

    /** In hardware only, with the tallest picture each takes. */
    private fun video(codecs: List<MediaCodecInfo>): JSONArray {
        val tallest = LinkedHashMap<String, Int>()
        for (codec in codecs.filter(::isHardware)) {
            for (type in codec.supportedTypes) {
                val name = VIDEO[type.lowercase()] ?: continue
                val height = codec.getCapabilitiesForType(type).videoCapabilities?.supportedHeights?.upper ?: 0
                tallest[name] = maxOf(height, tallest[name] ?: 0)
            }
        }
        return JSONArray(
            tallest.map { (name, height) ->
                JSONObject().put("codec", name).apply { if (height > 0) put("maxHeight", height) }
            },
        )
    }

    private fun isHardware(codec: MediaCodecInfo): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            codec.isHardwareAccelerated
        } else {
            !codec.name.startsWith("OMX.google.") && !codec.name.startsWith("c2.android.")
        }

    private fun audio(codecs: List<MediaCodecInfo>) = JSONArray(
        codecs.flatMap { it.supportedTypes.toList() }.mapNotNull { AUDIO[it.lowercase()] }.distinct(),
    )

    /** The sound that a speaker or a soundbar takes undecoded. */
    private fun outputs(context: Context): JSONArray {
        val devices = context.getSystemService(AudioManager::class.java).getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        return JSONArray(
            devices.flatMap { device: AudioDeviceInfo -> device.encodings.toList() }.mapNotNull { ENCODINGS[it] }.distinct(),
        )
    }

    private val VIDEO = mapOf(
        "video/avc" to "h264",
        "video/hevc" to "hevc",
        "video/x-vnd.on2.vp8" to "vp8",
        "video/x-vnd.on2.vp9" to "vp9",
        "video/av01" to "av1",
        "video/mpeg2" to "mpeg2",
        "video/mp4v-es" to "mpeg4",
    )
    private val AUDIO = mapOf(
        "audio/mp4a-latm" to "aac",
        "audio/mpeg" to "mp3",
        "audio/ac3" to "ac3",
        "audio/eac3" to "eac3",
        "audio/eac3-joc" to "eac3",
        "audio/vnd.dts" to "dts",
        "audio/vnd.dts.hd" to "dts",
        "audio/true-hd" to "truehd",
        "audio/opus" to "opus",
        "audio/vorbis" to "vorbis",
        "audio/flac" to "flac",
    )
    private val ENCODINGS = mapOf(
        AudioFormat.ENCODING_AC3 to "ac3",
        AudioFormat.ENCODING_E_AC3 to "eac3",
        AudioFormat.ENCODING_E_AC3_JOC to "eac3",
        AudioFormat.ENCODING_DTS to "dts",
        AudioFormat.ENCODING_DTS_HD to "dts",
        AudioFormat.ENCODING_DOLBY_TRUEHD to "truehd",
    )
}
