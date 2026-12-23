package household.salon.measure

import android.content.Context
import android.os.SystemClock
import android.view.SurfaceView
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DecoderCounters
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/** What the decoder says it dropped and showed. It can't see a frame the compositor skipped. */
class Counters(val dropped: Int, val shown: Int, val skipped: Int) {
    operator fun plus(more: DecoderCounters): Counters {
        more.ensureUpdated()
        return Counters(
            dropped + more.droppedBufferCount,
            shown + more.renderedOutputBufferCount,
            skipped + more.skippedOutputBufferCount,
        )
    }
}

/** Android's own player on its own layer, under the page or under Compose (ADR-0021 §1, §4). */
@OptIn(UnstableApi::class)
class Picture(context: Context, private val surface: SurfaceView, private val report: Report) {
    private var firstFrame: CompletableDeferred<Long>? = null
    private var errors = 0

    /** What the decoders that are gone had counted: a figure goes on across an error. */
    private var past = Counters(0, 0, 0)
    private val player = ExoPlayer.Builder(context)
        .setLoadControl(DefaultLoadControl.Builder().setTargetBufferBytes(32 shl 20).build())
        .setUsePlatformDiagnostics(false)
        .build()
    private val again = Runnable { if (player.playerError != null) wake() }

    init {
        // The sound is decoded and played at volume 0: the TV works as in real use, and is silent.
        player.volume = 0f
        player.repeatMode = Player.REPEAT_MODE_ONE
        player.setVideoSurfaceView(surface)
        player.addListener(object : Player.Listener {
            override fun onRenderedFirstFrame() {
                firstFrame?.complete(SystemClock.uptimeMillis())
            }

            override fun onPlayerError(error: PlaybackException) {
                report.line("player-error", "code" to error.errorCodeName)
                // The film goes on, as a real app must make it: a player that stays stopped would
                // drop no frame at all for the rest of the 2 hours.
                errors += 1
                if (errors <= 20) surface.postDelayed(again, 1_000)
            }
        })
        player.addAnalyticsListener(object : AnalyticsListener {
            override fun onVideoDisabled(time: AnalyticsListener.EventTime, counters: DecoderCounters) {
                past += counters
            }
        })
    }

    /** Opens an address of the mock and gives the time to its first picture, or null after 20 s. */
    suspend fun open(path: String): Long? {
        val from = SystemClock.uptimeMillis()
        val shown = CompletableDeferred<Long>()
        firstFrame = shown
        player.stop()
        player.setMediaItem(MediaItem.fromUri("${MockServer.ORIGIN}/$path"))
        player.prepare()
        player.play()
        return withTimeoutOrNull(20_000) { shown.await() }?.minus(from)
    }

    fun counters(): Counters = player.videoDecoderCounters?.let { past + it } ?: past

    fun format(): String = player.videoFormat?.let { "${it.width}x${it.height} ${it.sampleMimeType}" }.orEmpty()

    fun decoder(): String = player.videoFormat?.codecs.orEmpty()

    /** Hidden: the decoder and the connection are given back, as the real app will do (US-47). */
    fun rest() = player.stop()

    fun wake() {
        player.prepare()
        player.play()
    }

    fun close() {
        surface.removeCallbacks(again)
        player.release()
    }
}
