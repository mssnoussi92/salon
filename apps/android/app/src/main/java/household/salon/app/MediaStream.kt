package household.salon.app

import android.app.ActivityManager
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.Log
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES
import org.json.JSONObject

/**
 * One load, in Android's own player (ADR-0021 §4). A new player for each: nothing of the load before
 * it can speak, and a decoder that failed is never used again. [PlayerLock] opens and closes it.
 */
internal class MediaStream(
    context: Context,
    private val load: Load,
    private val stage: Stage,
    private val sound: Sound,
    userAgent: () -> String,
    private val keepScreenOn: (Boolean) -> Unit,
    private val to: Stream.Listener,
) : Stream, Player.Listener {
    private val main = Handler(Looper.getMainLooper())
    private val isPlaylist = load.container == "m3u8"
    private val wire = Wire(load.address, endless = load.live && !isPlaylist, userAgent)
    private val player: ExoPlayer = ExoPlayer.Builder(context.applicationContext)
        .setLoadControl(DefaultLoadControl.Builder().setTargetBufferBytes(bufferBytes(context)).build())
        // The sound is asked for by [Sound], for all players together, and so are headphones pulled out.
        .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), false)
        // The screen is kept on instead; the manifest doesn't ask for the permission this takes.
        .setWakeMode(C.WAKE_MODE_NONE)
        .setUsePlatformDiagnostics(false)
        .build()

    private var closed = false

    /** The first picture, or the first sound, is there. */
    private var started = false
    private var isOver = false
    private var mood = ""
    private var tracks = ""
    private val period = Timeline.Period()
    private var awake = false
    private val clock = object : Runnable {
        override fun run() {
            tellTime()
            main.postDelayed(this, TIME_EVERY_MS)
        }
    }

    /**
     * When Android's own service for decoders falls as one starts, Media3's thread waits for it for good,
     * and nothing is said. So a [Silence] is an error, and the page asks again.
     */
    private val firstPicture = object : Runnable {
        private val itsThread = Handler(player.playbackLooper)
        private var answers = true
        private val silence = Silence(LOOK_EVERY_MS)

        override fun run() {
            if (closed || started) return
            // All but the first is told by that thread: one that hangs tells nothing new.
            val isSilent = silence.look(
                isWanted = player.playWhenReady,
                answers = answers,
                isFed = player.totalBufferedDuration >= FED_MS || player.playbackState == Player.STATE_ENDED,
                isBuffering = player.playbackState == Player.STATE_BUFFERING,
                skipped = player.videoDecoderCounters?.run {
                    ensureUpdated()
                    skippedOutputBufferCount
                } ?: 0,
            )
            if (isSilent) {
                to.failed(Failure("timeout", code = PlaybackException.ERROR_CODE_TIMEOUT))
                return
            }
            if (answers) {
                answers = false
                itsThread.post { main.post { answers = true } }
            }
            main.postDelayed(this, LOOK_EVERY_MS)
        }
    }

    init {
        stage.dim()
        mute(load.muted)
        player.addListener(this)
        player.setVideoSurfaceView(stage.surface)
        // Subtitles come when the page asks for them.
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
        player.setMediaSource(source(), if (load.live) C.TIME_UNSET else (load.startAtSec * 1000).toLong())
        player.prepare()
        sound.open { if (!closed) player.playWhenReady = it }
        main.postDelayed(firstPicture, LOOK_EVERY_MS)
    }

    private fun source(): MediaSource {
        val item = MediaItem.fromUri(Uri.parse("${Wire.SCHEME}://load/${load.seq}"))
        // Many channels never send the kind of picture that a strict reader waits for.
        return if (isPlaylist) {
            HlsMediaSource.Factory(wire)
                .setExtractorFactory(DefaultHlsExtractorFactory(FLAG_ALLOW_NON_IDR_KEYFRAMES, /* exposeCea608WhenMissingDeclarations = */ false))
                .setLoadErrorHandlingPolicy(Patience())
                .createMediaSource(item)
        } else {
            ProgressiveMediaSource.Factory(wire, DefaultExtractorsFactory().setTsExtractorFlags(FLAG_ALLOW_NON_IDR_KEYFRAMES))
                .setLoadErrorHandlingPolicy(Patience())
                .createMediaSource(item)
        }
    }

    /**
     * A connection that breaks is taken up again: at once, then after 1 s and 2 s, and Media3 counts
     * anew when a try has brought something. Not before anything has come, nor when the provider says
     * no: the page knows the account, and what to do.
     */
    private inner class Patience : DefaultLoadErrorHandlingPolicy(3) {
        override fun getRetryDelayMsFor(loadErrorInfo: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
            val status = (loadErrorInfo.exception as? InvalidResponseCodeException)?.responseCode
            // A piece of a live playlist may be gone: the next one isn't.
            val isNo = status in 400..499 && status != 404 && status != 410
            return if (!wire.answered || isNo) C.TIME_UNSET else super.getRetryDelayMsFor(loadErrorInfo)
        }
    }

    override fun play() = sound.play()
    override fun pause() = sound.pause()

    override fun seek(sec: Double) {
        if (!load.live) player.seekTo((sec * 1000).toLong())
    }

    override fun mute(on: Boolean) {
        player.volume = if (on) 0f else 1f
    }

    override fun selectAudio(track: String) {
        val group = trackNamed(player.currentTracks, C.TRACK_TYPE_AUDIO, track) ?: return
        choose(C.TRACK_TYPE_AUDIO, group)
    }

    override fun selectText(track: String?) {
        choose(C.TRACK_TYPE_TEXT, track?.let { trackNamed(player.currentTracks, C.TRACK_TYPE_TEXT, it) ?: return })
    }

    private fun choose(type: Int, group: Tracks.Group?) {
        val choice = player.trackSelectionParameters.buildUpon().clearOverridesOfType(type).setTrackTypeDisabled(type, group == null)
        if (group != null) choice.addOverride(TrackSelectionOverride(group.mediaTrackGroup, (0 until group.length).toList()))
        player.trackSelectionParameters = choice.build()
    }

    override fun close(closed: () -> Unit) {
        this.closed = true
        player.removeListener(this)
        main.removeCallbacks(clock)
        main.removeCallbacks(firstPicture)
        wake(false)
        stage.leave()
        player.stop()
        wire.cut {
            main.post {
                // It waits for the decoder to be given back: the next film may need the only one. Half a
                // second at most, then it says so: one that hangs keeps its thread and its surface, and
                // nobody uses them again.
                player.addListener(
                    object : Player.Listener {
                        override fun onPlayerError(error: PlaybackException) = stage.renew()
                    },
                )
                player.release()
                closed()
            }
        }
    }

    override fun onTracksChanged(tracks: Tracks) {
        if (closed || tracks.isEmpty) return
        if (isPictureLost(tracks)) {
            to.failed(Failure("decode", code = PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED, soundAlone = true))
            return
        }
        val now = tracksOf(tracks)
        if (now.toString() == this.tracks) return
        this.tracks = now.toString()
        to.say("player.tracks", now)
    }

    override fun onVideoSizeChanged(videoSize: VideoSize) =
        stage.picture(videoSize.width, videoSize.height, videoSize.pixelWidthHeightRatio)

    override fun onCues(cueGroup: CueGroup) = stage.say(cueGroup.cues)

    override fun onRenderedFirstFrame() {
        if (closed) return
        stage.light()
        start()
    }

    override fun onPlayerError(error: PlaybackException) = to.failed(failureOf(error, load.container))

    override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
        if (reason == Player.DISCONTINUITY_REASON_SEEK) tellTime()
    }

    /** After the others, once for all that changed together. */
    override fun onEvents(player: Player, events: Player.Events) {
        if (closed || player.playbackState == Player.STATE_IDLE) return
        // No first picture will come from a stream that has none.
        if (player.playbackState == Player.STATE_READY && !player.currentTracks.isTypeSelected(C.TRACK_TYPE_VIDEO)) start()
        val isOver = player.playbackState == Player.STATE_ENDED
        wake(player.playWhenReady && !isOver)
        tellMood()
        if (isOver == this.isOver) return
        this.isOver = isOver
        if (isOver) sound.ended() else sound.goOn()
    }

    private fun start() {
        if (started) return
        started = true
        to.say("player.firstFrame")
    }

    /** While it plays, or tries to. A radio too: its screen is the only way to stop it. */
    private fun wake(on: Boolean) {
        if (on == awake) return
        awake = on
        keepScreenOn(on)
    }

    private fun tellMood() {
        val now = when {
            player.playbackState == Player.STATE_ENDED -> "player.ended"
            !player.playWhenReady || player.playbackSuppressionReason != Player.PLAYBACK_SUPPRESSION_REASON_NONE -> "player.paused"
            player.playbackState == Player.STATE_BUFFERING -> "player.stalled"
            else -> "player.playing"
        }
        if (!started || now == mood) return
        mood = now
        to.say(now)
        main.removeCallbacks(clock)
        if (now == "player.playing") clock.run() else if (now == "player.paused") tellTime()
    }

    private fun tellTime() {
        if (closed || !started || player.currentTimeline.isEmpty) return
        val time = JSONObject()
        if (load.live) {
            // The window of a live playlist moves on, and the place in it stands still: count from its start.
            val moved = player.currentTimeline.getPeriod(player.currentPeriodIndex, period).positionInWindowMs
            time.put("sec", seconds(player.currentPosition - moved))
        } else {
            val at = player.currentPosition
            time.put("sec", seconds(at))
            player.duration.takeIf { it != C.TIME_UNSET }?.let { time.put("durationSec", seconds(it)) }
            time.put("buffered", JSONObject().put("fromSec", seconds(at)).put("toSec", seconds(maxOf(at, player.bufferedPosition))))
        }
        to.say("player.time", time)
    }

    private fun seconds(ms: Long) = ms.coerceAtLeast(0) / 1000.0

    companion object {
        private const val TIME_EVERY_MS = 500L

        /** More than Media3 waits for before it starts. */
        private const val FED_MS = 2500L
        private const val LOOK_EVERY_MS = 500L

        init {
            // Before the first player: its lines tell the device, and an error's whole story.
            Log.setLogLevel(Log.LOG_LEVEL_OFF)
        }

        /** ADR-0021 §4: 32 MB on the TV to start with. About 10 s of the heaviest 4K film. */
        private fun bufferBytes(context: Context): Int {
            val isSmall = Facts.isTv(context) || context.getSystemService(ActivityManager::class.java).isLowRamDevice
            return (if (isSmall) 32 else 64) * 1024 * 1024
        }
    }
}
