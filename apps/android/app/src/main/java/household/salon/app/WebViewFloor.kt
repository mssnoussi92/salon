package household.salon.app

/** The oldest WebView that has the bridge's `addWebMessageListener` (ADR-0021 §5, §10). */
internal const val LOWEST_WEBVIEW = 83

/** `83.0.4103.106` → 83. Null when nobody can tell, which counts as too old. */
internal fun webViewMajor(versionName: String?): Int? = versionName?.substringBefore('.')?.trim()?.toIntOrNull()

internal fun isWebViewEnough(versionName: String?): Boolean = (webViewMajor(versionName) ?: 0) >= LOWEST_WEBVIEW
