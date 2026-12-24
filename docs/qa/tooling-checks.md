# Tooling checks GT-1 and GT-4 (`GZ-04`)

| | |
|---|---|
| Item | `GZ-04` (07 §4.1 row 13; checks GT-1 and GT-4 of 04 §9.2) |
| Run on | 2026-12-08, the laptop: Linux Mint 22.3, kernel 6.14, x86_64 |
| Tools | Node 26.13.1 (`devEngines`), pnpm 12.23.0, Playwright 1.65.1 with Chrome for Testing 159.0.8154.6 (`chromium-1255`), Chromium 79.0.3945.0 snapshot r706915 (`toolchain-lock.md`, "Test browsers from outside npm") |
| Results file | `docs/09-gate0-results.md` doesn't exist yet (`GZ-06` writes it). Until then the results live here; `GZ-06` copies the two rows of the summary. |

## Summary

| Check | Result | Evidence | Decision |
|---|---|---|---|
| GT-1: the Chromium 79 snapshot runs headless and accepts CDP `Input.dispatchKeyEvent` | **PASS on the laptop and in CI** (GitHub Actions "Nightly" run 47971136855 (2026-12-08), job "Chromium 79 engine floor"). | `pnpm smoke:old-chromium`, output below | The nightly self-test (`QA-05`) can use the snapshot; the fallback ("self-test on the TV only") isn't needed. |
| GT-4: Playwright's CDP key path delivers `keyCode 461` to the page | **PASS** through a CDP session. `page.keyboard` can't send 461. | `pnpm smoke:key-461`, output below | The remote helper (`QA-03`) sends Back as `Input.dispatchKeyEvent({ windowsVirtualKeyCode: 461 })` on a CDP session, as 04 §6.5 says. The test-only `InputSource` hook isn't needed for `tv-chromium`. |

## GT-1: Chromium 79, headless, keys over raw CDP

**What it does** (`tools/smoke-old-chromium/gt1.ts`): downloads the pinned snapshot once into `~/.cache/salon/chromium-79/706915/` and checks its size and sha256 before unpacking; starts it headless with `--remote-debugging-port=0` and a throw-away profile; reads the endpoint from `DevToolsActivePort`; connects with Node's built-in `WebSocket` (raw CDP, no Playwright or Puppeteer, 04 §6.6); opens the local key page (`127.0.0.1`, random port, CSP `default-src 'none'; script-src 'self'`) with `Target.createTarget` and a flat session; reads `navigator.userAgent`; sends each key as `Input.dispatchKeyEvent` down and up; reads the page's key log after each press with `Runtime.evaluate`; closes the browser and deletes the profile.

**Commands**
```sh
pnpm install --frozen-lockfile
pnpm smoke:old-chromium          # node tools/smoke-old-chromium/gt1.ts; exit 0 PASS, 1 FAIL, 2 error
```

**Output, first run** (26 s, of which about 15 s was the 124 MB download; a cached run takes under 1 s):
```text
GT-1 (Chromium 79 headless, keys over CDP)
  downloading Chromium 79.0.3945.0 (r706915, 124 MB) once into ~/.cache/salon/chromium-79/706915
  verified sha256 647c9f1a9be953a7bdbcb59ec52fece3ef192945a674443114572e98b56b7e59 and unpacked
  binary    ~/.cache/salon/chromium-79/706915/chrome-linux/chrome
  snapshot  Chromium 79.0.3945.0, r706915, sha256 647c9f1a9be953a7bdbcb59ec52fece3ef192945a674443114572e98b56b7e59
  browser   HeadlessChrome/79.0.3945.0 (CDP 1.3)
  PASS  navigator.userAgent is Chrome/79: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/79.0.3945.0 Safari/537.36
  PASS  ArrowUp: keydown key="ArrowUp" code="ArrowUp" keyCode=38 which=38 trusted
  PASS  ArrowDown: keydown key="ArrowDown" code="ArrowDown" keyCode=40 which=40 trusted
  PASS  ArrowLeft: keydown key="ArrowLeft" code="ArrowLeft" keyCode=37 which=37 trusted
  PASS  ArrowRight: keydown key="ArrowRight" code="ArrowRight" keyCode=39 which=39 trusted
  PASS  Enter: keydown key="Enter" code="Enter" keyCode=13 which=13 trusted
  PASS  LG Back (461): keydown key="" code="" keyCode=461 which=461 trusted
  PASS  no CSP violation: 0 violation(s)
GT-1 (Chromium 79 headless, keys over CDP) PASS
```
Each PASS line means the page saw exactly one trusted `keydown` and one `keyup` with that `key`, `code`, `keyCode` and `which`.

**Findings**
1. **The snapshot needs `--no-sandbox` on the laptop.** With the sandbox on, the GPU process crashes six times and the browser quits (`FATAL:gpu_data_manager_impl_private.cc(990)] The display compositor is frequently crashing. Goodbye.`), even with `--disable-gpu`. With only `--disable-gpu-sandbox`, the browser starts but the sandboxed renderer never answers `Runtime.evaluate` (10 s timeout). The cause is probably the 2019 seccomp policy against today's kernel and glibc (UNVERIFIED). Playwright also runs Chromium without the sandbox by default. The risk stays small because the browser only ever loads our `127.0.0.1` page, with background networking, component updates, sync, Safe Browsing updates and crash upload turned off.
2. **No system library was missing** on Linux Mint 22.3 (`ldd` shows none "not found"). The build still links GTK 3 and X11, even headless.
3. **The LG Back key works in Chromium 79 too:** a bare `windowsVirtualKeyCode: 461` arrives as `keyCode 461` with `key ""` (an empty string, not `"Unidentified"`).
4. Flat sessions (`Target.attachToTarget` with `flatten: true`) work in Chromium 79's CDP 1.3, so `QA-05` can drive its page through the one browser WebSocket (attaching to workers the same way: UNVERIFIED).

**Not checked (UNVERIFIED)**
- What Chromium 79 itself does with key 461 apart from the key events (for example a history step): not looked at. The LG browser's behaviour is GA-3, at G0a.
- Everything the real self-test adds (`QA-05`): the test-mode build, worker + IndexedDB, the 2,000-item category, focus timings, Back through the trap.

## GT-4: key 461 through Playwright

**What it does** (`tools/smoke-key-461/gt4.ts`): in Playwright 1.65.1's headless Chromium, on the same key page: (1) `page.keyboard.press` for the D-pad and Enter; (2) `page.keyboard.press` for `GoBack`, `BrowserBack` and `Unidentified`, the names a helper might try for Back (INFO); (3) a CDP session from `page.context().newCDPSession(page)` sending `Input.dispatchKeyEvent` with `windowsVirtualKeyCode: 461`, bare and with `key: "GoBack"`, which is the GT-4 criterion; (4) the fallback, a synthetic `KeyboardEvent` with `keyCode: 461`, recorded with its limits (INFO).

**Commands**
```sh
pnpm dlx playwright@1.65.1 install chromium   # once per machine (toolchain-lock, "Laptop setup")
pnpm smoke:key-461                            # node tools/smoke-key-461/gt4.ts; exit 0 PASS, 1 FAIL, 2 error
```

**Output** (about 1 s):
```text
GT-4 (Playwright delivers keyCode 461)
  playwright 1.65.1, browser 159.0.8154.6
  user agent Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.8154.6 Safari/537.36
  PASS  page.keyboard ArrowUp: keydown key="ArrowUp" code="ArrowUp" keyCode=38 which=38 trusted
  PASS  page.keyboard ArrowDown: keydown key="ArrowDown" code="ArrowDown" keyCode=40 which=40 trusted
  PASS  page.keyboard ArrowLeft: keydown key="ArrowLeft" code="ArrowLeft" keyCode=37 which=37 trusted
  PASS  page.keyboard ArrowRight: keydown key="ArrowRight" code="ArrowRight" keyCode=39 which=39 trusted
  PASS  page.keyboard Enter: keydown key="Enter" code="Enter" keyCode=13 which=13 trusted
  INFO  page.keyboard can name keyCode 461: no; GoBack: refused (keyboard.press: Unknown key: "GoBack"); BrowserBack: refused (keyboard.press: Unknown key: "BrowserBack"); Unidentified: refused (keyboard.press: Unknown key: "Unidentified")
  PASS  CDP Input.dispatchKeyEvent LG Back (461): keydown key="" code="" keyCode=461 which=461 trusted
  PASS  CDP Input.dispatchKeyEvent LG Back (461) with key "GoBack": keydown key="GoBack" code="" keyCode=461 which=461 trusted
  INFO  fallback: synthetic KeyboardEvent with keyCode 461: the page saw keydown key="GoBack" keyCode=461 isTrusted=false; a script-made event: no browser default action, a keyup only if the test sends one too, and isTrusted tells it apart
  PASS  no CSP violation: 0 violation(s)
GT-4 (Playwright delivers keyCode 461) PASS
```

**Findings**
1. **`page.keyboard` can't produce 461.** Its key names come from a US keyboard layout; every Back candidate fails with `Unknown key`. The remote helper must send `back` through a CDP session, exactly as 04 §6.5 plans.
2. **The CDP session path works:** the page gets a trusted `keydown` and `keyup` with `keyCode`/`which` 461. With no `key` parameter, `key` is `""`; with `key: "GoBack"` it is `"GoBack"`. Which one the LG browser reports is G0-1's key log, so the helper should send whatever `WOS-01` records for the LG profile.
3. **For the `InputSource` (PLT, FE-1):** a 461 with `key ""` must fall back to `kc:461` (03 §3.4.6 says "by `KeyboardEvent.key`, else `kc:<keyCode>`"), so the normaliser has to treat `""` like a missing key, and `"Unidentified"` too.
4. **The synthetic fallback works in Chromium but isn't a key press:** Chromium honours the legacy `keyCode`/`which` members of the event's init dictionary, so a listener sees `keyCode 461`. But `isTrusted` is `false`, the browser runs no default action for it, and a `keyup` arrives only if the test dispatches one too. It doesn't go through the browser's input pipeline, so it proves nothing about key delivery. It isn't needed as long as CDP works.
5. **CDP sessions exist only in Chromium.** The `desktop-firefox` and `iphone-webkit` projects can't send 461. They don't need to: desktop Back is Escape and the iPhone's is touch (04 §6.5).

**Not checked (UNVERIFIED)**
- `@playwright/test` (added by `QA-03`) instead of the `playwright` library: the same CDP API is expected.
- Whether Playwright's Firefox or WebKit honour `keyCode` in a synthetic event's init dictionary: their browsers aren't installed on the laptop.

## Nightly wiring
Neither check is part of `pnpm verify`. Both run every night in `nightly.yml`'s `chromium-79-self-test` job (`pnpm smoke:old-chromium`, then `pnpm smoke:key-461`) until `QA-05` replaces GT-1 with the real self-test and `QA-03`'s E2E specs cover GT-4's path. Both passed in CI for the first time in GitHub Actions "Nightly" run 47971136855 (2026-12-08).
```yaml
  chromium-79-self-test:
    name: Chromium 79 engine floor (G16; GT-1 and GT-4 until QA-05)
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - name: Check out
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Set up the workspace
        uses: ./.github/actions/setup
      - name: GT-1, Chromium 79 headless with CDP keys (downloads ~124 MB each night)
        run: pnpm smoke:old-chromium
      - name: Install Playwright Chromium
        timeout-minutes: 5
        run: tools/playwright-chromium.sh
      - name: GT-4, key 461 through a Playwright CDP session
        run: pnpm smoke:key-461
```
