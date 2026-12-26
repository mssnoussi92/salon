package household.salon.app

import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class ShellRulesTest {
    @Test
    fun `the WebView's floor is 83`() {
        assertEquals(83, webViewMajor("83.0.4103.106"))
        assertNull(webViewMajor("unknown"))
        assertTrue(isWebViewEnough("83.0.4103.106"))
        assertTrue(isWebViewEnough("143.0.7499.12"))
        assertFalse(isWebViewEnough("81.0.4044.138"))
        assertFalse(isWebViewEnough(null))
    }

    @Test
    fun `three losses close together are too many, three far apart aren't`() {
        var now = 0L
        val falls = Falls { now }
        assertFalse(falls.another())
        now += Falls.WITHIN_MS + 1
        assertFalse(falls.another())
        now += 1000
        assertFalse(falls.another())
        now += 1000
        assertTrue(falls.another())
        falls.forget()
        assertFalse(falls.another())
    }

    @Test
    fun `the place is what follows the hash`() {
        assertEquals("#/live/1", Page.placeOf("$PAGE_ORIGIN/#/live/1"))
        assertEquals("", Page.placeOf("$PAGE_ORIGIN/"))
    }

    @Test
    fun `nothing goes to Google, nothing into a backup, and one activity is open to others`() {
        val app = RuntimeEnvironment.getApplication()
        val packages = app.packageManager
        val info = packages.getApplicationInfo(app.packageName, PackageManager.GET_META_DATA)
        assertFalse(info.metaData.getBoolean("android.webkit.WebView.EnableSafeBrowsing", true))
        assertTrue(info.metaData.getBoolean("android.webkit.WebView.MetricsOptOut", false))
        assertEquals(0, info.flags and ApplicationInfo.FLAG_ALLOW_BACKUP)
        assertEquals(0, info.flags and ApplicationInfo.FLAG_DEBUGGABLE)
        val all = packages.getPackageInfo(
            app.packageName,
            PackageManager.GET_ACTIVITIES or PackageManager.GET_SERVICES or PackageManager.GET_RECEIVERS or
                PackageManager.GET_PROVIDERS or PackageManager.GET_PERMISSIONS,
        )
        val open = listOfNotNull(all.activities, all.services, all.receivers, all.providers)
            .flatMap { it.toList() }.filter { it.exported }
            // androidx's profile installer answers Android's own shell only.
            .filterNot { it is ActivityInfo && it.permission == "android.permission.DUMP" }
            .map { it.name }
        assertEquals(listOf(MainActivity::class.java.name), open)
        val asked = all.requestedPermissions.orEmpty().filter { it.startsWith("android.") }
        assertEquals(setOf("android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE"), asked.toSet())
    }
}
