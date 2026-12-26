package household.salon.app

import android.webkit.WebView
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** One test each, on an emulator whose WebView really is under the floor, or isn't there (android.yml). */
@RunWith(AndroidJUnit4::class)
class OldWebViewTest : InTheApp() {
    private fun words(): String = look { (it.notice!!.getChildAt(0) as TextView).text.toString() }

    @Test
    fun anOldWebViewGetsAPlainScreenWithTheVersionFound() {
        val version = requireNotNull(WebView.getCurrentWebViewPackage()?.versionName)
        assertFalse("this emulator's WebView is recent: $version", isWebViewEnough(version))
        assertNull(look { it.page })
        assertTrue(words(), words().contains(version) && words().contains("83"))
        theButtonSaysWhatToDoWithoutAStore()
    }

    @Test
    fun aDeviceWithoutAWebViewIsToldSo() {
        assertNull(WebView.getCurrentWebViewPackage())
        assertNull(look { it.page })
        assertEquals(look { it.getString(R.string.webview_missing) }, words())
        theButtonSaysWhatToDoWithoutAStore()
    }

    /** These two emulators have none. */
    private fun theButtonSaysWhatToDoWithoutAStore() {
        assertTrue(look { it.notice!!.getChildAt(1).performClick() })
        assertEquals(look { it.getString(R.string.no_store) }, words())
    }
}
