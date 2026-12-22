package household.salon.measure

import android.app.Activity
import android.graphics.BitmapFactory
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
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
 * The same two screens in Compose: the same rows, sizes, words and pictures as Salon's TV layout
 * (docs/05 §3.2, §3.3), without anything Salon does behind them. It shows native at its best.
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
        compose.dispatchKeyEvent(event)
    }

    override fun whenShown(done: (Long) -> Unit) = compose.whenDrawn(done)

    override fun close() {
        screen = null
        compose.disposeComposition()
        Pictures.clear()
    }
}

private val Canvas0 = Color(0xFF0B0E14)
private val Surface1 = Color(0xFF141923)
private val Primary = Color(0xFFF3F5F9)
private val Secondary = Color(0xFFB7BFCD)
private val Accent = Color(0xFF5B9DFF)
private val Tiles = listOf(Color(0xFF5B3A7A), Color(0xFF2E6B5E), Color(0xFF7A3344), Color(0xFF2F4A7A))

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
    val ground = if (overVideo) Color(0x8C080810) else Canvas0
    Row(Modifier.fillMaxSize().background(ground).padding(start = 96.tv(), end = 96.tv(), top = 22.tv(), bottom = 54.tv())) {
        LazyColumn(Modifier.width(320.tv()).fillMaxHeight().padding(top = 16.tv()), userScrollEnabled = false) {
            items(categories.size) { row ->
                val chosen = categories[row] == title
                Box(Modifier.fillMaxWidth().height(64.tv()).clip(RoundedCornerShape(12.tv())).background(Surface1)) {
                    if (chosen) Box(Modifier.align(Alignment.CenterStart).padding(start = 8.tv()).size(4.tv(), 48.tv()).background(Accent))
                    Words(categories[row], 24, Primary, Modifier.align(Alignment.CenterStart).padding(horizontal = 24.tv()), bold = chosen)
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
    val gap = 4.tv()
    val radius = 12.tv()
    Row(Modifier.fillMaxWidth().height(88.tv()), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier
                .width(724.tv())
                .fillMaxHeight()
                .ring(here, gap, radius)
                .clip(RoundedCornerShape(radius))
                .background(if (here) Color.White else Surface1)
                .then(start)
                .onFocusChanged {
                    here = it.isFocused
                    if (it.isFocused) focused()
                }
                .focusable()
                .padding(horizontal = 16.tv()),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Words(item.number.toString(), 24, if (here) Canvas0 else Secondary, Modifier.width(64.tv()), align = TextAlign.End)
            Spacer(Modifier.width(16.tv()))
            Art(item, 96, 54, ContentScale.Fit, Modifier.size(96.tv(), 54.tv()))
            Spacer(Modifier.width(16.tv()))
            Words(item.title, 24, if (here) Canvas0 else Primary)
        }
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) { Star() }
    }
}

/** White ring outside the element, a dark gap between them (docs/05 §2.8). */
private fun Modifier.ring(shown: Boolean, gap: Dp, radius: Dp): Modifier = drawBehind {
    if (!shown) return@drawBehind
    val out = gap.toPx()
    val round = CornerRadius(radius.toPx() + out)
    drawRoundRect(Color.White, Offset(-out, -out), Size(size.width + 2 * out, size.height + 2 * out), round, Stroke(out))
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
        Modifier.width(544.tv()).clip(RoundedCornerShape(16.tv())).background(Surface1).padding(32.tv()),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Art(item, 320, 180, ContentScale.Fit, Modifier.size(320.tv(), 180.tv()))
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

@Composable
private fun Films(items: List<Item>, focused: (Int) -> Unit) {
    val first = remember { FocusRequester() }
    LazyVerticalGrid(
        columns = GridCells.Fixed(6),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.tv()),
        horizontalArrangement = Arrangement.spacedBy(24.tv()),
        verticalArrangement = Arrangement.spacedBy(24.tv()),
    ) {
        items(items.size, key = { it }) { at -> Film(items[at], if (at == 0) Modifier.focusRequester(first) else Modifier) { focused(at) } }
    }
    LaunchedEffect(Unit) { first.requestFocus() }
}

@Composable
private fun Film(item: Item, start: Modifier, focused: () -> Unit) {
    var here by remember { mutableStateOf(false) }
    Column(
        Modifier
            .scale(if (here) 1.08f else 1f)
            .ring(here, 4.tv(), 12.tv())
            .then(start)
            .onFocusChanged {
                here = it.isFocused
                if (it.isFocused) focused()
            }
            .focusable(),
    ) {
        Art(item, 206, 310, ContentScale.Crop, Modifier.fillMaxWidth().aspectRatio(2f / 3f))
        Row(Modifier.height(36.tv()), verticalAlignment = Alignment.CenterVertically) {
            Words(item.title, 20, Primary, Modifier.weight(1f, fill = false))
            Spacer(Modifier.width(8.tv()))
            Words(item.year, 20, Secondary)
        }
    }
}

/** A picture over its initials, as Salon's Artwork: the tile shows until the picture is decoded. */
@Composable
private fun Art(item: Item, width: Int, height: Int, scale: ContentScale, modifier: Modifier) {
    val target = with(LocalDensity.current) { width.tv().roundToPx() to height.tv().roundToPx() }
    var picture by remember(item) { mutableStateOf(item.picture?.let { Pictures.ready(it, target.first) }) }
    if (picture == null && item.picture != null) {
        LaunchedEffect(item) { picture = Pictures.load(item.picture, target.first, target.second) }
    }
    val round = RoundedCornerShape(12.tv())
    Box(modifier.clip(round), contentAlignment = Alignment.Center) {
        val shown = picture
        if (shown == null) {
            Box(Modifier.fillMaxSize().background(Tiles[item.number % Tiles.size]), contentAlignment = Alignment.Center) {
                Words(item.title.split(' ').take(2).joinToString("") { it.take(1) }.uppercase(), 32, Primary, bold = true)
            }
        } else {
            Image(shown, contentDescription = null, contentScale = scale, modifier = Modifier.fillMaxSize())
        }
    }
}

/** Fetch, decode at the size shown, keep the last ones: what a picture library does, in small. */
private object Pictures {
    private val workers = Executors.newFixedThreadPool(4).asCoroutineDispatcher()
    private val kept = object : LruCache<String, ImageBitmap>(24 * 1024) {
        override fun sizeOf(key: String, value: ImageBitmap) = value.width * value.height * 4 / 1024
    }

    fun ready(address: String, width: Int): ImageBitmap? = kept.get("$address $width")

    fun clear() = kept.evictAll()

    suspend fun load(address: String, width: Int, height: Int): ImageBitmap? {
        // A picture that scrolls away at once isn't asked for.
        delay(60)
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
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)?.asImageBitmap()
                ?.also { kept.put("$address $width", it) }
        }
    }
}
