package household.salon.app

import android.net.Uri
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URL

/**
 * Where the app may be led (ADR-0021 §3, §11): `http(s)` only, never to the page's own host, and never
 * from a public address to a home one. One for each call of the page, and one for each load of the
 * player, which connects more than once and whose parts may come from several addresses.
 */
internal class Way(private val resolve: (String) -> List<InetAddress> = { InetAddress.getAllByName(it).toList() }) {
    /** Something of it came from a public address. */
    @Volatile private var wasPublic = false

    /**
     * One connection and where it is sent on. [given]: it starts at the address that the person typed.
     * Nobody led us there, so it may be at home whatever came before. A playlist's parts start where a
     * server said.
     */
    inner class Walk(given: Boolean) {
        private var fromPublic = !given && wasPublic

        /** It looks the name up, so it may take a moment, or throw as the network does. */
        fun mayGo(url: URL): Boolean {
            if (!isAllowed(url)) return false
            val home = resolve(url.host.trim('[', ']')).any(::isHome)
            if (fromPublic && home) return false
            if (!home) {
                fromPublic = true
                wasPublic = true
            }
            return true
        }
    }

    companion object {
        const val MAX_HOPS = 10
        val REDIRECTS = setOf(301, 302, 303, 307, 308)

        /** The app has the page's host for itself (§2). */
        private fun isAllowed(url: URL) = url.protocol in setOf("http", "https") && url.host.isNotEmpty() &&
            !PageFiles.isOurs(Uri.parse("http://${url.host}/"))

        /** This device, the home's network, or the tailnet: what a public server must not lead us to. */
        fun isHome(address: InetAddress): Boolean {
            val bytes = address.address
            return address.isLoopbackAddress || address.isAnyLocalAddress || address.isLinkLocalAddress ||
                address.isSiteLocalAddress || address.isMulticastAddress ||
                // 100.64.0.0/10: the provider's own network, and Tailscale's.
                (bytes.size == 4 && bytes[0].toInt() == 100 && (bytes[1].toInt() and 0xc0) == 64) ||
                // fc00::/7
                (address is Inet6Address && (bytes[0].toInt() and 0xfe) == 0xfc)
        }
    }
}
