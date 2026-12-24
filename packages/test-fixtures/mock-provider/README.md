# Mock Xtream provider (QA-02, QA-02b)

A small Node HTTP server that behaves like an Xtream panel and its stream edge, on a loopback address only, for tests, test-mode builds and browser checks (`docs/04` §6.4). What it serves, the settings and the control API are described at the top of `server.ts` and in `config.ts`; the synthetic media in `media/README.md`. It never prints or logs a URL.

## One mock

```sh
pnpm mock:provider                 # http://127.0.0.1:8899, account USER / PASS, the standard catalogue
pnpm mock:provider --port 0        # any free port (printed)
pnpm mock:provider --help          # every option
```

The standard catalogue is the hand-written fixtures (`xtream/`) and QA-04's generated catalogue. In tests: `const mock = await startMockProvider(options)`.

Control API, on the mock's own port, open to any origin:

| Request | What it does |
| --- | --- |
| `GET /__mock/state` | settings, counters, streams and the request log (never a credential) |
| `POST /__mock/config` | changes any setting: `{"busy": true}` |
| `POST /__mock/use` | adds a scenario: `{"scenario": "expired", "options": {"times": 1}}` |
| `POST /__mock/reset` | back to the start settings; no streams, counters or log |

A panel whose API redirects (`CMP-03a`): `{"redirectApi": "http://localhost:8899"}` sends every `player_api.php` call that comes to `127.0.0.1` to the same call at `localhost`, where the same mock answers it.

## Several accounts (QA-02b)

For the several-accounts work (ADR-0020, OD-14 item 4, OD-15) the mock runs **one instance per account, each on its own loopback port**, with its own catalogue and its own placeholder account. That is the simpler set-up for browser checks: each account is another provider address, as with two real providers, so the app gives it its own library and its own connections, and each mock's own control API sets that account's state. Nothing on one port changes another.

```sh
pnpm mock:provider --accounts a,b,c            # 8899, 8900, 8901
pnpm mock:provider --accounts a,b --port 9100  # 9100, 9101
pnpm mock:provider --catalogue b               # account b alone, on 8899
```

| Catalogue | Address (default) | User name | Password | Nickname to type |
| --- | --- | --- | --- | --- |
| `a` | `http://127.0.0.1:8899` | `USER` | `PASS` | Example A |
| `b` | `http://127.0.0.1:8900` | `USER2` | `PASS2` | Example B |
| `c` | `http://127.0.0.1:8901` | `USER3` | `PASS3` | Example C |

Every other option (`--second-stream`, `--hold-ms`, …) applies to each mock. In tests: `const [a, b, c] = await startMockAccounts(['a', 'b', 'c'])` (free ports), then `b.configure({ busy: true })`.

### A browser check

1. Start the three mocks as above, and the web app on another loopback port (a dev or test-mode build).
2. In the app, add each account from the table: server address, user name, password, and the nickname, so every screen names the account.
3. Set an account's state on its own port, then play:

```sh
# account b: in use on another screen (ACCOUNT_BUSY)
curl -X POST http://127.0.0.1:8900/__mock/config -d '{"busy": true}'
# account c: expired (the account check says Expired, its lists fail as ACCOUNT_EXPIRED)
curl -X POST http://127.0.0.1:8901/__mock/config -d '{"accountState": "expired"}'
# account a: the channel "Example Info" (611001) fails, 404 by default, 503 here
curl -X POST http://127.0.0.1:8899/__mock/config -d '{"failStreams": ["611001"], "failStatus": 503}'
# what account a saw: counters, streams, requests
curl http://127.0.0.1:8899/__mock/state
# back to normal
curl -X POST http://127.0.0.1:8900/__mock/reset
```

### The per-account settings

| Setting | Default | What the account's panel does |
| --- | --- | --- |
| `busy` | `false` | Another screen holds every connection: each new stream is refused as `secondStream` says (403 by default, and 403 for `allow`), while the account check answers Active, so the classifier reads `ACCOUNT_BUSY`. A stream already holding its connection plays on. |
| `accountState` | `active` | `expired`, `disabled` or `banned`: that account fixture answers every `player_api.php` call (lists and details too, read as `ACCOUNT_EXPIRED` or `ACCOUNT_DISABLED`), and every stream and token request gets 403. UNVERIFIED which real panels answer a list call that way. |
| `failStreams` | `[]` | Stream IDs (a channel's or film's `stream_id`, an episode's `id`) whose stream URL answers `failStatus` instead of the 302; a stream of one already playing fails at its next request (a live playlist reload, a film byte range). |
| `failStatus` | `404` | 400 to 599. hls.js reads 404 as `TITLE_REMOVED` and 5xx as `PROVIDER_DOWN`; html5 sees no status, so an Active account's failure reads as `ACCOUNT_BUSY` (ADR-0020 §3.8, UNVERIFIED on real panels). |
| `hevcStreams` | `[]` | Film IDs whose `.mp4` is `vod-hevc.mp4`, an HEVC picture and AAC sound: a browser with no HEVC decoder plays the sound alone and reports no error (`CORE-20`). |

With an account catalogue, a stream ID that catalogue doesn't have answers 404, so a stream asked of the wrong account shows. Refusals for these reasons count in `failedStreams`; connection refusals in `streamRefusals`. A scenario added with `use()` still answers before `accountState`.

### The catalogues

`accounts/catalogues.ts` holds them, with placeholder names only ("Example …", the Arabic "مثال"). Each item's `work` is the ground truth: items with the same `work` are the same channel, film or series. `copiesOf(work)` lists every copy, and `MOCK_CASES` names each case with the level ADR-0020 §2.3 gives it (UNVERIFIED until `CORE-19b` runs on these names).

| Account | Live categories | Film categories | Series categories |
| --- | --- | --- | --- |
| a | `FR \| Example News`, `FR \| Example Sports`, `DE \| Example Sports`, `AR \| أخبار مثال`, `Example Kids \| أطفال مثال`, `Example Tunisia تونس` | `FR \| Example Films`, `Example Films [مترجم]`, `EN \| Example Movies`, `أفلام مثال عربية` | `FR \| Example Séries`, `EN \| Example Series` |
| b | `fr - EXAMPLE NEWS`, `France Example Sports`, `Example Sports HD`, `اخبار مثال عربي`, `Example Tunisia تونس` | `French Example Films`, `English Example Movies` | `FR: Example Series`, `English Example Series` |
| c | `French Example News`, `Example Sports \| رياضة مثال`, `DE \| Example Sports`, `AR - أخبار مثال`, `Example Kids \| أطفال مثال` | `FR \| EXAMPLE FILMS`, `France Example Films`, `Example Films [مترجم]`, `افلام مثال عربيه` | `FR \| Example Séries` |

| Case | Example IDs (a / b / c) | What it is |
| --- | --- | --- |
| The same channel everywhere | Example Info: 611001 / 621001, 621002 / 631001 | `FR: … HD`, `… FHD`, `\|FR\| …`: exact |
| A tie | b's 621001 (`HD`) and 621002 (`FHD`) | two exact candidates in one account, provider order |
| Another feed | `Example Info +1`: 611002 / none / 631002 | "+1" is a word: not "Example Info" |
| Accents and case | `Example Débats` 611003 / `EXAMPLE DEBATS HD` 621003 / 631003 | they fold |
| Another language | Night Story: 614101 (VOSTFR) / 624004 (French category) / 634201 (`[مترجم]`) | a and b differ; a and c are exact |
| Year unknown | Petit Film: 614004 (none) / 624003 (2010) | likely |
| Year in the name | Grand Film: 614001 / 624001 (`[MULTI] 2021`) / 634001 (`4K (2021)`) | exact |
| The ambiguous pair | 614003 `Example Voyage (1984)` / 624005 `EXAMPLE VOYAGE` | one folded title, one year unknown: likely, yet b's copy is c's 2019 film (634002) |
| A remake | 614003 (1984) / 634002 (2019) | two known years: no candidate |
| Arabic letter forms | قناة مثال الأولى: 611301 / 621301 / 631301 | أ/ا and ة/ه fold |
| Mixed script | `Example Tunis \| قناة تونس مثال`: 611501 / 621401 | with and without HD |
| One account only | 611005, 614005 (a); 621302, 624203 (b) | not in the other accounts |
| A category that misses | Étrange in c (634101, `France Example Films`); Sport 3 in b (621201, `Example Sports HD`) | the matching category doesn't hold them: not found |
| Another container | Étrange: 614002 is MKV, 624002 and 634101 are MP4 | a format failure may play elsewhere |
| Episodes | Saga 617001 / 627001 / 637001; Detective 617101 / 627101 | b has a third Saga season and lacks Detective S1E3; an episode's ID is the series ID, the season and the number (627001302 is S3E2) |

Short EPGs follow the clock (one programme an hour from the current UTC hour), with the same titles for the same channel in every account.
