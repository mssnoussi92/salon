package household.salon.tvtest;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Salon's address: http or https, a host, a port or none, and nothing else. */
final class Address {
    private Address() {}

    /** The origin of an address that is one alone (a last slash is let through), or null. */
    static String of(String typed) {
        URI address = parse(typed);
        if (address == null || address.getRawQuery() != null || address.getRawFragment() != null) return null;
        String path = address.getRawPath();
        if (address.getRawUserInfo() != null || !(path.isEmpty() || path.equals("/"))) return null;
        return origin(address);
    }

    /** The origin of any address, or null. */
    static String originOf(String any) {
        URI address = parse(any);
        return address == null ? null : origin(address);
    }

    private static URI parse(String text) {
        if (text == null) return null;
        try {
            URI address = new URI(text.trim());
            String scheme = address.getScheme();
            boolean web = "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
            return web && address.getHost() != null && address.getPort() <= 65535 ? address : null;
        } catch (URISyntaxException notOne) {
            return null;
        }
    }

    private static String origin(URI address) {
        String scheme = address.getScheme().toLowerCase(Locale.ROOT);
        int port = address.getPort();
        boolean usual = port == -1 || port == (scheme.equals("http") ? 80 : 443);
        return scheme + "://" + address.getHost().toLowerCase(Locale.ROOT) + (usual ? "" : ":" + port);
    }
}
