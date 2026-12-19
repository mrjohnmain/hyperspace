# Testing HyperSpace

Everything here runs on your own computer. The automated tests need nothing but `npm install`
(and, once, the Playwright browsers). Trying sign-in, friends and email by hand needs a Google
OAuth client and, if you want real emails, a local mail catcher.

## The automated tests

| Command | What it runs | How long |
| --- | --- | --- |
| `npm run typecheck` | TypeScript over everything, tests included | seconds; varies |
| `npm test` | Unit tests (Vitest, in `tests/unit/`) | seconds to tens of seconds; ~50 s in one audited container, not a one-second guarantee |
| `npm run test:watch` | Unit tests, again on every save | |
| `npm run test:coverage` | Unit tests (Vitest) with V8 coverage, the global ratchet and per-file gates below | longer than unit run |
| `npm run test:e2e` | End-to-end tests (Playwright) in Chromium and, for `firefox.spec.ts`, Firefox | historically ~25–37 min in this workspace |
| `npm run test:all` | Typecheck, unit tests, then end-to-end | as above plus unit/typecheck |
| `npm run build` | The production build: typecheck, the client, and `dist/server.js` | ~15 s in one audited container; varies |

Those are environment observations, not promises; this Alpha has no lint script. Use `npm run typecheck` for TypeScript and the builds/tests above. The current Vitest config sets `testTimeout: 10000` (10 seconds per unit test), raised from an earlier five-second limit for heavy world-generation cases; that is a timeout budget, not a claim any machine will finish in ten seconds, and not a performance measurement. Playwright’s configured default is 60 seconds per test, while several integration fixtures raise their own timeout to 180–240 seconds.

Before the first end-to-end run: `npx playwright install chromium firefox`.

### Running part of it

```sh
npx vitest run tests/unit/layout-clusters.test.ts      # one unit test file
npx vitest run -t "keeps the villages well apart"      # unit tests whose name matches
npx playwright test --project=chromium                 # end-to-end, Chromium only (skips Firefox)
npx playwright test --project=chromium -g "other villages"   # end-to-end tests whose name matches
npx playwright test --project=firefox                  # just the Firefox checks
npx playwright show-report                             # the last run's report, with traces of failures
```

## Forms, Ajax and fixture-shop coverage

The ordinary form browser/unit coverage lives alongside the rest of the suite, not behind a separate command. For the integrated cabin/forms milestone, the most direct browser check is:

```sh
npx playwright test --project=chromium intelligent-integration.spec.ts
```

That spec serves the deterministic **Fieldfare Market** shop from `tests/e2e/shopFixture.ts` through the usual fixture server (`tests/e2e/fixtureServer.ts`) and drives the production app in Chromium with software WebGL. Fieldfare Market is an invented grocery-style test market, not Tesco, not a retailer, and not a source of real catalogue/basket/checkout behaviour. Its cases include:

- the home room’s product, price, stock and fragment content; category-diverse doors, with Basket views kept as content and Add/account/checkout links not turned into ordinary doors or hatches; and the menu overflow board at the front of the first wall run, followed by a ray activation of one overflow link;
- a thin fixture page keeping that overflow board first;
- a focused GET Search taking the podium while a detail-rich filter Search stays a hoisted wall panel (measured below the 95% podium-scale minimum, about 90% in this fixture), real filter/search interaction by ray, submission, and products narrowed in the results cabin;
- a supported single POST Add winning the podium over a hoisted Search, quantity editing, native basket outcome and Basket page;
- HUD typing: real desktop hidden-input activation/typing, one HUD key edit sharing the caret, Enter through the same submission path, and a results room whose Search stays on the wall;
- Development mode’s actual **Original** and **Decisions** HUD buttons, source/decisions panels, transparency pointer/keyboard behavior, content filtering and live form attention;
- GET-outcome fixtures: script-only SPA content staying in the current room with the form/history/values and a no-results message; mixed SSR results with a JavaScript note entering one new cabin; and unchanged SSR content staying rather than opening an identical results room.

Each case sets its own 180-second timeout and runs serially under Playwright’s single-worker config; the file is not a quick smoke test, and a pass is evidence for those fixture scenarios in that run, not for every Chromium, site, or later change. The standalone files below cover more of the same surfaces independently, including keyboard and development cases that are not all repeated in the integrated spec.

```sh
npx playwright test --project=chromium forms.spec.ts formsOutcome.spec.ts hud-keyboard.spec.ts development.spec.ts
```

- `tests/e2e/forms.spec.ts` runs real Chromium/software-WebGL against the deterministic fixture shop (`tests/e2e/shopFixture.ts`, served by the same fixture server): product podium Add to basket and basket page, search and filter forms, native full-page submission, Ajax staying in the room with basket/state refresh, both success and error messaging, validation and an endless inline handler being cut off, and form interactions. This is earlier feature coverage, not the integrated cabin suite above. In the final focused Chromium work, six fixture form tests passed and the typing test failed for a test-seam reason (it forced the whole XR state, which also moved ray assembly); after narrowing the seam to text activation, the typing test passed on rerun, giving 7/7 across those runs, not one uninterrupted all-green invocation. These are local fixture sites, not a third-party basket guarantee.
- `tests/unit/form*.test.ts`, especially `formBehaviour.test.ts`, cover the execution-cap behaviour: a truncated snapshot detection list built before caps from inline `on*` attributes around each form, native validation running before the behaviour refusal, target handlers blocking submit/click/reset/change with values kept and no confirm/network/navigation, handler-free capped forms using native GET/POST/reset/state behaviour, script-registered-only behaviour being missed and disclosed by fallback rather than run, and non-truncated pages keeping isolated fail-closed behaviour.
- `formController.test.ts`, `formRuntime.test.ts`, `formLayout.test.ts`, `formPatterns.test.ts`, `formLazy.test.ts` and the executor/proxy test files cover state, successful controls, layout, validation/pattern budgets, submission/Ajax outcomes, redirects, isolation and failure behaviour where they apply; `executor-network.test.ts` and `siteFetch.test.ts` exercise execution network and the proxy’s redirect/header/jar contract. Check the files for exact cases rather than treating this list as exhaustive.

Form behaviour is Chromium-covered; Firefox runs only `firefox.spec.ts` (currently what differs in page layout/CSP behaviour), not the form suite, HUD keyboard or development suite. Chromium form cases include desktop activation of the real hidden input/textarea, the HUD keyboard showing that field’s value and caret, HUD and physical typing sharing one state/caret, Shift/Symbols, textareas’ Enter-as-newline, Done committing without sending, Enter submitting, caret/Clear/Backspace keys, pointer-down not stealing focus, narrow-window key layout, non-text activation leaving editing, and reload/leaving hiding the keyboard. A headset-typing case sets `?debug`’s `setHeadsetTextEntry(true)`, which steers text activation into the headset branch while leaving ordinary desktop aiming/rendering in place, aims at a text control on the fixture page, activates it through the ray path, and edits through DOM/ray keys. Development cases include config-off absence, distinct HUD buttons used through mouse and ray paths, panel switching, transparency by pointer and keyboard, panel reset/reload, and real decisions/form attention. Outcome cases go beyond the three integrated ones: SSR results and Enter into one cabin/history entry, script-only/noscript/loading/empty answers staying with values, 403/500/soft-problem answers naming the problem, identical and redirect-identical content staying, honest no-results with a noscript note and image-only/form-only results entering, network failures staying with a caught-up message, hidden-token changes not counting as new, and cross-origin GET confirmation followed by either entering target results or staying for a script-only reply.

These are browser tests through the debug seam, not a WebXR session, physical controller, device keyboard, performance/comfort run, or cross-browser headset claim. The DOM Overlay handed to WebXR is requested as an optional feature, but the automated tests do not prove that any real headset browser grants it: a desktop/presenting seam can show DOM content without a headset having granted overlay, and no physical headset has validated the keyboard or panels. A real headset remains manual verification; painted podium keys are the tested fallback/compat path, not evidence of headset usability.

### Merged follow-up behavior: real Chromium runs

On 18 December 2026, after merging the avatar, intelligent-trail, Development/keyboard and formatting work, `npm run typecheck` and `npm run test:coverage` passed (112 files/3,749 tests) and the production `build` passed. Then these fixture/built-app Chromium runs passed against that integrated tree (software WebGL, single worker, `?debug` where used):

- Development: config-off absence with the keyboard still present; distinct Original/Decisions buttons through real mouse and centre-ray paths; original inert sandboxed source; decisions diagnostics; transparency by pointer and keyboard; panel reset/reopen; reload; and **the shipped `public/config.json` without any routed override** exposing both buttons and toggling Decisions from the HUD. The default is therefore tested as deployed, not merely forced on by the harness.
- HUD keyboard: seven existing/expanded cases, including physical typing + HUD keys sharing one caret, Shift/Symbols, narrow targets, non-text/leaving, headset seam, textarea, and a new default-on integration case: the Transparency range is visible at 25%, pointer input moves it and restyles the backing, Home/ArrowRight/End stay with the range, an editing key returns focus and edits the real field once, a layer repaint preserves the value, and a new edit session resets to 25%. This tests the merged DOM contract, not physical hardware or an actual DOM Overlay grant.
- Avatars: 16 cases in 7.3 minutes, covering ray door activation, selecting every profession plus None, room entry/far entry, the Settings fieldset (focus/visit-only/reload/deselect), account adoption/persistence/deletion, quota failure, narrow/short layouts, a simulated XR presentation seam, room/outdoor collision shortening and first-person fallback, group reuse/replacement/disposal, reload, and ray exclusion of avatar pixels. Screenshots are captured under `test-results/` on each run; these headless checks are not measurements of comfort, body tracking, other-person views or real headsets.
- Intelligent breadcrumbs: 18 cases in `history-app.spec.ts`, including resets, repeated Search/Add replacement, distinct POST forms, landing-page duplicate precedence, Ajax refresh/GET, validation/stay/failure behavior, browser Back, grouped search-section return doors, page replacement, title clearing, rooms and failure recovery; plus nine HUD/breadcrumb cases in `browser.spec.ts` after the trail change and two fresh screenshot-capture tests for multi-step/reset/mobile and repeated-form results. These exercise fixture cabins through the actual App/controller paths, not a browser History API, account-server synchronization beyond the separately tested persistence contract, or a real site.
- Formatting/pages/forms: `format.spec.ts` passed against a local added-confirmation fixture, asserting a blue filled, naturally sized, bounded cart-view CTA reaches the room, its full painted box is a real link hotspot, and activation through the padded right edge lands in the local fixture cart at depth 2; plus forms/formsOutcome/intelligent-integration runs (36 passed, one older capture test skipped by default) covering basket, search/filter, validation, Ajax, outcomes, podium behavior and Development panels. Assertions and local activation are not a live Adafruit purchase, real Added page guarantee, site-wide CSS conformance or accessibility audit.
- Integrated browser subsets: `intelligent-integration.spec.ts`, `forms.spec.ts`, `formsOutcome.spec.ts`, `development.spec.ts`, `hud-keyboard.spec.ts`, `format.spec.ts`, various browser regions passed, including the layout-sensitive HUD and breadcrumb blocks.

A separate full `browser.spec.ts` run on 18 December 2026 reached **223 passed, 1 failed and 0 skipped in 33.4 minutes** on Chromium/software WebGL. The one failure was `following links › an inline link on a poster can be followed`: it expected the pre-trail-integration location `…/alpha/gear.html#boots`, while the new trail deliberately stores and reports the canonical page identity without a fragment (`…/alpha/gear.html`). This is a semantic migration, not an unexplained timeout or ignored failure. `browser.spec.ts` now asserts the canonical page and that focused test passed on rerun (12.3 s / about 23 s command wall time). The other 223 tests passed in that full run before that spec-only expectation change; the whole browser suite was not rerun as one uninterrupted invocation after it. This does not make the canonical contract a claim that HyperSpace scrolls to an in-page anchor or supports every fragment URL semantic; it means fragments are not separate cabin/history entries. It is also not Firefox/Safari/WebKit, a real site, or comprehensive accessibility/performance evidence.

Additional fresh screenshot/behavior evidence is emitted by `avatars.spec.ts`, `history-screenshots.spec.ts` and the local review capture run in `test-results/` when those files are executed (images are cleared by later Playwright runs unless copied out). The reviewed follow-up images were inspected as actual pixels, not inferred from DOM state: landscape spawn for all five avatars plus None, each avatar at room entry, Settings selections, a simulated XR-hidden view, ray-door overlap cases, and replacement/disposal; Development decisions/original panels at 0 Transparency; keyboard at 25 and 100 Transparency; the formatted added-confirmation CTA and local cart arrival; multi-step/reset/mobile trails and repeated-form results. These are SwiftShader captures under test desktop Chromium, not image-recognition assertions, physical-headset views, or a guarantee of readable small text everywhere.

The Playwright init scripts in these specs were also made tolerant of Development’s sandboxed Original-page iframe. That change is test-side: it stops test-only splash/storage setup from throwing inside a frame deliberately denied storage, so an expected fixture artifact is not mistaken for an application error. It does not grant the iframe storage, allow scripts, or suppress page/application errors reported by tests.

### Coverage: unit suite, ratchet and limits

`npm run test:coverage` runs Vitest with V8 coverage over `src/**/*.ts` and `server/**/*.ts`, excluding `src/main.ts`. It is a ratchet for this milestone, not a 99% whole-repository result and not input from the browser tests: Playwright/integration execution, assertions and screenshots are behavior evidence, but none of those lines count toward this coverage report.

The configured global thresholds are **statements 83, branches 75, functions 83, lines 86**. On the fresh follow-up run after the merged avatar/history/formatting/keyboard work, the measured result was **84.43% statements** (21,705/25,706), **76.96% branches** (12,739/16,551), **84.40% functions** (3,431/4,065) and **86.94% lines** (18,375/21,133). Treat these as the measurement on that code, not a promise about future edits; the command fails when a threshold is missed.

Separately, each of these new or substantially new logic modules must stay at **≥99%** for statements, branches, functions and lines:

- `src/site/navigation.ts`, `src/site/intelligence.ts`, `src/layout/pagePlan.ts`, `src/layout/feature.ts`, `src/site/linkFilter.ts`
- `src/layout/blockFormat.ts`, `src/layout/pageAction.ts`
- `src/app/formOutcome.ts`, `src/app/hudKeyboard.ts`, `src/app/development.ts`, `src/app/hudOverlay.ts`
- `src/app/historyTrail.ts`, `src/app/navigator.ts`, `src/app/trailUses.ts`
- the avatar catalog, contract, registry, parts, view, each profession adapter, and the avatar choice/runtime/collision/camera/settings modules (see `vite.config.ts`)

These are per-file floors, not a 99% whole-repository result and not evidence that every browser path executed.

The fresh unit run for the merged follow-up work was **112 test files, 3,749 tests, all passing**, alongside a clean TypeScript check and the gates above. That does not mean “99% coverage”: a literal at-least-99% repository-wide target was not met and never has been. Meeting it would need an agreed scope and a separate, much larger program over big currently unmeasured/low-covered application, canvas, renderer, Worker and server-entry surfaces; these milestones offer a ratchet plus per-file gates instead.

The deeper narrative — Tesco investigation result, Fieldfare Market fixture status, design decisions, integrated scenarios, post-integration live smoke, limitations and recommended next steps — is in [CABIN-FORMS-REPORT.md](CABIN-FORMS-REPORT.md). Use that alongside this command/run log, not as a live-site guarantee.

### Integration and development screenshot captures

`npx playwright test --project=chromium intelligent-integration.spec.ts` writes each test’s screenshots under Playwright’s `testInfo.outputPath`, normally `test-results/intelligent-integration-…/`. At the time of the forms/cabin milestone the saved Chromium run reported `passed` in `test-results/.last-run.json` (later follow-up runs overwrite that file; see the merged follow-up section below for current evidence), and the historical output folders included `intel-home-entry.png`, `intel-home-entrance-board.png`, `intel-thin-frontpage.png`, `intel-hud-keyboard-cable.png`, `intel-results-room.png`, `intel-filter-panel-before/applied.png`, `intel-results-wall-filters.png`, `intel-product-podium.png`, `intel-basket-after-add.png`, `development-original-source.png`, `development-transparency-100.png`, `development-decisions.png`, `intel-outcome-stay-spa.png`, `intel-outcome-noscript-enter.png` and `intel-outcome-unchanged-same.png`, among others. Those are local SwiftShader captures at 1600×900, not public assets, and they show test fixture pages in that run.

The public site also includes later reviewed follow-up images with the same large/small naming: `keyboard-transparency.jpg(-800.jpg)` (a current keyboard with its Transparency slider), `avatar-doctor.jpg(-800.jpg)` (desktop third-person Doctor) and `avatar-settings.jpg(-800.jpg)` (the Landscape avatar fieldset). The forms-milestone files remain as described.

To regenerate the follow-up review captures (not assertions, and not automatically site assets):

```sh
CAPTURE_FOLLOWUP=1 npx playwright test --project=chromium capture-followup.spec.ts
```

That opt-in spec writes `final-development-decisions.png`, `final-development-original.png`, `final-keyboard-transparency-25.png`, `final-keyboard-transparency-100.png`, `final-format-cta.png` and `final-format-after-cart.png` under `test-results/`. It uses the shipped Development-on configuration unless a case deliberately changes transparency; the format case activates into the local `format-cart.html` fixture. Inspect and, if wanted, copy reviewed outputs yourself; general tests clear `test-results/` between Playwright invocations.

The public site includes the forms-milestone reviewed files named `forms-cabin.jpg` / `forms-cabin-800.jpg`, `forms-keyboard.jpg` / `forms-keyboard-800.jpg`, `forms-results.jpg` / `forms-results-800.jpg`, and `forms-development.jpg` / `forms-development-800.jpg` under `public/site/images/`. They are full screenshots (1600×900) with 800×450 small versions, copied from the Fieldfare Market integration runs after visual review and image optimisation, not generated by the site build. `forms-cabin.jpg` is the cabin overview; `forms-keyboard.jpg` is Search with the HUD keyboard; `forms-results.jpg` is the filter-rich wall Search results cabin; `forms-development.jpg` is the real Decisions panel in Development mode. If regenerating evidence, run the integration spec, inspect the newly written `test-results/intelligent-integration-…/*.png` against the scenarios and sizes, then replace only files you have deliberately reviewed; different run images/builds may differ. Do not copy development captures that show real personal/site content; use invented fixture pages and label them as such, never as Tesco or another retailer. `capture-forms.spec.ts` remains the older, opt-in product/basket/results fixture capture path described below.

### Optional live Adafruit assessment

These tests are skipped unless explicitly enabled because they need Internet access and can create state on a third party’s site. They aren’t CI and don’t prove current Adafruit behaviour beyond what they observe.

```sh
# Read-only: search/filter page, then product page; 1600x900, screenshots under test-results/
LIVE_ADAFRUIT=1 npx playwright test --project=chromium live-adafruit.spec.ts

# Also add ONE smallest priced item to a real anonymous Adafruit basket: product 3922,
# a $0.95 cable. No checkout, payment or sign-in. Use only if you intend a real basket addition.
LIVE_ADAFRUIT=1 LIVE_ADAFRUIT_ADD=1 npx playwright test --project=chromium live-adafruit.spec.ts
```

`LIVE_ADAFRUIT=1` runs the fixtures’ live counterparts against `https://www.adafruit.com/search?q=pico`, `/product/3922` and `/shopping_cart`. Searching and submitting a filter are exercised by opening/using those real pages; this is not an assertion that the filter necessarily narrows the result count, because the Availability controls can already be selected (the captured filter URL includes both in-stock and out-of-stock selections). Add/basket behaviour may write to a real anonymous basket only with `LIVE_ADAFRUIT_ADD=1`. The product test checks the added outcome and then opens the basket; don’t run it to “try it out”. `LIVE_CAPTURE=1` additionally saves product/podium screenshots alongside the other output. Output is under Playwright’s `test-results/` for these tests unless your reporter configuration changes it; look there for `adafruit-search.png`, `adafruit-filtered.png`, `adafruit-product.png`, `adafruit-added.png`, etc.

Two earlier optional/live runs passed search/filter and product/add-basket with page URL/title/content assertions and screenshots; other runs failed on 403 resource console errors or products/tests changed. Those checks predate the final integration changes and were not rerun as a whole after them. That is evidence for the dated Alpha assessment, not a stable service contract, current Adafruit behavior, or a guarantee for another retailer. Under the current capped-page rule, large Adafruit catalogue pages are truncated and supported Add/search/filter forms use native submission with the “too large or complex … scripts and custom validation code don’t run” notice; a form with a detected inline handler is refused instead. John Lewis imagery in the site came from earlier development, did not prove forms/checkout, and did not respond reliably in our environment; Adafruit is the forms assessment target, not a guarantee for either retailer.

### Live assessment policy, comparative sites and the Tesco report

Optional live tests are deliberately not CI and are not a general claim about the web after this integration. On **18 December 2026**, after the integrated build, a separate non-CI smoke used ordinary headless Chromium at 1600×900 through `?debug` and Development mode as diagnostics, one fresh context per target, no stealth, no account, no basket add/remove, no checkout/payment/contact/account changes, and public nonpersonal searches only. It inspected actual cabin state (rooms/doors/hatches/posters/forms/runtime/diagnostics) plus screenshots/network; it is not a site contract, load test, accessibility audit, or guarantee for later behavior, other regions/accounts, or hardware. Captures live in `/workdir/scratch/final-live/` (not committed screenshots).

- **Adafruit Home:** 200; two rooms; category-ish/un grouped nav doors, product hatches, room-0 Search podium at 98% face scale, capped-page notice. Actual ray focus + typed HUD `pico` + HUD Enter submitted GET and landed on `Search Results for 'pico' on Adafruit Industries` with products/pagination. Product 3922 separately loaded (POST Add podium, hoisted Search wall panel, notice); Add was never activated/changed and no cart/basket action was made. Earlier basket/product assessment is not rerun evidence for this smoke.
- **GOV.UK:** 200; Home Search podium; only Menu door; real HUD `tax` Enter → `tax - Search - GOV.UK`; results spread across rooms, room 0 dominated by wall filters/Sort order panels, planner diagnostics withheld podium for their size. Outcome observed, filter semantics/content not exhaustively validated.
- **Wikipedia Main Page:** 200; Search podium; no eligible nav doors; real HUD `HyperSpace assessment` (including Shift/Space) → `HyperSpace assessment - Search results - Wikipedia`; result rooms with article posters/forms. No account/edit action.
- **Excalidraw:** 200; only a JavaScript-needed paragraph; one podium-less room, no readable app. **YouTube results:** 200 with large client scripts; zero model blocks, no-JavaScript room. Neither is represented as working client app content.
- Across these, default-view clipping, tiny body/filter text, results/form-first rooms and resource issues were real limitations; door/label/poster results otherwise matched planner diagnostics and no confirmed placement/focus regression was found. Every result is one run in this environment/time.

These are not a live guarantee for Adafruit, GOV.UK, Wikipedia, Excalidraw, YouTube or any later deployment, browser/headset, account/session, region, response, or every form/path. Do not turn a successful read-only Search into support for Add, checkout, account, personalized, filter, Sort, availability, Ajax or basket behavior beyond what that smoke actually did.

A reported Tesco search problem is a reported case, not a measured Tesco result. The checks for that issue found **Tesco’s homepage, category and search pages all answered Akamai 403 Access Denied**: curl, headless Chromium, and headful Chromium with automation/UA exposed, with preview/entry forced where tried, all hit refusal. No real Tesco page content was loaded; no Tesco form was found or submitted; no results were observed; and no Tesco-specific bug was proven fixed or even identified. Normal app bookmark preview received 403 and the hut was hidden for about 24 hours through blocked-sites; forced diagnostic entry rooms had titles such as Access Denied/Error. A report that Tesco site search did not work in HyperSpace could therefore be blocking, an error page, client-rendered content this app cannot present, a general feature gap, or something else; these checks cannot distinguish those. Do not document generic cabin/search/form work as a Tesco fix, Tesco basket/search support, or any Tesco measurement. Fieldfare Market is only an invented fixture for HyperSpace tests, never evidence about Tesco or trademark/product claims.

### Regenerating form screenshots

`capture-forms.spec.ts` is skipped by default and makes screenshots, not assertions:

```sh
CAPTURE_FORMS=1 npx playwright test --project=chromium capture-forms.spec.ts
```

It opens the local fixture product, basket and filtered results pages at 1600×900, interacts through the debug ray helpers, and writes `form-podium.png`, `basket.png` and `results.png` under Playwright’s output directories (normally `test-results/…`). These are deterministic fixture captures for local review, not live Adafruit assessment and not automatically public site assets; don't copy them to `public/` without reviewing what they show and intending to publish them. Read outputs before copying anything; regeneration can reflect deliberate UI changes.

### What the historical broad runs did, and what the integrated work did not

Before this integration, the final unit run after removing a non-portable development probe passed completely: 75 files, 2,738 tests, TypeScript check clean. That is historical, not the current coverage evidence; the integrated unit result is 85 files, 3,243 tests, passing, documented above. Earlier in this work one heavy 120-cabin world-limit test exceeded Vitest’s then-five-second timeout; it passed with a 20-second timeout and in a later complete run. The current config uses a 10-second unit timeout, and world-generation/performance limits remain environment-sensitive rather than product assertions either way. The production build and packaging smoke after the final changes passed (asset requests, correct MIME types, and a dry-run package); that checks serving, not behaviour. The last full Chromium Playwright run supplied before the cap and redirect changes, and well before this integration, consisted of 235 tests: 229 passed, 3 failed and 3 skipped, in about 37 minutes. That is not a final whole-browser suite for the integrated work. Fixture form tests passed 7/7 in that earlier focused evidence. One account/village test passed on retry. Two failures persisted and were not adjudicated as code versus timing/environment:

- `browser.spec.ts` around line 489, “following links › the door really swings before you go in”: an expected busy state after roughly 250 ms and the subsequent screenshot comparison under SwiftShader.
- `browser.spec.ts` around line 1675, “door titles and cache” / refresh titles: local-storage `page-info` was empty when expected to contain Alpha within 5 s.

Those two failures were later adjudicated with traces and fixed as test timing, not product behaviour:

- Door swing: screenshots took about 2.3 s and 4.7 s under SwiftShader, so the old test measured a short-lived busy flag only after seconds had passed (and after the door had opened and the site entered). It now checks busy immediately after activation, then keeps the screenshot comparison and final location assertions.
- Refresh titles: the Alpha fetch reached the fixture at roughly 31.3 s and its CSS at 32.7 s, while the old five-second poll was expiring. It now polls up to 30 s. Both targeted tests passed afterward (2/2, about 40 s including two cold builds).

Don't report the historical 235-test run as all green or as certifying later cap/redirect, cabin-intelligence, keyboard, development or GET-outcome changes. Since then, the integrated work has targeted fixture/browser coverage through `intelligent-integration.spec.ts`, `formsOutcome.spec.ts`, `hud-keyboard.spec.ts`, `development.spec.ts` and related files, with many Chromium checks and screenshots, plus a passing run report for the integrated spec. It has **not** rerun the whole final end-to-end suite after every change, and it has not run those form/development suites in Firefox or on a physical headset. Rerun the relevant section or the full suite on your machine after changes; a fresh pass, when you have one, supersedes this note but doesn't cover real retailers or a real headset. Firefox remains scoped to `firefox.spec.ts`.

### Packaging and asset smoke

`npm run build` typechecks, builds the client to `dist/public`, and bundles the server to `dist/server.js`; form behaviours travel as separate Worker and WebAssembly assets, loaded only when a room uses behaviour or pattern validation. `npm pack` runs the build through `prepack` and produces a tarball with `dist`, the `hyperspace` bin. A useful manual smoke after `npm run build` is to start `PORT=4173 node dist/server.js`, fetch `/app/`, then fetch each emitted file under `dist/public/assets/` from the server and check MIME type/status (`.wasm` should be `application/wasm`). That checks packaging/serving, not form behaviour itself; use the browser tests for that. There is no lint script in `package.json`.

### What the end-to-end tests run against

`playwright.config.ts` starts two servers of its own, so they don't touch anything you have
running:

- **Fixture sites** on `http://127.0.0.1:4610` (the Playwright config passes that port; `fixtureServer.ts` itself reads `FIXTURE_PORT` when run standalone): `tests/e2e/fixtureServer.ts` serves
  `tests/fixtures/` (stand-in websites, a comic, a tag gallery, an RSS feed at
  `/feed/rss.xml`) and a few deliberately misbehaving routes (`/redirect`, `/refuses`,
  `/gateway-error`, …).
- **The app** on `http://127.0.0.1:4611`: a fresh production build, started with
  `VRB_ALLOW_PRIVATE=1` so that its proxy may fetch the fixture sites on localhost. It runs
  without sign-in; the account tests stand in for the server's account routes with
  `page.route`.

The browser uses software WebGL (SwiftShader), so no GPU is needed. The tests reach the app
through a debug surface that only exists with `?debug` in the URL (`window.__vrb`: `state()`,
`aim()`, `activate()`, `jumpTo()`, `setEnvironment()`, `objectsAt()`, …; see
`tests/e2e/helpers.ts`), and their clicks go through the real raycasting.

Only one Vite dev server can run per project. If the end-to-end run says it found another one
(`vite:command-lock`), it's your `npm run dev`: that's fine, Playwright starts the app with its
own production server instead, but a stray dev server from a previous run can be stopped with
`pkill -f "node_modules/.bin/vite"`.

### The MySQL tests

The storage tests run against SQLite in memory every time. To run the same suite against MySQL
as well, point it at a **throwaway** database; it drops HyperSpace's tables in it first.

```sh
docker run --name hyperspace-test-mysql -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=hyperspace_test \
  -p 3307:3306 -d mysql:8
# wait a few seconds for it to start, then
LOG_INN_TEST_MYSQL=mysql://root:root@127.0.0.1:3307/hyperspace_test npx vitest run tests/unit/server-store.test.ts
docker rm -f hyperspace-test-mysql
```

Without Docker: `brew install mysql && brew services start mysql`, create a database for it,
and use `mysql://root@127.0.0.1:3306/<database>`.

### Looking at it yourself

`npm run dev` serves the site with live reload at `http://localhost:5173`, and the app at
`http://localhost:5173/app/`. Add `?debug` to the app's
address for `window.__vrb` in the console, and `?splash` to see the welcome again. To try other
villages without an account, add a feed from **Settings → Feeds** (the cog, bottom right of the
HUD), for instance `https://xkcd.com/atom.xml` or `https://feeds.bbci.co.uk/news/rss.xml`.

Screenshots taken in SwiftShader (as the end-to-end tests are) can show patches of ground with no
texture that a real GPU doesn't: launch Playwright with `channel: 'chrome', headless: false` to
see what a person would.

## Signing in, friends and email on your own computer

Accounts only exist when Google sign-in is set up. These steps set it up for `npm run dev` on
`http://localhost:5173`; nothing here needs a public address or HTTPS.

### 1. A Google OAuth client for localhost

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project (or use
   one), and under **APIs & Services → OAuth consent screen** set it up as **External**, in
   **Testing**. Add every Google account you'll sign in with as a **test user**: two of them, to
   try friends.
2. Under **APIs & Services → Credentials**, **Create credentials → OAuth client ID**, type
   **Web application**, with the authorised redirect URI
   `http://localhost:5173/auth/callback`. (Use `localhost`, not `127.0.0.1`, here and in the
   browser: Google allows plain `http` only for `localhost`, and the address must match
   exactly.)
3. Copy the client ID and secret.

### 2. A local mail catcher (optional)

Without `smtp` settings, every email is written to the dev server's terminal instead, link and
all, which is enough to try the friend flow. To see real emails, run
[Mailpit](https://mailpit.axllent.org/), which accepts any mail sent to it and shows it in a
web page:

```sh
brew install mailpit && mailpit        # or: docker run -d -p 1025:1025 -p 8025:8025 axllent/mailpit
```

Its SMTP server is `localhost:1025`, and the inbox is at `http://localhost:8025`.

### 3. The secrets file

In the project folder, copy `hyperspace.secrets.example.json` to `hyperspace.secrets.json` (Git
ignores it) and fill it in:

```json
{
  "google": { "clientId": "….apps.googleusercontent.com", "clientSecret": "…" },
  "publicUrl": "http://localhost:5173",
  "allowedEmails": [],
  "database": "hyperspace.dev.db",
  "smtp": { "host": "localhost", "port": 1025, "from": "HyperSpace <hello@localhost>" },
  "contactEmail": "you@example.com"
}
```

Leave out `smtp` to have emails written to the terminal instead. Leave out `mysql` to keep
accounts in the SQLite file (`hyperspace.dev.db`, created on first start; delete it to start
again). To try MySQL too, add
`"mysql": { "host": "127.0.0.1", "port": 3307, "user": "root", "password": "root", "database": "hyperspace_dev" }`
with a server like the one in [The MySQL tests](#the-mysql-tests) (create `hyperspace_dev` in it
first). `chmod 600 hyperspace.secrets.json` stops the server warning that others could read it.

Then **restart** `npm run dev`: the settings are read when it starts. Its terminal says where
accounts are kept and how email is sent.

### 4. Trying it

1. Open `http://localhost:5173/app/`. You get the sign-in screen; sign in with the first Google
   account.
2. Open the same address in a **second browser profile or a private window** (each keeps its own
   sign-in), and sign in with the second account.
3. In the first, **Settings → Friends**: invite the second account's address. The invite shows
   under *Sent*.
4. Open the email: in Mailpit (`http://localhost:8025`), or find the
   `http://localhost:5173/friends/confirm?token=…` link in the dev server's terminal. Open that
   link **in the second account's window**. It lands on the app with "Friend added". (Opened while
   signed in as the first account it says it's the wrong account; a link used once, or 7 days
   old, says so too.) The second account can instead accept from **Settings → Friends →
   Received**.
5. Sharing: in the first account, **Settings → Friends**, choose *Share only the ones I choose*,
   then in **Bookmarks** press **Share** on a bookmark or two; or choose *Share all my
   bookmarks*. In the second account a village of the first's shared links appears, signposted,
   with an arm on the fingerpost and an entry under **Places**. It updates within five minutes, or
   at once when Settings closes after a change, or on reload.
6. Unfriending, cancelling and declining invitations are on the same tab.
7. Picking up where you left off: walk somewhere and wait a few seconds (or switch tabs), then
   open the app signed in as the same account in the other window, or clear this browser's site
   data and reload. You start where you were, with the same layout, landscape, speed and ignored
   links, as these are kept with the account (`GET /api/state` in the network panel). Signed out
   (no sign-in set up) they stay in the browser's local storage as before.

The contact form needs no account: post to it from `http://localhost:5173/contact/` and the
message arrives in Mailpit addressed to `contactEmail`, or, without `smtp`, is written to the
dev server's terminal. From the browser console on any page of the site:
`fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', message: 'Hello from the console' }) })`.
A sixth message within the hour is refused.

Things worth checking by hand: an invite to your own address, to someone already a friend, and
more than 10 in a day are refused with a message; `allowedEmails` set to one address turns other
Google accounts away at sign-in.

### Starting afresh

Stop the dev server, delete `hyperspace.dev.db` (and its `-wal` and `-shm` files), and start it
again. To use the app without accounts again, move `hyperspace.secrets.json` aside and restart.
