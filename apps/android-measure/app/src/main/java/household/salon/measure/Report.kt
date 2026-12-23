package household.salon.measure

import android.content.Context
import android.os.SystemClock
import android.util.Log
import java.io.File
import org.json.JSONObject

/**
 * What the app saw: one JSON object a line in Logcat (tag SalonMeasure), and the step's state there
 * too (tag SalonState), where the script on the TV reads both as they come. The same goes to the
 * app's external folder, for a TV that keeps no log; Android 11 closes that folder to the shell.
 * Placeholders and figures only: nothing here can name a person, a device or a network.
 */
class Report(context: Context, private val token: String, private val step: String) {
    private val folder: File = requireNotNull(context.getExternalFilesDir(null))
    private val file = File(folder, "report.jsonl")
    private val stateFile = File(folder, "state")

    @Synchronized
    fun line(what: String, vararg fields: Pair<String, Any?>) {
        val json = JSONObject()
            .put("t", SystemClock.elapsedRealtime())
            .put("token", token)
            .put("step", step)
            .put("what", what)
        for ((name, value) in fields) json.put(name, value ?: JSONObject.NULL)
        file.appendText(json.toString() + "\n")
        Log.i("SalonMeasure", json.toString())
    }

    /** `running`, `done`, `stopped` or `failed`, with the step's token: the script waits for it. */
    @Synchronized
    fun state(value: String) {
        val next = File(folder, "state.new")
        next.writeText("$token $value\n")
        next.renameTo(stateFile)
        line("state", "value" to value)
        Log.i("SalonState", "$token $value")
    }
}
