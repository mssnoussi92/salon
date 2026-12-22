package household.salon.measure

import android.app.ActivityManager
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.MediaCodecList
import android.os.Build
import androidx.annotation.OptIn
import androidx.core.content.getSystemService
import androidx.media3.common.AudioAttributes
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.AudioCapabilities
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject

/**
 * Row 9: what this screen can do. No maker, model or serial number: the figures may be published,
 * the device's identity never is.
 */
object Facts {
    private val VIDEO = mapOf(
        "H.264" to "video/avc",
        "HEVC" to "video/hevc",
        "VP9" to "video/x-vnd.on2.vp9",
        "AV1" to "video/av01",
        "MPEG-2" to "video/mpeg2",
        "MPEG-4" to "video/mp4v-es",
        "VC-1" to "video/wvc1",
    )
    private val SOUND = mapOf(
        "AAC" to "audio/mp4a-latm",
        "MP3" to "audio/mpeg",
        "MP2" to "audio/mpeg-L2",
        "AC-3" to "audio/ac3",
        "E-AC-3" to "audio/eac3",
        "E-AC-3 JOC" to "audio/eac3-joc",
        "AC-4" to "audio/ac4",
        "TrueHD" to "audio/true-hd",
        "DTS" to "audio/vnd.dts",
        "DTS-HD" to "audio/vnd.dts.hd",
        "Opus" to "audio/opus",
        "FLAC" to "audio/flac",
    )
    private val PASSED_ON = mapOf(
        "AC-3" to AudioFormat.ENCODING_AC3,
        "E-AC-3" to AudioFormat.ENCODING_E_AC3,
        "DTS" to AudioFormat.ENCODING_DTS,
    )

    fun write(activity: MeasureActivity, report: Report) {
        report.line("android", "sdk" to Build.VERSION.SDK_INT, "release" to Build.VERSION.RELEASE)
        val web = WebViewCompat.getCurrentWebViewPackage(activity)
        val separate = if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROCESS)) {
            WebViewCompat.isMultiProcessEnabled()
        } else {
            null
        }
        report.line("webview", "version" to web?.versionName, "separateProcess" to separate)
        val manager = requireNotNull(activity.getSystemService<ActivityManager>())
        val memory = ActivityManager.MemoryInfo().also(manager::getMemoryInfo)
        report.line(
            "memory",
            "totalMb" to memory.totalMem / MB,
            "freeMb" to memory.availMem / MB,
            "lowRam" to manager.isLowRamDevice,
            "heapMb" to manager.memoryClass,
        )
        screen(activity, report)
        decoders(report)
        sound(activity, report)
    }

    @Suppress("DEPRECATION")
    private fun screen(activity: MeasureActivity, report: Report) {
        val display = activity.windowManager.defaultDisplay
        val modes = JSONArray()
        for (mode in display.supportedModes) {
            modes.put("${mode.physicalWidth}x${mode.physicalHeight}@${"%.2f".format(java.util.Locale.ROOT, mode.refreshRate)}")
        }
        val now = display.mode
        report.line(
            "screen",
            "now" to "${now.physicalWidth}x${now.physicalHeight}@${now.refreshRate}",
            "modes" to modes,
            "widthDp" to activity.resources.configuration.screenWidthDp,
            "density" to activity.resources.displayMetrics.density,
            "hdr" to JSONArray(display.hdrCapabilities?.supportedHdrTypes?.toList().orEmpty()),
        )
    }

    /** Every kind is written, with an empty list when the device has no decoder for it. */
    private fun decoders(report: Report) {
        val all = MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos.filter { !it.isEncoder }
        for ((group, kinds) in listOf("video" to VIDEO, "sound" to SOUND)) {
            for ((name, type) in kinds) {
                val found = JSONArray()
                for (codec in all) {
                    if (codec.supportedTypes.none { it.equals(type, ignoreCase = true) }) continue
                    val able = codec.getCapabilitiesForType(type)
                    val json = JSONObject().put("name", codec.name).put("instances", able.maxSupportedInstances)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) json.put("hardware", codec.isHardwareAccelerated)
                    able.videoCapabilities?.let {
                        json.put("1080p50", it.areSizeAndRateSupported(1920, 1080, 50.0))
                        json.put("2160p50", it.isSizeSupported(3840, 2160) && it.areSizeAndRateSupported(3840, 2160, 50.0))
                    }
                    able.audioCapabilities?.let { json.put("channels", it.maxInputChannelCount) }
                    found.put(json)
                }
                report.line("decoder", "group" to group, "kind" to name, "found" to found)
            }
        }
    }

    /** What the built-in speaker, or whatever is plugged in, takes without decoding. */
    @OptIn(UnstableApi::class)
    private fun sound(context: Context, report: Report) {
        val manager = requireNotNull(context.getSystemService<AudioManager>())
        for (device in manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            report.line(
                "output",
                "type" to device.type,
                "encodings" to JSONArray(device.encodings.toList()),
                "channels" to JSONArray(device.channelCounts.toList()),
            )
        }
        // What Android's player decides on: does this sound leave undecoded, for want of a decoder?
        val player = AudioCapabilities.getCapabilities(context, AudioAttributes.DEFAULT, null)
        for ((name, encoding) in PASSED_ON) {
            report.line("passed-on", "kind" to name, "supported" to player.supportsEncoding(encoding))
        }
    }

    private const val MB = 1024 * 1024L
}
