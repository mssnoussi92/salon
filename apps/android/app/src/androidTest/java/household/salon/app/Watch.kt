package household.salon.app

import android.os.Handler
import android.os.Looper
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Tells what the app's main thread is doing while it answers nobody. After 5 s of that Android ends a run
 * under test, and keeps no trace. Salon's own lines in it are a fault of Salon; a thread that only waits
 * is a phone that stalls.
 */
internal class Watch(private val tell: (String) -> Unit) : Thread("watch") {
    @Volatile private var isOver = false

    override fun run() {
        val main = Looper.getMainLooper()
        while (!isOver) {
            val answer = CountDownLatch(1)
            Handler(main).post(answer::countDown)
            var silentMs = 0
            while (!isOver && !answer.await(STEP_MS, TimeUnit.MILLISECONDS)) {
                silentMs += STEP_MS.toInt()
                if (silentMs in 3000..6000) tell("$silentMs ms, at " + main.thread.stackTrace.take(25).joinToString(" < ") { "${it.className}.${it.methodName}" })
            }
            sleep(500)
        }
    }

    fun end() {
        isOver = true
    }

    private companion object {
        const val STEP_MS = 1500L
    }
}
