package household.salon.measure

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

class Large(val id: String, val name: String, val file: String)

class Item(val number: Int, val title: String, val picture: String?, val year: String)

/** The same synthetic channels and films as the page's, read from the same files. */
object Catalogue {
    private fun text(context: Context, name: String): String =
        context.assets.open("mock/$name").use { it.readBytes().toString(Charsets.UTF_8) }

    fun large(context: Context, screen: String): Large {
        val json = JSONObject(text(context, "measure.json")).getJSONObject(screen)
        return Large(json.getString("id"), json.getString("name"), json.getString("file"))
    }

    fun build(context: Context): String = JSONObject(text(context, "measure.json")).optString("build")

    fun items(context: Context, screen: String): List<Item> {
        val array = JSONArray(text(context, large(context, screen).file))
        return List(array.length()) { at ->
            val json = array.getJSONObject(at)
            Item(
                number = json.optInt("num", at + 1),
                title = json.optString("name"),
                picture = json.optString("stream_icon").ifEmpty { null },
                year = json.optString("year"),
            )
        }
    }

    fun categories(context: Context, screen: String): List<String> {
        val name = if (screen == "list") "get_live_categories.json" else "get_vod_categories.json"
        val array = JSONArray(text(context, name))
        return List(array.length()) { array.getJSONObject(it).optString("category_name") }
    }
}
