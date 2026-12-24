package household.salon.measure

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.SystemClock
import android.util.LruCache
import android.view.KeyEvent
import android.view.View
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.cos
import kotlin.math.sin
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/**
 * The same two screens in Compose: the same rows, sizes, words, pictures and paint as Salon's TV
 * layout (docs/05 §2, §3.2, §3.3), without anything Salon does behind them, and in Android's own font.
 * It shows native at its best.
 */
class NativeStage(private val activity: Activity, private val overVideo: Boolean) : Stage {
    override val name = "native"
    private val compose = ComposeView(activity)
    override val view: View get() = compose
    override var index = -1
        private set
    override var columns = 1
        private set
    override var onFocus: () -> Unit = {}

    private var screen by mutableStateOf<Content?>(null)
    private var ready = CompletableDeferred<Unit>()

    private class Content(val kind: String, val title: String, val categories: List<String>, val items: List<Item>)

    init {
        compose.isFocusableInTouchMode = true
        compose.setContent {
            screen?.let { content ->
                Screen(content.kind, content.title, content.categories, content.items, overVideo) { at ->
                    index = at
                    onFocus()
                    ready.complete(Unit)
                }
            }
        }
    }

    override suspend fun open(screen: String) {
        ready = CompletableDeferred()
        index = -1
        columns = if (screen == "list") 1 else 6
        compose.requestFocus()
        this.screen = withContext(Dispatchers.IO) {
            Content(
                screen,
                Catalogue.large(activity, screen).name,
                Catalogue.categories(activity, screen),
                Catalogue.items(activity, screen),
            )
        }
        ready.await()
    }

    override fun press(event: KeyEvent) {
        Pictures.held = event.action == KeyEvent.ACTION_DOWN && event.repeatCount > 0
        compose.dispatchKeyEvent(event)
    }

    override fun whenShown(done: (ready: Long, at: Long) -> Unit) {
        val ready = SystemClock.uptimeMillis()
        compose.whenDrawn { at -> done(ready, at) }
    }

    override fun close() {
        screen = null
        compose.disposeComposition()
        Pictures.clear()
    }
}

// The look's colours (packages/ui/src/styles/tokens.css).
private val Wall = Brush.verticalGradient(listOf(Color(0xFF230A30), Color(0xFF140720), Color(0xFF090411)))
private val Canvas0 = Color(0xFF07030D)
private val Surface1 = Color(0xFF2A0F3A)
private val Primary = Color(0xFFFFF3EC)
private val Secondary = Color(0xFFE9C3D6)
private val Ink = Color(0xFF2B0522)
private val InkSoft = Color(0xFF5C1840)
private val Linen = Color(0xFFFFF3EC)
private val Lamp = Color(0xFFFFC57D)
private val Plate = listOf(Color(0xFFC3B2F2), Color(0xFF8D78CC), Color(0xFF6A54AE))
private val Glow = arrayOf(
    0f to Color(0xB3FF4F86),
    0.5f to Color(0x6BFF4F86),
    0.75f to Color(0x1FFF4F86),
    1f to Color(0x00FF4F86),
)

/** TV pixels: Salon's TV layout is drawn on 1920 × 1080 and scaled to the screen's width. */
@Composable
private fun Int.tv(): Dp = (LocalConfiguration.current.screenWidthDp * this / 1920f).dp

@Composable
private fun Int.tvText(): TextUnit = with(LocalDensity.current) { tv().toSp() }

@Composable
private fun Words(
    text: String,
    size: Int,
    color: Color,
    modifier: Modifier = Modifier,
    bold: Boolean = false,
    align: TextAlign = TextAlign.Start,
) {
    BasicText(
        text = text,
        modifier = modifier,
        style = TextStyle(
            color = color,
            fontSize = size.tvText(),
            fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
            textAlign = align,
        ),
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

@Composable
private fun Screen(
    kind: String,
    title: String,
    categories: List<String>,
    items: List<Item>,
    overVideo: Boolean,
    focused: (Int) -> Unit,
) {
    var at by remember(kind) { mutableIntStateOf(0) }
    val ground = if (overVideo) Modifier.background(Color(0x8C080810)) else Modifier.background(Wall)
    Row(Modifier.fillMaxSize().then(ground).padding(start = 96.tv(), end = 96.tv(), top = 22.tv(), bottom = 54.tv())) {
        LazyColumn(Modifier.width(320.tv()).fillMaxHeight().padding(top = 16.tv()), userScrollEnabled = false) {
            items(categories.size) { row ->
                val chosen = categories[row] == title
                Box(Modifier.fillMaxWidth().height(64.tv())) {
                    val start = Modifier.align(Alignment.CenterStart)
                    if (chosen) Box(start.padding(start = 16.tv()).size(12.tv()).background(Lamp, CircleShape))
                    val words = start.padding(start = 40.tv(), end = 16.tv())
                    Words(categories[row], 24, if (chosen) Primary else Secondary, words, bold = chosen)
                }
            }
        }
        Spacer(Modifier.width(32.tv()))
        val told: (Int) -> Unit = {
            at = it
            focused(it)
        }
        if (kind == "list") {
            Column(Modifier.width(800.tv())) {
                Heading(title, "${items.size} chaînes")
                Channels(items, told)
            }
            Spacer(Modifier.width(32.tv()))
            Information(items[at])
        } else {
            Column(Modifier.weight(1f)) {
                Heading(title, "${items.size} films")
                Row(Modifier.height(40.tv()), verticalAlignment = Alignment.CenterVertically) {
                    Words(items[at].title, 24, Primary, bold = true)
                    Spacer(Modifier.width(16.tv()))
                    Words(items[at].year, 24, Secondary)
                }
                Films(items, told)
            }
        }
    }
}

@Composable
private fun Heading(title: String, count: String) {
    Row(Modifier.height(76.tv()).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Words(title, 32, Primary, Modifier.weight(1f, fill = false), bold = true)
        Words(" · $count", 32, Secondary)
    }
}

@Composable
private fun Channels(items: List<Item>, focused: (Int) -> Unit) {
    val first = remember { FocusRequester() }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 16.tv())) {
        items(items.size, key = { it }) { row -> Channel(items[row], if (row == 0) Modifier.focusRequester(first) else Modifier) { focused(row) } }
    }
    LaunchedEffect(Unit) { first.requestFocus() }
}

@Composable
private fun Channel(item: Item, start: Modifier, focused: () -> Unit) {
    var here by remember { mutableStateOf(false) }
    val radius = 24.tv()
    Row(Modifier.fillMaxWidth().height(88.tv()).zIndex(if (here) 1f else 0f).padding(vertical = 4.tv()), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier
                .width(724.tv())
                .fillMaxHeight()
                .ring(here, Lamp, 4.tv(), 7.tv(), radius)
                .clip(RoundedCornerShape(radius))
                .background(if (here) Linen else Surface1)
                .then(start)
                .onFocusChanged {
                    here = it.isFocused
                    if (it.isFocused) focused()
                }
                .focusable()
                .padding(horizontal = 16.tv()),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Words(item.number.toString(), 24, if (here) InkSoft else Secondary, Modifier.width(64.tv()), align = TextAlign.End)
            Spacer(Modifier.width(16.tv()))
            Art(item, 96, 54, ContentScale.Fit, Modifier.size(96.tv(), 54.tv()), 14.tv())
            Spacer(Modifier.width(16.tv()))
            Words(item.title, 24, if (here) Ink else Primary)
        }
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) { Star() }
    }
}

/** A frame of light outside the element, a dark gap between them (docs/05 §2.8). */
private fun Modifier.ring(shown: Boolean, color: Color, width: Dp, gap: Dp, radius: Dp): Modifier = drawBehind {
    if (!shown) return@drawBehind
    fun frame(paint: Color, from: Float, thick: Float) {
        val out = from + thick / 2
        val around = Size(size.width + 2 * out, size.height + 2 * out)
        drawRoundRect(paint, Offset(-out, -out), around, CornerRadius(radius.toPx() + out), Stroke(thick))
    }
    frame(Canvas0, 0f, gap.toPx())
    frame(color, gap.toPx(), width.toPx())
}

/** The lamp's halo behind a focused picture: 1.7 times its width, 2.2 times its height. */
private fun Modifier.halo(shown: Boolean): Modifier = drawBehind {
    if (!shown) return@drawBehind
    val reach = size.width * 0.85f
    scale(1f, size.height * 1.1f / reach) {
        drawCircle(Brush.radialGradient(*Glow, center = center, radius = reach), reach)
    }
}

@Composable
private fun Star() {
    Canvas(Modifier.size(28.tv())) {
        val path = Path()
        for (corner in 0 until 10) {
            val far = if (corner % 2 == 0) size.width / 2 else size.width / 4.6f
            val angle = Math.PI / 5 * corner - Math.PI / 2
            val x = center.x + far * cos(angle).toFloat()
            val y = center.y + far * sin(angle).toFloat()
            if (corner == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
        drawPath(path, Primary, style = Stroke(size.width / 10))
    }
}

/** The information column: its large logo changes at every move, as in Salon. */
@Composable
private fun Information(item: Item) {
    Column(
        Modifier.width(544.tv()).clip(RoundedCornerShape(40.tv())).background(Surface1).padding(32.tv()),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Art(item, 320, 180, ContentScale.Fit, Modifier.size(320.tv(), 180.tv()), 24.tv())
        Spacer(Modifier.height(32.tv()))
        Row(Modifier.fillMaxWidth()) {
            Words(item.number.toString(), 32, Secondary, bold = true)
            Spacer(Modifier.width(16.tv()))
            Words(item.title, 32, Primary, bold = true)
        }
        Spacer(Modifier.height(24.tv()))
        Words("Appuyez sur OK pour regarder", 24, Secondary, Modifier.fillMaxWidth())
    }
}

/**
 * The wall moves by index and jumps to its row, as Salon's own focus does (docs/05 §5.3, rules 2, 4
 * and 5). With Compose's focus search a held arrow lost a third of its rows: the next one was looked
 * for while the grid was still sliding to the one before.
 */
@Composable
private fun Films(items: List<Item>, focused: (Int) -> Unit) {
    val first = remember { FocusRequester() }
    val grid = rememberLazyGridState()
    var at by remember { mutableIntStateOf(0) }
    val lead = with(LocalDensity.current) { 93.tv().roundToPx() }
    val move = Modifier.onKeyEvent { event ->
        val step = when (event.key) {
            Key.DirectionDown -> FILMS
            Key.DirectionUp -> -FILMS
            Key.DirectionLeft -> if (at % FILMS == 0) 0 else -1
            Key.DirectionRight -> if (at % FILMS == FILMS - 1) 0 else 1
            else -> return@onKeyEvent false
        }
        if (event.type == KeyEventType.KeyDown && step != 0 && at + step in items.indices) {
            at += step
            val row = at / FILMS
            // The focused row under the foot of the one before; the first two don't scroll.
            if (row < 2) grid.requestScrollToItem(0) else grid.requestScrollToItem(row * FILMS, -lead)
            focused(at)
        }
        true
    }
    Box(Modifier.fillMaxSize().then(move).focusRequester(first).onFocusChanged { if (it.isFocused) focused(at) }.focusable()) {
        LazyVerticalGrid(
            columns = GridCells.Fixed(FILMS),
            state = grid,
            contentPadding = PaddingValues(16.tv()),
            horizontalArrangement = Arrangement.spacedBy(24.tv()),
            verticalArrangement = Arrangement.spacedBy(24.tv()),
            userScrollEnabled = false,
        ) {
            items(items.size, key = { it }) { index ->
                val here by remember { derivedStateOf { at == index } }
                Film(items[index], here)
            }
        }
    }
    LaunchedEffect(Unit) { first.requestFocus() }
}

private const val FILMS = 6

@Composable
private fun Film(item: Item, here: Boolean) {
    Column(Modifier.zIndex(if (here) 1f else 0f).scale(if (here) 1.08f else 1f)) {
        Box(Modifier.halo(here).ring(here, Linen, 7.tv(), 7.tv(), 20.tv())) {
            Art(item, 206, 310, ContentScale.Crop, Modifier.fillMaxWidth().aspectRatio(2f / 3f), 20.tv())
        }
        Row(Modifier.height(36.tv()), verticalAlignment = Alignment.CenterVertically) {
            Words(item.title, 20, Primary, Modifier.weight(1f, fill = false))
            Spacer(Modifier.width(8.tv()))
            Words(item.year, 20, Secondary)
        }
    }
}

/** A picture over its initials, as Salon's Artwork: the tile shows until the picture is decoded. */
@Composable
private fun Art(item: Item, width: Int, height: Int, scale: ContentScale, modifier: Modifier, radius: Dp) {
    val target = with(LocalDensity.current) { width.tv().roundToPx() to height.tv().roundToPx() }
    var picture by remember(item) { mutableStateOf(item.picture?.let { Pictures.ready(it, target.first) }) }
    if (picture == null && item.picture != null) {
        LaunchedEffect(item) { picture = Pictures.load(item.picture, target.first, target.second) }
    }
    val plate = scale == ContentScale.Fit
    Box(
        modifier.clip(RoundedCornerShape(radius)).then(if (plate) Modifier.plate() else Modifier.background(Surface1)),
        contentAlignment = Alignment.Center,
    ) {
        val shown = picture
        if (shown == null) {
            val initials = item.title.split(' ').take(2).joinToString("") { it.take(1) }.uppercase()
            Words(initials, 32, if (plate) Ink else Primary, bold = true)
        } else {
            val margin = if (plate) Modifier.padding((width * 8 / 100).tv()) else Modifier
            Image(shown, contentDescription = null, contentScale = scale, modifier = Modifier.fillMaxSize().then(margin))
        }
    }
}

/** The plate behind a channel's logo: a middle tone with a light along its top. */
private fun Modifier.plate(): Modifier = drawBehind {
    drawRect(Brush.linearGradient(Plate, Offset(size.width * 0.25f, 0f), Offset(size.width * 0.75f, size.height)))
    val reach = size.width * 0.8f
    scale(1f, size.height * 0.6f / reach, Offset(size.width * 0.22f, 0f)) {
        val light = Brush.radialGradient(listOf(Color(0x52FFFFFF), Color(0x00FFFFFF)), Offset(size.width * 0.22f, 0f), reach)
        drawCircle(light, reach, Offset(size.width * 0.22f, 0f))
    }
}

/** Fetch, decode at the size shown, keep the last ones: what a picture library does, in small. */
private object Pictures {
    private val workers = Executors.newFixedThreadPool(4).asCoroutineDispatcher()
    private val kept = object : LruCache<String, ImageBitmap>(24 * 1024) {
        override fun sizeOf(key: String, value: ImageBitmap) = value.width * value.height * 4 / 1024
    }

    /** An arrow is held: no picture is asked for until it is let go (docs/05 §5.3, rule 5). */
    @Volatile
    var held = false

    fun ready(address: String, width: Int): ImageBitmap? = kept.get("$address $width")

    fun clear() = kept.evictAll()

    suspend fun load(address: String, width: Int, height: Int): ImageBitmap? {
        // A picture that scrolls away at once isn't asked for.
        delay(60)
        while (held) delay(50)
        return withContext(workers) {
            val bytes = try {
                val connection = URL(address).openConnection() as HttpURLConnection
                connection.inputStream.use { it.readBytes() }
            } catch (_: IOException) {
                return@withContext null
            }
            val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
            var sample = 1
            while (options.outWidth / (sample * 2) >= width && options.outHeight / (sample * 2) >= height) sample *= 2
            options.inJustDecodeBounds = false
            options.inSampleSize = sample
            val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return@withContext null
            // Half the size at a time only: what is left over would go to the GPU, and stay there.
            val shown = if (decoded.width * 4 > width * 5) {
                Bitmap.createScaledBitmap(decoded, width, decoded.height * width / decoded.width, true)
            } else {
                decoded
            }
            shown.asImageBitmap().also { kept.put("$address $width", it) }
        }
    }
}
