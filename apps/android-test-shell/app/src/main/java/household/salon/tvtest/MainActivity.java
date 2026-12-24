package household.salon.tvtest;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Message;
import android.os.SystemClock;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.inputmethod.EditorInfo;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Salon, as the home server gives it, full screen in the TV's WebView. A throwaway for tests on the
 * TV (branch exp/and-test-shell). Salon's address is typed or given once and stays in this app's
 * private files; nothing here writes to Logcat.
 */
public final class MainActivity extends Activity {
    /** Makes Salon take its TV layout and the TV's keys (packages/core/src/ports/launcher.ts). */
    private static final String LAUNCHER = " SalonLauncher/1";
    private static final String ADDRESS = "address";
    /** A server that is off doesn't answer at all: Chromium alone would wait for minutes. */
    private static final long PATIENCE_MS = 20_000;
    /** How long the page may take to put its history entry back after a step back. */
    private static final long STEP_MS = 3_000;
    /** Renderers that die this close to one another are counted together. */
    private static final long DEATHS_MS = 120_000;
    private static final int DEATHS = 3;

    private SharedPreferences kept;
    private FrameLayout root;
    /** Null while a screen of ours asks something. */
    private WebView web;
    /** Our own words, over the WebView or alone. */
    private View words;
    private String address;
    private boolean shown;
    private boolean inFront;

    private boolean backIsDown;
    /** A step back was asked for, and the page hasn't put its entry back yet. */
    private boolean stepping;
    private long steppedAt;
    private final Runnable backAgain = this::back;

    private int deaths;
    private long lastDeath;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        kept = getSharedPreferences("salon", MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.night));
        setContentView(root);
        start(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (kept.getString(ADDRESS, null) == null) start(intent);
    }

    /** With the address that is kept, else the one that came with the start, else by asking. */
    private void start(Intent intent) {
        address = kept.getString(ADDRESS, null);
        if (address == null) address = Address.of(intent.getStringExtra(ADDRESS));
        if (address == null) ask(null, 0);
        else open();
    }

    // ---- Salon ----

    private void open() {
        close();
        shown = false;
        stepping = false;
        WebView page = new WebView(this);
        web = page;
        page.setBackgroundColor(getColor(R.color.night));
        page.setFocusableInTouchMode(true);
        // Android lays a white veil over a focused view after a key: over the whole page, here.
        page.setDefaultFocusHighlightEnabled(false);
        page.setOverScrollMode(View.OVER_SCROLL_NEVER);
        page.setVerticalScrollBarEnabled(false);
        page.setHorizontalScrollBarEnabled(false);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        // With no onCreateWindow below, every window.open is refused.
        settings.setSupportMultipleWindows(true);
        // Salon's TV layout has 8 px letters on a 960 px page: the default floor would swell them.
        settings.setMinimumFontSize(1);
        settings.setMinimumLogicalFontSize(1);
        settings.setTextZoom(100);
        settings.setUserAgentString(settings.getUserAgentString() + LAUNCHER);
        page.setWebViewClient(new Client());
        page.setWebChromeClient(new Chrome());
        root.addView(page, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        say(text(R.string.opening));
        page.requestFocus();
        page.loadUrl(address + "/");
        root.postDelayed(() -> {
            if (web == page && !shown) noAnswer();
        }, PATIENCE_MS);
    }

    private void close() {
        root.removeCallbacks(backAgain);
        if (web == null) return;
        WebView old = web;
        web = null;
        root.removeView(old);
        old.destroy();
    }

    /** Never Chromium's own error page: it has the address on it. */
    private void noAnswer() {
        close();
        if (kept.getString(ADDRESS, null) == null) ask(address, R.string.no_answer);
        else retry(R.string.unreachable, true);
    }

    private final class Client extends WebViewClient {
        /** Chromium shows a page of its own then, which must not pass for Salon. */
        private boolean failed;

        /** The page stays on Salon's address; other hosts, other schemes and downloads go nowhere. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !request.isForMainFrame() || !address.equals(Address.originOf(request.getUrl().toString()));
        }

        @Override
        public void onPageCommitVisible(WebView view, String url) {
            if (view != web || failed) return;
            shown = true;
            say(null);
            // It answered: this address is the one.
            kept.edit().putString(ADDRESS, address).apply();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) refused(view);
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse answer) {
            if (request.isForMainFrame()) refused(view);
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            if (!shown) refused(view);
        }

        private void refused(WebView view) {
            if (view != web || failed) return;
            failed = true;
            // Over the error page at once; the WebView can't be thrown away inside its own call.
            say(text(R.string.opening));
            root.post(() -> {
                if (view == web) noAnswer();
            });
        }

        /**
         * "Quitter" is the only thing that takes the page to its first history entry and leaves it
         * there (packages/focus/src/input/history-trap.ts): then the app closes.
         */
        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            if (view != web) return;
            if (view.canGoBackOrForward(-1)) {
                stepping = false;
            } else if (left(view)) {
                root.postDelayed(() -> {
                    if (view == web && left(view)) finish();
                }, 400);
            }
        }

        private boolean left(WebView view) {
            return !stepping && !view.canGoBackOrForward(-1) && view.canGoBackOrForward(1);
        }

        /** Little memory: Android may end the page's process. Salon starts again, but not for ever. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != web) return true;
            close();
            long now = SystemClock.elapsedRealtime();
            deaths = now - lastDeath < DEATHS_MS ? deaths + 1 : 1;
            lastDeath = now;
            if (deaths >= DEATHS) retry(R.string.stopped, false);
            else if (inFront) open();
            else say(null); // onResume opens it.
            return true;
        }
    }

    private static final class Chrome extends WebChromeClient {
        /** Swallowed: Chromium writes addresses in its messages. */
        @Override
        public boolean onConsoleMessage(ConsoleMessage message) {
            return true;
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean dialog, boolean gesture, Message result) {
            return false;
        }

        /** Without it, a grey "play" picture shows before each film. */
        @Override
        public Bitmap getDefaultVideoPoster() {
            return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
        }
    }

    // ---- Keys ----

    /** Every key goes to the page, the media and channel keys too; Back is ours. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            backIsDown = true;
        } else if (backIsDown) {
            backIsDown = false;
            if (!event.isCanceled()) back();
        }
        return true;
    }

    /**
     * One step back in the page's history, which Salon reads as Back (ADR-0006). Salon puts its
     * entry back after each one: two quick Backs on a slow TV must not close the app. By steps, not
     * canGoBack(): that one skips an entry when no key came since the last Back.
     */
    private void back() {
        root.removeCallbacks(backAgain);
        if (web == null) {
            finish();
        } else if (web.canGoBackOrForward(-1)) {
            stepping = true;
            steppedAt = SystemClock.elapsedRealtime();
            web.goBackOrForward(-1);
        } else if (stepping && SystemClock.elapsedRealtime() - steppedAt < STEP_MS) {
            root.postDelayed(backAgain, 50);
        } else {
            finish();
        }
    }

    // ---- In front, or not ----

    @Override
    protected void onResume() {
        super.onResume();
        inFront = true;
        if (web != null) {
            web.onResume();
            web.requestFocus();
        } else if (words == null) {
            open();
        }
    }

    /** The page is told that it is hidden: Salon stops its stream (US-47). */
    @Override
    protected void onPause() {
        inFront = false;
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        close();
        super.onDestroy();
    }

    // ---- Our own words ----

    private void ask(String typed, int problem) {
        LinearLayout column = column();
        column.addView(line(R.string.ask, 20));
        EditText field = new EditText(this);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        field.setHint(R.string.example);
        field.setText(typed == null ? "http://" : typed);
        field.setSelection(field.length());
        column.addView(field, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        Button go = button(R.string.open);
        column.addView(go);
        TextView why = line(problem == 0 ? R.string.name : problem, 16);
        why.setVisibility(problem == 0 ? View.INVISIBLE : View.VISIBLE);
        column.addView(why);
        Runnable take = () -> {
            address = Address.of(field.getText().toString());
            if (address != null) {
                open();
                return;
            }
            why.setText(R.string.wrong);
            why.setVisibility(View.VISIBLE);
        };
        go.setOnClickListener(view -> take.run());
        field.setOnEditorActionListener((view, action, event) -> {
            if (action != EditorInfo.IME_ACTION_GO) return false;
            take.run();
            return true;
        });
        say(column);
        field.requestFocus();
    }

    private void retry(int sentence, boolean withAddress) {
        LinearLayout column = column();
        column.addView(line(sentence, 20));
        Button again = button(R.string.again);
        again.setOnClickListener(view -> {
            deaths = 0;
            open();
        });
        column.addView(again);
        if (withAddress) column.addView(line(R.string.change, 14));
        say(column);
        again.requestFocus();
    }

    private void say(View view) {
        if (words != null) root.removeView(words);
        words = view;
        if (view == null) return;
        view.setBackgroundColor(getColor(R.color.night));
        root.addView(view, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
    }

    private View text(int sentence) {
        TextView line = line(sentence, 20);
        line.setGravity(Gravity.CENTER);
        return line;
    }

    private LinearLayout column() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_VERTICAL);
        int side = dp(160);
        column.setPadding(side, dp(27), side, dp(27));
        return column;
    }

    private TextView line(int sentence, int size) {
        TextView line = new TextView(this);
        line.setText(sentence);
        line.setTextSize(size);
        line.setTextColor(getColor(R.color.words));
        line.setPadding(0, dp(12), 0, dp(12));
        return line;
    }

    private Button button(int name) {
        Button button = new Button(this);
        button.setText(name);
        button.setAllCaps(false);
        button.setLayoutParams(new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        return button;
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }
}
