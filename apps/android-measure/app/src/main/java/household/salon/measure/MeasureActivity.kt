package household.salon.measure

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.graphics.Color
import android.os.Bundle
import android.os.IBinder
import android.os.SystemClock
import android.view.KeyEvent
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.lifecycle.lifecycleScope
import java.net.InetSocketAddress
import java.net.Socket
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * One start, one step: tools/android-measure/on-tv.sh gives the step's name and settings, waits for
 * `state`, and stops the app before the next one. During the plan the person can take the TV back
 * at any time: Home or Back ends the step, which is then `stopped`.
 */
class MeasureActivity : ComponentActivity() {
    private lateinit var report: Report
    private lateinit var root: FrameLayout
    private var stage: Stage? = null
    private var picture: Picture? = null

    private var step = ""
    private var over = false
    private var leavingOnPurpose = false

    /** True in the first activity of a process. */
    private var born = false

    /** Feel's hook: it gets the person's keys first. */
    var personKey: ((KeyEvent) -> Boolean)? = null
    private val byPerson get() = step == "feel"

    private var sending: KeyEvent? = null
    private var pending: Pending? = null
    private var lastShown = 0L

    /** The frames that showed a new place of the focus, since the arrow was held down. */
    private val pictures = ArrayList<Long>()

    /** Changes of the focus that are told, and not on the screen yet. */
    private var drawing = 0

    private class Pending(val from: Long, val shown: CompletableDeferred<Shown>)

    /** One arrow, in ms from the key: the change was told, was ready to be drawn, was on the screen. */
    private class Shown(val told: Long, val ready: Long, val at: Long)

    private val mock = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) = Unit

        override fun onServiceDisconnected(name: ComponentName?) {
            // After the last word, the script stops everything: the mock may go first.
            if (!over) report.line("mock-gone")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        born = !processSeen
        processSeen = true
        step = intent.getStringExtra("step") ?: "idle"
        report = Report(this, intent.getStringExtra("token") ?: "none", step)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        setContentView(root)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = back()
        })
        report.line("start", "pid" to android.os.Process.myPid(), "again" to (savedInstanceState != null))
        bindService(Intent(this, MockServer::class.java), mock, Context.BIND_AUTO_CREATE)
        if (step == "idle") {
            // Opened from the TV's home screen: nothing to do without the command on the laptop.
            finish()
            return
        }
        lifecycleScope.launch {
            try {
                mockAnswers()
                doStep()
                if (!over) end("done")
            } catch (stopped: CancellationException) {
                throw stopped
            } catch (error: Exception) {
                report.line("error", "value" to error.toString().take(300))
                end("failed")
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        when (intent.getStringExtra("order")) {
            "home" -> {
                leavingOnPurpose = true
                report.line("trip", "way" to "out")
                startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME))
            }
            "back" -> {
                leavingOnPurpose = false
                picture?.wake()
                report.line("trip", "way" to "back", "sameProcess" to true, "index" to stage?.index)
            }
            "end" -> end("done")
        }
    }

    /** Hidden without having been asked: the person uses the TV. */
    override fun onStop() {
        super.onStop()
        picture?.rest()
        if (!leavingOnPurpose && !over && step != "idle") {
            report.line("left", "how" to "hidden")
            end("stopped")
        }
    }

    override fun onDestroy() {
        stage?.close()
        picture?.close()
        unbindService(mock)
        super.onDestroy()
    }

    private fun back() {
        val now = SystemClock.uptimeMillis()
        val key = KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK, 0)
        if (byPerson) {
            if (personKey?.invoke(key) != true) (stage as? PageStage)?.back()
            return
        }
        report.line("left", "how" to "back")
        end("stopped")
    }

    private fun end(value: String) {
        if (over) return
        over = true
        report.state(value)
        if (value != "done") finish()
    }

    // ---- Keys

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event === sending) return super.dispatchKeyEvent(event)
        when (event.keyCode) {
            KeyEvent.KEYCODE_BACK -> return super.dispatchKeyEvent(event)
            KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE ->
                return super.dispatchKeyEvent(event)
        }
        if (byPerson) {
            if (personKey?.invoke(event) == true) return true
            if (event.action == KeyEvent.ACTION_DOWN) time("person", event)
            return stage?.view?.dispatchKeyEvent(event) ?: true
        }
        if (step == "agree") {
            if (event.action == KeyEvent.ACTION_DOWN) time("input", event)
            return stage?.view?.dispatchKeyEvent(event) ?: true
        }
        // The plan runs: a stray key doesn't move anything, and the report says that it came.
        if (event.action == KeyEvent.ACTION_DOWN) report.line("stray-key", "code" to event.keyCode)
        return true
    }

    /** Measures a key that this app didn't send. */
    private fun time(how: String, event: KeyEvent) {
        val from = event.eventTime
        val shown = CompletableDeferred<Shown>()
        pending = Pending(from, shown)
        lifecycleScope.launch {
            val ms = withTimeoutOrNull(3_000) { shown.await() }?.at ?: return@launch
            report.line("move", "how" to how, "kind" to stage?.name, "repeat" to event.repeatCount, "ms" to ms)
        }
    }

    private fun press(code: Int, at: Long, down: Long = at, repeat: Int = 0) {
        val event = KeyEvent(down, at, KeyEvent.ACTION_DOWN, code, repeat)
        sending = event
        stage?.press(event)
        sending = null
    }

    private fun release(code: Int, down: Long) {
        val event = KeyEvent(down, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, code, 0)
        sending = event
        stage?.press(event)
        sending = null
    }

    /** One arrow, and the time until the frame that shows the new focus; null after 3 s. */
    private suspend fun move(code: Int): Shown? {
        val from = SystemClock.uptimeMillis()
        val shown = CompletableDeferred<Shown>()
        pending = Pending(from, shown)
        press(code, from)
        release(code, from)
        return withTimeoutOrNull(3_000) { shown.await() }
    }

    // ---- What is on the screen

    private suspend fun mockAnswers() = withContext(Dispatchers.IO) {
        repeat(100) {
            try {
                Socket().use { it.connect(InetSocketAddress(MockServer.HOST, MockServer.PORT), 200) }
                return@withContext
            } catch (_: java.io.IOException) {
                delay(100)
            }
        }
        error("the mock doesn't answer")
    }

    suspend fun video(): Picture {
        val surface = SurfaceView(this)
        root.addView(surface, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        val picture = Picture(this, surface, report)
        this.picture = picture
        val ms = picture.open("film.mp4")
        report.line("video", "firstFrameMs" to ms, "format" to picture.format(), "codecs" to picture.decoder())
        return picture
    }

    suspend fun show(kind: String, screen: String, overVideo: Boolean): Stage {
        val next = if (kind == "native") {
            NativeStage(this, overVideo)
        } else {
            PageStage(this, report, overVideo, Look.valueOf(kind.uppercase()))
        }
        attach(next)
        next.open(screen)
        return next
    }

    private fun attach(next: Stage) {
        stage?.let {
            root.removeView(it.view)
            it.close()
        }
        stage = next
        root.addView(next.view, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        next.view.requestFocus()
        drawing = 0
        next.onFocus = {
            val waiting = pending
            pending = null
            val told = SystemClock.uptimeMillis()
            drawing += 1
            next.whenShown { ready, at ->
                if (next === stage) drawing -= 1
                if (at != lastShown) pictures += at
                lastShown = at
                waiting?.run { shown.complete(Shown(told - from, ready - from, at - from)) }
            }
        }
    }

    fun overlay(view: View, params: FrameLayout.LayoutParams) = root.addView(view, params)

    // ---- The steps

    private suspend fun doStep() {
        val kind = intent.getStringExtra("kind") ?: "page"
        val screen = intent.getStringExtra("screen") ?: "list"
        val overVideo = intent.getBooleanExtra("video", false)
        val seconds = intent.getIntExtra("seconds", 60)
        when (step) {
            "facts" -> Facts.write(this, report)
            "signin" -> signIn()
            "checks" -> checks()
            "feel" -> Feel(this, report).go()
            "cold" -> cold()
            "focus" -> focus(kind, screen, overVideo)
            "agree" -> agree(kind)
            "steady" -> steady(kind, seconds, intent.getIntExtra("window", seconds))
            "zaps" -> zaps()
            "trips" -> trips()
            else -> error("no such step: $step")
        }
    }

    private suspend fun signIn() {
        val page = PageStage(this, report, overVideo = false)
        attach(page)
        val answer = page.ask("signIn", "server" to MockServer.ORIGIN, "user" to "USER", "pass" to "PASS")
        report.line("signin", "value" to answer, "build" to Catalogue.build(this))
        // The account and the caches reach the disk before the app is stopped.
        delay(4_000)
    }

    private suspend fun checks() {
        val page = PageStage(this, report, overVideo = false)
        attach(page)
        report.line("checks", "value" to page.ask("checks", "mock" to MockServer.ORIGIN))
        delay(1_000)
    }

    /** From the script's `am start` to the frame that shows Home's first focus. */
    private suspend fun cold() {
        val shown = CompletableDeferred<Long>()
        val page = PageStage(this, report, overVideo = false)
        attach(page)
        page.onHome = { page.whenShown { _, _ -> shown.complete(SystemClock.elapsedRealtime()) } }
        val at = withTimeoutOrNull(60_000) { shown.await() } ?: error("Home never took the focus")
        val asked = intent.getStringExtra("from")?.toLongOrNull()
        val started = SystemClock.elapsedRealtime() - SystemClock.uptimeMillis() + android.os.Process.getStartUptimeMillis()
        report.line("cold", "ms" to asked?.let { at - it }, "fromProcessMs" to at - started)
        delay(1_500)
    }

    /** Rows 1 and 1b. `screens`: `list`, `wall`, or both with a comma, one after the other. */
    private suspend fun focus(kind: String, screens: String, overVideo: Boolean) {
        if (overVideo) video()
        val each = screens.split(',')
        val stage = show(kind, each.first(), overVideo)
        for ((at, screen) in each.withIndex()) {
            if (at > 0) stage.open(screen)
            delay(2_000)
            if (at == 0) report.state("running")
            arrows(stage, kind, screen, overVideo)
        }
        if (stage is PageStage) {
            // What the page pays more than Compose: one message to the app for each move.
            repeat(100) {
                val start = SystemClock.elapsedRealtimeNanos()
                stage.ask("where")
                report.line("message", "us" to (SystemClock.elapsedRealtimeNanos() - start) / 2_000)
            }
        }
    }

    /** One arrow every 400 ms (`pace`), 100 times; then one that is held, five times. */
    private suspend fun arrows(stage: Stage, kind: String, screen: String, overVideo: Boolean) {
        // Part 3 asks the page what its own clock says, too.
        val page = (stage as? PageStage)?.takeIf { intent.getBooleanExtra("costs", false) }
        page?.ask("watch")
        val pace = intent.getIntExtra("pace", 400)
        repeat(intent.getIntExtra("moves", 100)) {
            val start = SystemClock.uptimeMillis()
            val shown = move(KeyEvent.KEYCODE_DPAD_DOWN)
            report.line(
                "move",
                "how" to "own",
                "kind" to kind,
                "screen" to screen,
                "video" to overVideo,
                "told" to shown?.told,
                "ready" to shown?.ready,
                "ms" to shown?.at,
            )
            delay((start + pace - SystemClock.uptimeMillis()).coerceAtLeast(1))
        }
        if (page != null) {
            delay(500)
            report.line("costs", "kind" to kind, "screen" to screen, "video" to overVideo, "value" to page.ask("costs"))
        }
        repeat(intent.getIntExtra("holds", 5)) { hold(stage, kind, screen, overVideo) }
        // Does the web view say that a repeat is one? Counted by the page, over these keys.
        if (page != null) report.line("flags", "value" to page.ask("flags"))
    }

    /** An arrow held down: 100 keys, one every 50 ms as Android repeats them, late ones at once. */
    private suspend fun hold(stage: Stage, kind: String, screen: String, overVideo: Boolean) {
        delay(1_000)
        val from = stage.index
        val down = SystemClock.uptimeMillis()
        lastShown = down
        pictures.clear()
        repeat(HELD) { at ->
            val due = down + at * REPEAT_MS
            delay((due - SystemClock.uptimeMillis()).coerceAtLeast(0))
            press(KeyEvent.KEYCODE_DPAD_DOWN, due, down, at)
        }
        val last = down + (HELD - 1) * REPEAT_MS
        release(KeyEvent.KEYCODE_DPAD_DOWN, down)
        delay(100)
        val soon = stage.index
        // A page may have many keys in hand still, and show nothing meanwhile: a pause is no end.
        stage.caughtUp()
        var seen = -1L
        while ((seen != lastShown || drawing > 0) && SystemClock.uptimeMillis() < last + 60_000) {
            seen = lastShown
            delay(300)
        }
        report.line(
            "hold",
            "kind" to kind,
            "screen" to screen,
            "video" to overVideo,
            "ms" to (lastShown - last).coerceAtLeast(0),
            "rows" to (stage.index - from) / stage.columns,
            "soon" to (soon - from) / stage.columns,
            // How smooth it is: the pictures while the arrow is held, and the longest wait for the next
            // one after the first second (a page may wait before it starts to run).
            "pictures" to pictures.count { it <= last },
            "gap" to (pictures.filter { it in (down + 1_000)..last } + last).zipWithNext { a, b -> b - a }.maxOrNull(),
        )
    }

    /** `adb shell input` sends 20 arrows, then `end`: do they give the same times as the app's own? */
    private suspend fun agree(kind: String) {
        show(kind, "list", overVideo = false)
        delay(1_500)
        report.state("running")
        while (!over) delay(200)
    }

    /**
     * Rows 2 to 5: the film, and an arrow every 400 ms over it: half of each window in the list,
     * half on the wall. `kind` none is the page, hidden and idle: what the video loses by itself.
     * The counters are told for the first and the last window: the same work, so that the 2 hours
     * show a TV that slows down when it is hot.
     * With `arrows` (part 3), each half begins with rows 1 and 1b: one run gives them, the memory
     * and the lost frames.
     */
    private suspend fun steady(kind: String, seconds: Int, window: Int) {
        val measured = intent.getBooleanExtra("arrows", false)
        val picture = video()
        val stage = show(if (kind == "none") "page" else kind, "list", overVideo = true)
        if (kind == "none") stage.view.visibility = View.INVISIBLE
        if (intent.getBooleanExtra("beat", false)) {
            // A hidden page's timers are slowed down: only the app's own beat beside the film alone.
            if (kind != "none") (stage as? PageStage)?.ask("beat")
            beat()
        }
        delay(5_000)
        val before = picture.counters()
        val start = SystemClock.uptimeMillis()
        report.state("running")
        val windows = seconds / window
        repeat(windows) { at ->
            val here = picture.counters()
            val from = SystemClock.uptimeMillis()
            for ((half, screen) in listOf("list", "wall").withIndex()) {
                if (kind != "none" && at + half > 0) stage.open(screen)
                val end = start + at * window * 1_000L + (half + 1) * window * 500L
                if (measured) {
                    delay(1_000)
                    arrows(stage, kind, screen, overVideo = true)
                }
                val alone = SystemClock.uptimeMillis()
                val then = picture.counters()
                if (kind == "none") delay(end - SystemClock.uptimeMillis()) else walk(end)
                if (measured) frames("frames-walk", kind, alone, then, picture.counters())
            }
            if (windows > 1 && at == 0) frames("frames-first", kind, from, here, picture.counters())
            if (windows > 1 && at == windows - 1) frames("frames-last", kind, from, here, picture.counters())
        }
        frames("frames", kind, start, before, picture.counters())
    }

    /** Part 6: this app's own thread, ten times a second; the page and a worker of it do the same. */
    private fun beat() {
        lifecycleScope.launch {
            var last = SystemClock.uptimeMillis()
            while (!over) {
                delay(BEAT_MS)
                val now = SystemClock.uptimeMillis()
                if (now - last > LATE_MS) {
                    report.line("late", "where" to "app", "ms" to now - last - BEAT_MS, "at" to System.currentTimeMillis())
                }
                last = now
            }
        }
    }

    /** Android asks for memory back: a page that stands still may be waiting for it. */
    @Deprecated("Deprecated in Java")
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        report.line("trim", "level" to level, "at" to System.currentTimeMillis())
    }

    private fun frames(what: String, kind: String, start: Long, before: Counters, after: Counters) {
        report.line(
            what,
            "kind" to kind,
            "seconds" to (SystemClock.uptimeMillis() - start) / 1_000,
            "dropped" to after.dropped - before.dropped,
            "shown" to after.shown - before.shown,
            "skipped" to after.skipped - before.skipped,
        )
    }

    /** An arrow every 400 ms until `end`: down half of the time, then up to where it began. */
    private suspend fun walk(end: Long) {
        var made = 0
        val turn = (SystemClock.uptimeMillis() + end) / 2
        while (SystemClock.uptimeMillis() < end) {
            val at = SystemClock.uptimeMillis()
            val code = if (at < turn) KeyEvent.KEYCODE_DPAD_DOWN else KeyEvent.KEYCODE_DPAD_UP
            press(code, at)
            release(code, at)
            made += 1
            delay((at + 400 - SystemClock.uptimeMillis()).coerceAtLeast(1))
        }
        report.line("walked", "moves" to made, "index" to stage?.index)
    }

    private suspend fun zaps() {
        val picture = video()
        show("page", "list", overVideo = true)
        delay(2_000)
        report.state("running")
        repeat(intent.getIntExtra("zaps", 20)) { at ->
            val ms = picture.open(if (at % 2 == 0) "a.ts" else "b.ts")
            report.line("zap", "ms" to ms)
            delay(3_000)
        }
    }

    /** Three trips Home, ordered by the script through onNewIntent; `end` finishes the step. */
    private suspend fun trips() {
        val returning = intent.getStringExtra("order") == "back"
        video()
        show("page", "list", overVideo = true)
        delay(1_000)
        // A new process that was asked to come back: Android killed the first one in the background.
        // The same screen is there again, which is what row 5 asks.
        if (returning) report.line("trip", "way" to "back", "sameProcess" to !born, "index" to stage?.index)
        report.state("running")
        while (!over) delay(500)
    }

    private companion object {
        const val HELD = 100
        const val REPEAT_MS = 50L
        const val BEAT_MS = 100L
        const val LATE_MS = 300L
        var processSeen = false
    }
}
