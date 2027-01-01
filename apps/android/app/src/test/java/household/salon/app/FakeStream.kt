package household.salon.app

/** A stream that plays nothing: it writes down what it is told, and closes when the test says so. */
internal class FakeStream(val load: Load, val to: Stream.Listener) : Stream {
    val heard = mutableListOf<String>()
    private var whenClosed: (() -> Unit)? = null
    val isClosing get() = whenClosed != null

    override fun play() {
        heard += "play"
    }
    override fun pause() {
        heard += "pause"
    }
    override fun seek(sec: Double) {
        heard += "seek $sec"
    }
    override fun mute(on: Boolean) {
        heard += "mute $on"
    }
    override fun selectAudio(track: String) {
        heard += "audio $track"
    }
    override fun selectText(track: String?) {
        heard += "text $track"
    }
    override fun close(closed: () -> Unit) {
        check(whenClosed == null) { "closed twice" }
        whenClosed = closed
    }

    /** Its last connection is gone. */
    fun closed() = checkNotNull(whenClosed)()
}
