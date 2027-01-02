package household.salon.app

import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.rules.TestName

/** The app, and a provider on this emulator: what it counts is what counts. */
abstract class WithStreams : InTheApp() {
    internal val panel = Panel(callersPorts = ::openPorts) { name ->
        // The repository keeps `.ts` files under another name.
        val stored = name.replace(Regex("\\.ts$"), ".mpegts")
        InstrumentationRegistry.getInstrumentation().context.assets.open(stored).use { it.readBytes() }
    }
    protected var id = 10

    @get:Rule
    val test = TestName()

    /** The app and its tests are one process: the app's end of a line, while it is open, is open here. */
    protected fun openPorts(): Set<Int> = File("/proc/self/fd").list().orEmpty().mapNotNull { number ->
        try {
            ParcelFileDescriptor.fromFd(number.toInt()).use { (Os.getsockname(it.fileDescriptor) as? InetSocketAddress)?.port }
        } catch (_: IOException) {
            null // Closed meanwhile.
        } catch (_: ErrnoException) {
            null // Not a socket.
        }
    }.toSet()

    @Before
    fun greet() = openAndGreet()

    @After
    fun closePanel() {
        tellTheRun("lines", "${test.methodName}: ${panel.story}")
        panel.close()
        // Rule 4: a stream's line is closed before the next stream asks for one.
        assertEquals(emptyList<String>(), panel.heldByTwo)
    }

    protected fun load(seq: Int, way: String, mode: String = "vod", more: String = "") {
        val container = way.substringAfterLast('.')
        say(
            "{ type: 'player.load', id: ${id++}, seq: $seq, mode: '$mode', container: '$container', " +
                "url: '${panel.address}/${way.substringBefore('/')}/SALONUSER/SALONPASS/${way.substringAfter('/')}'$more }",
        )
    }
    protected fun channel(seq: Int) = load(seq, "live/live.ts", "live")
    protected fun tell(what: String, more: String = "", seq: Int = 1) = say("{ type: 'player.$what', id: ${id++}, seq: $seq$more }")
    protected fun playing(seq: Int) = eventually("load $seq plays") { heard().contains("player.playing $seq") }
    protected fun sec(): Double = (js("time === null ? -1 : time.sec") as Number).toDouble()
    protected fun clear() = js("heard.length = 0; time = null; 0")
    protected fun oneAtATime() {
        if (panel.most > 1) Thread.sleep(2000)
        assertEquals("${panel.overlaps}", 1, panel.most)
    }
    protected fun isScreenKeptOn() = look { it.window.attributes.flags and FLAG_KEEP_SCREEN_ON != 0 }
}
