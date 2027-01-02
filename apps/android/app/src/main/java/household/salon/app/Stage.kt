package household.salon.app

import android.content.Context
import android.graphics.Color
import android.graphics.Rect
import android.view.Gravity
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import androidx.media3.common.text.Cue
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import kotlin.math.roundToInt

/** `player.layout`. Lengths in the window's pixels. */
internal data class Place(
    /** Null: the whole window. */
    val rect: Rect? = null,
    val crop: Boolean = false,
    /** From the rectangle's bottom to the last line of the subtitles; null before the page says it. */
    val lift: Int? = null,
    /** In percent of the usual size. */
    val size: Int = 100,
)

/**
 * The film's place, under the page (ADR-0021 §1): its picture on a layer of its own, then its
 * subtitles, which the app draws. The page is see-through where it wants the film to be seen.
 */
internal class Stage(context: Context) : FrameLayout(context) {
    var surface = SurfaceView(context)
        private set

    /** Black until the first picture, and after the last: the surface keeps what it showed. */
    private val cover = View(context)
    private val subtitles = SubtitleView(context)
    private val hide = Runnable { visibility = GONE }
    private var place = Place()

    /** The picture's width for a height of 1; 0 until it is known. */
    private var ratio = 0f

    /** The words on the screen, for the tests. */
    var words = ""
        private set

    init {
        setBackgroundColor(Color.BLACK)
        cover.setBackgroundColor(Color.BLACK)
        // A file's own sizes would win over the person's choice.
        subtitles.setApplyEmbeddedFontSizes(false)
        // As on the web (player.module.css, `::cue`): light words on a band of the night, no edge. The
        // letters are the device's: Android reads no woff2, which is what the page's are.
        subtitles.setStyle(
            CaptionStyleCompat(
                context.getColor(R.color.words),
                context.getColor(R.color.band),
                Color.TRANSPARENT,
                CaptionStyleCompat.EDGE_TYPE_NONE,
                Color.TRANSPARENT,
                null,
            ),
        )
        addView(surface, LayoutParams(MATCH_PARENT, MATCH_PARENT, Gravity.CENTER))
        addView(cover, LayoutParams(MATCH_PARENT, MATCH_PARENT))
        addView(subtitles, LayoutParams(MATCH_PARENT, MATCH_PARENT))
        layoutParams = LayoutParams(MATCH_PARENT, MATCH_PARENT)
        visibility = GONE
    }

    fun arrange(now: Place) {
        place = now
        val rect = now.rect
        // Left, not start: the page counts from the left in Arabic too.
        layoutParams = if (rect == null) {
            LayoutParams(MATCH_PARENT, MATCH_PARENT)
        } else {
            LayoutParams(rect.width(), rect.height(), Gravity.LEFT or Gravity.TOP).apply {
                leftMargin = rect.left
                topMargin = rect.top
            }
        }
        surface.requestLayout()
    }

    /** A stream opens: the stage is there, and dark. */
    fun dim() {
        removeCallbacks(hide)
        visibility = VISIBLE
        cover.visibility = VISIBLE
        ratio = 0f
        say(emptyList())
    }

    fun light() {
        cover.visibility = GONE
    }

    /** Nothing plays any more. A visible surface costs the lists some frames; a zap needs it again at once. */
    fun leave() {
        dim()
        postDelayed(hide, HIDE_AFTER_MS)
    }

    /** A decoder that hangs holds the surface, and no other one may draw on it. */
    fun renew() {
        val old = surface
        surface = SurfaceView(context)
        removeView(old)
        addView(surface, 0, old.layoutParams)
    }

    fun picture(width: Int, height: Int, pixelRatio: Float) {
        ratio = if (width > 0 && height > 0) width * pixelRatio / height else 0f
        surface.requestLayout()
    }

    fun say(cues: List<Cue>) {
        words = cues.mapNotNull { it.text }.joinToString("\n")
        subtitles.setCues(cues)
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val height = MeasureSpec.getSize(heightMeasureSpec)
        val (w, h) = fitted(MeasureSpec.getSize(widthMeasureSpec), height, ratio, place.crop)
        surface.layoutParams.width = w
        surface.layoutParams.height = h
        subtitles.setFractionalTextSize(letters(MeasureSpec.getSize(widthMeasureSpec), height) * place.size / 100)
        val lift = place.lift
        subtitles.setBottomPaddingFraction(
            if (lift == null || height == 0) SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION else (lift.toFloat() / height).coerceAtMost(1f),
        )
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    companion object {
        private const val HIDE_AFTER_MS = 2000L

        /**
         * The letters' usual size, as a share of the box's height: that of a 16:9 picture in the box,
         * whatever the film's own shape. A Fold's whole window is far higher than its picture.
         */
        fun letters(width: Int, height: Int): Float {
            val usual = SubtitleView.DEFAULT_TEXT_SIZE_FRACTION
            return if (width * 9 >= height * 16) usual else usual * width * 9 / 16 / height
        }

        /** The picture's size in a box: all of it, or [crop]ped to fill the box. */
        fun fitted(width: Int, height: Int, ratio: Float, crop: Boolean): Pair<Int, Int> {
            if (ratio <= 0 || width == 0 || height == 0) return width to height
            val wider = ratio > width.toFloat() / height
            return if (wider == crop) (height * ratio).roundToInt() to height else width to (width / ratio).roundToInt()
        }
    }
}
