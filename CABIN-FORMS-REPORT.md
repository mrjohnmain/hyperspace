# Cabin intelligence, form interaction and Development mode — implementation report

HyperSpace Alpha, 18 December 2026. This records the work requested after the first Forms milestone: make form interaction discoverable in real cabins, prioritise navigation/categories/search, avoid displaying controls and content that cannot be useful cabin behaviour, and make those decisions inspectable.

**Bottom line.** The integrated Chromium path now supports this fixture flow end to end: enter an invented grocery-style market cabin → see categorised navigation, content and a Search podium → focus Search through the real ray → type through the visible HUD keyboard and the normal hidden input/textarea in parallel → Enter → results cabin. Detail-rich searches remain usable wall panels instead of being shrunk onto a podium. Unsupported or unreadable GET outcomes keep the form room and say what happened. Supported single-POST product/contact forms keep the podium they had before this work. Development mode can show the page HyperSpace actually read and the decisions it used to build the cabin. Real Tesco content was **not** reached from this environment, so none of this is claimed as Tesco behaviour.

## 1. The reported Tesco problem, and what we could and could not know

A report described Tesco.com category navigation working reasonably, but the product-search input being buried and a search submission appearing to only reload the scene. We kept Tesco as the reporting case, but could not validate it here:

- `https://www.tesco.com/`, a grocery category URL and several search URLs all returned Akamai/EdgeSuite refusal responses, not Tesco HTML: Access Denied / Error, HTTP 403. Curl, headless Chromium and headful Chromium all saw refusal; automation and ordinary User-Agent variants were refused too.
- With a normal bookmark/preview, the built app received that 403, remembered the refusal (about a day in local storage) and hid the Tesco hut. There was no Tesco cabin to enter and no Tesco form to submit.
- In an explicitly diagnostic forced-entry run (preview requests stubbed to 503 while entry requests went through), the real 403 layout became a one-room `Access Denied` building: heading, paragraphs, Home door, no readable grocery content, no categories, no search input, no forms. That proves how the app handles this refusal; it does **not** prove what Tesco would serve a real shopper, how Tesco’s own search form is structured, or why the reported HyperSpace search failed.
- We did not bypass or solve bot checks, use stealth, send credentials, sign in, add to a basket, check out, pay, submit contact/account forms, or interact with a Tesco basket. No Tesco product/category/search page content was accessed.

The likely failure classes for the report—bot blocking, an error page, client-rendered results this script-free room model cannot read, changed page structure, buried forms lost behind later rooms, a successful navigation to a page with no readable result content, or a same-content response that feels like a reload—are covered generically below, but none is a diagnosis of Tesco. If you can provide a saved Tesco page, HAR, screenshot sequence, account-free product/search URLs or a machine/network where ordinary Tesco loads, that would let us test the real structure instead of inferring from it. We would still not bypass access controls.

### What Fieldfare Market is—and is not

The deterministic fixture used for most integration tests is **Fieldfare Market**, a made-up grocery-style test site served locally by `tests/e2e/shopFixture.ts`. It has grouped Food cupboard / Household / Fresh navigation, product/card links, a Search form, filters, product Add forms and issue fixtures. It is not Tesco, not a supermarket, not affiliated with anyone, and not evidence about real product availability, baskets, checkout, prices or search. Screenshot captions and tests label it as a fixture; none should be read as Tesco.

## 2. Design decisions and cabin behaviour

### 2.1 Content has different purposes, not just one reading order

Pages are read into flattened blocks and links, then planned into rooms. The old model had enough structure for prose, pictures, boards and forms, but not for “this is the site’s menu,” “these are category destinations,” “this form is the reason to be on this page,” or “this control cannot be a useful cabin action.” The work adds analysis before room planning rather than another global room-size rule:

- Navigation targets retain an explicit visible menu/category label when the page provides one, and whether a link is marked current. Analysis does not invent categories from URL words.
- Form analysis derives a purpose from roles/labels/actions/field names and related evidence (search, product, cart, checkout, account, newsletter, contact, or generic), with evidence and confidence, not hostnames or perfect semantic understanding.
- Links are assessed as content, account, checkout/payment, basket-changing action, search/utility, file/download or invalid. Basket *views* can be useful content; an Add-to-basket action cannot be treated as an ordinary door just because it is a link. Checkout/payment/account/action links are filtered or deprioritised; personalized pages can preserve account content where that is meaningful.
- Blocks are assessed for duplicates, support status and obvious interface fragments. Empty text and generic chrome such as repeated `Close`, `Loading…`, `×` are dropped; substantive short content, including prices, stock, numbers and product wording, is kept for review rather than deleted by length alone. Consecutive repeated short prose is not automatically duplicate.

The outside/cabin dimensions are unchanged. This changes what gets emphasis, order and placement, not an “entire web page on a wall” exception and not a blanket internal size increase.

### 2.2 Menus, categories and search are entrance priorities

On entry pages, eligible main navigation is planned before reading flow, with paging doors first as before, then a category-diverse order for grouped menus: first of each visible group in order, then further rounds. Flat menus preserve their page order. Primary doors are still capped at eight; the rest are not pushed to the far end of the building. Eligible overflow becomes an entrance-adjacent board at the start of the first wall run, carrying labels, pictures/detail where available and links that open through the same hatch/door path. Group context is carried into board items where the renderer uses it, so a category is not only a filename or heading lost in a list.

This is intentionally not every link on a page as a cabin door. Link validity still matters, duplicate destinations collapse, nested/structure-derived groups depend on faithful page semantics, and a dropdown that only exists as client behaviour may have few or no ordinary links to read. A search box is not represented by inventing a “Search” door; it should be a working form or a content destination, based on the page.

Example from the Fieldfare fixture: Tea & coffee, Pasta & rice and Tins & jars sit under Food cupboard; Fresh includes Milk & dairy, Fruit, Vegetables etc. The entry room’s first door picks span groups rather than taking the first eight in one category, and the overflow board appears beside the entrance with later choices such as Vegetables and frozen items rather than after all the product posters. A real ray activation opened one overflow hatch (`…?q=vegetables`); a separate door ray reached `…?q=tea`. These are fixture results.

### 2.3 Feature content still gets the far wall, now with earlier closure

The feature selection remains “image or opening prose,” kept separate from the reading flow. A product/cabin integration fix closes the leading-copy window at the first non-prose block after prose begins, so a short UI fragment cannot make later prose or a menu board masquerade as the opening. That is a deliberate feature-selection behaviour change: editorial pages whose lead is interrupted by a heading/form/link may choose differently than before. Target unit/integration tests and image captures cover this; it is not a claim every editor would choose the same lead. Feature image/text competes with task forms only through explicit planner priority, not through hostname special-casing.

### 2.4 Navigation/search URLs are not automatically dead actions

A category in a menu may legitimately lead to a search/filter URL. Previous door eligibility treated `/search` as non-content everywhere, which could strip exactly the category doors a retail menu prioritises. The link rule now distinguishes grouped menu destinations, while continuing to reject actions:

- grouped, visible menu category labels leading to search/filter paths can be content/doors;
- flat, ungrouped `/search` links remain non-content;
- empty, whitespace or missing groups do not unlock destination links;
- labels such as Checkout, Pay now, Buy now, Add to Basket, account/login and similar remain actions even inside menus;
- payment/account/auth paths, wiki action targets, files and feeds remain non-content even with `?q=…` or similar; a grouped category name does not launder a checkout/account/file destination;
- basket *views* are still allowed as content, unlike basket-changing actions.

Menu semantics are one coarse visible label per link, not a full breadcrumb/tree model; unusual menu markup, icons, styled-only group headings or client-created menus can still produce few or wrong groups. That is precisely what Development mode’s Decisions panel is for.

## 3. Form priority without pretending every form is the same task

### 3.1 Supported POST tasks keep podium priority

A supported single usable POST form—the existing product Add, contact or similar signal—still gets the podium treatment rather than being demoted because a page also has search. Product/task pages keep their main form as the reason to be in the room, and later rooms retain it. Unsupported forms are not podium material.

### 3.2 Preferred site search can relieve a page without a POST task

Structured search forms get a separate assessment. A useful search needs an enabled, visible, text-like query control, a usable submitter, and search evidence from things like explicit `role="search"`, input type/name (`search`, `q` in appropriate context, `query`, `keywords`, etc.), labels/placeholder/legend/submitter, or Wikipedia’s hidden `Special:Search` marker. Checkbox/filter-only forms are not promoted to site search merely because their action contains `/search`. Multiple candidates are ranked by explicit search-role/type evidence then content order.

On a page with no supported single POST task form, the preferred search can take the podium even as a GET, including results pages with multiple forms. On a page with a supported POST task form, that POST stays primary and a buried/hoisted GET search is placed on an entrance wall panel instead. A search form is moved once, not copied; duplicate later search forms are dropped with diagnostics.

### 3.3 Search is not forced onto an unusable podium

A focused search fits the product-style podium. A filter-rich search may not. `formPodiumPage` produces the actual form page, and `planBuilding` measures how it will be scaled to the fixed podium face. A GET search primary form is kept on the podium only when that scale stays legible (`≥95%`); otherwise it remains a **hoisted entrance wall panel** with full controls, instead of being shrunk into an unreadable lectern. Single POST task forms keep the previous fit/fallback behaviour.

In the fixture, a focused Search page fit at about 98% face scale. The filter-rich Search results page measured about 90%, so its full query/categories/stock/price/sort/Search panel stays on the entrance wall and the podium remains the cabin sign. Integration assertions measure form hotspots/posters and actual activation/submission. This is a threshold, not a promise every long form has ideal scanability; a wall panel can still require approach or reading distance.

### 3.4 Display filtering and unsupported forms

The planner clones/filters display blocks instead of erasing the original page:

- Recognised unsupported/payment/checkout/account/file/password forms are not left as callable podiums. They are replaced in cabin display with a plain, non-control explanation that the Alpha does not support that form; fields and submit buttons are not copied into the page and hidden values are not shown.
- Duplicate forms keep the first in content order when their intent, fields, action, method and submitted state match; later repeats are dropped. Hidden values/names matter for this decision. Forms with genuinely different state remain separate.
- Link grids have invalid/action-only items removed; a grid consisting only of actions is dropped. Prose can retain meaningful words from a low-value link while losing the actionable destination. Mixed grids are trimmed with diagnostics.
- Text fragments that are empty or generic interface chrome are dropped; price/stock/number and meaningful short fragments are kept for review. Structural headings/quotes are retained even if short.

Unsupported detection is heuristic evidence, not a security boundary or a general payment/login guarantee. Recognised card-number, security-code, cardholder, expiry, generic card autocomplete/field, checkout/payment/order action and submitter signals—plus password/file controls—can refuse a form through the existing support path; thresholds/allowances account for legitimate Add-to-Cart/Basket Remove/contact/address forms versus checkout signals. An unrecognised, rephrased, non-English, button-driven or client-handled payment form can still be missed and behave like an ordinary form. Never use HyperSpace for payment or credentials, even when no heuristic objects.

## 4. Form interaction workflow

Example using the Fieldfare fixture after opening its cabin, and equivalent to the live Ada/GOV/Wikipedia search path:

1. Find the Search task. On Home it is on the central podium. On a filter-rich results page it is an entrance wall panel with full fields and the room sign remains a normal room sign. Product pages keep Add to Basket on the podium and put Search on a panel.
2. Activate the text field through the cabin ray (or keyboard focus on desktop). That field—not the whole page—becomes the editing target. On desktop the app focuses its real hidden input or textarea; on a presenting session it keeps room state and uses the headset path. One field is edited at a time.
3. A semi-transparent keyboard appears on a dark semi-transparent background. It shows the current field label, form, required state, value and caret, and shifting layers (letters/Shift/Symbols/digits) plus editing keys such as Space, arrows, Backspace, Clear, Enter and Done. Activating another text field switches the keyboard to that field; leaving to a choice/button/room, navigation/teardown, Enter submission or Done closes it.
4. The physical/system keyboard continues to work in addition. Desktop activation leaves the real hidden input/textarea focused, and HUD keys use pointer-down behaviour that does not steal that focus or duplicate input. In the tested path, typing `Cable` updates the same controller/form state and visible caret once; the HUD edit is applied to the field exactly once. The system path is not a separate fake field and HUD keys do not append twice.
5. Enter submits a single-line form; in a textarea it makes a newline. Done commits and closes without submitting. On desktop, physical Enter in a single-line field follows the same submit path; textarea Enter stays a newline. Buttons/choices do not open the text keyboard.
6. Form state and hidden/CSRF values still exist as in the earlier form model while the building is open. Text/choice changes update that state; the HUD mirrors it, but hidden fields are not shown as readable values. Submitting uses the same existing controls/method/action/behaviour limits as before.

Integration proof: Home/search activation, real typing `Cabl` plus one `e` key → `Cable`/caret 5 with focus and form state agreeing → HUD Enter → one history entry and `Search results for Cable | Fieldfare Market fixture` with product/price/stock. Filter-rich flow: Search wall panel activated by ray, In-stock checkbox and max-price/sort select changes, `inStock=1`, `maxPrice=5`, `sort=price-asc`, four products narrowed to Cable. Product flow: Add podium, HUD Clear then `2`, ray submit, fixture POST/303 to Basket, basket room shows Cable, `$4.50 × 2`, `Total $9.00`. Keyboard specifically also has committed unit/browser coverage for layers, caret, textareas, layout at narrow widths, focus/visibility transitions and system-keyboard sharing; development mode has separate tests. These are automated Chromium ray/seam results, not physical-headset/IME/composition/accessibility-audit evidence.

## 5. GET form submission is not treated as proof the next cabin helped

A GET form submission still goes through the guarded request path and generally navigates, but the result is now classified before teardown/re-entry:

- **Changed readable results enter.** Headings, substantive text/lists/tables/images/forms/link boards, including an honest no-results page with a noscript note, become a new cabin with the entered URL/title and one history entry. A real results list containing a JavaScript note still enters.
- **Unreadable/script-only/empty responses stay.** If the destination has no readable blocks or only disabled-script/loading/boilerplate text, the current cabin stays put, form values are kept, and the room shows a tailored error such as “This page didn’t provide readable results. It may need JavaScript; your entries are still here. Try an ordinary browser.” No useless results building/history entry replaces it.
- **HTTP/problem responses stay.** 403/500/soft problem titles retain the form and name status/problem.
- **Same-content responses stay.** If both pages are readable and significant title/content/link/form/appearance content is identical—including a different query URL or changed hidden CSRF tokens—the user sees “The site returned the same page for this request. No new results or content were shown; your entries are still here.” This deliberately errs against calling an identical room new, but can also keep a genuinely different request whose result template/content looks the same. Visible product/title/link/form changes still enter.
- Loading failure stays similarly, with actual error text, room/values/history/pose intact and busy released.

Changing method/semantics is not claimed: POST full-page/redirect/Ajax forms keep their existing page refresh/stay/message behaviour, with payment/support limits on top; only outcomes routing through the previous GET/navigate path are classified this way. A server can still process a GET before the app decides to stay, and resubmission can repeat side effects. A passing response is not proof of correctness, acceptance, stock, security, privacy, payment, or that the user’s real intent was fulfilled.

## 6. Development mode: inspect the page and the cabin plan

Development mode is a deployment configuration, not a visitor Settings switch, not a new account flag, and not a separate “show raw site” backdoor. In the Alpha that followed this report it is **on by default**: `public/config.json` ships `development.enabled: true`. Add or change it, then reload the app:

```json
{ "development": { "enabled": false } }
```

In this report’s original milestone the default was `false`; that was superseded when the follow-up work was integrated (below). With it off, no Development HUD buttons/panels are available; `?debug` remains an independent test API, and the form keyboard/Transparency control still appears for form editing. Set it to `true` for inspection.

With it on, two canvas HUD buttons appear alongside the normal controls:

- **Original** — toggles the page HyperSpace actually read: its script-free layout document, plus cabin URL and final response URL reported after redirects. It is scaled/scrollable in a sandboxed, non-interactive iframe. Site scripts did not run, links/forms cannot operate the app, and this is not a pixel-perfect browser screenshot or live external page/JS session. A server response, cookies, bot protection, layout engine or client behavior can make it very different from what you would get in another browser.
- **Decisions** — toggles the decisions for the open cabin: cabin URL/title/problems, planner diagnostics where present (links door drops/selection, category-diverse order, overflow, search hoisting, podium-or-wall outcome and measured fit scale, content filtering/fragment review), rooms/posters/doors derived from the plan, blocks before/after ignore rules, and form attention/outcomes. It refreshes as the building/form changes. It is diagnostics/plan truth for this build, not a guarantee the plan understood the page, a fresh planner rerun, accessibility approval, or a security assessment.

Both use a responsive DOM overlay with a dark semi-transparent backing and content that remains readable at narrow/desktop sizes. A centred horizontal slider is labelled **Transparency**, with `0 opaque · 100 clear` and a live percentage. Default is **25%** (75% opaque backing); higher means more transparent. It updates live, stays across panel switches, and resets to 25% when the building is torn down/rebuilt or on reload. Close toggles it shut; pressing the same HUD button closes, the other switches.

The form keyboard has the same kind of slider, independently, added in the follow-up work: it is visible even when Development is off, starts at 25% for each new editing session, stays while that keyboard is open/layer states change, and resets for a new session. Desktop range focus does not end editing; ordinary editing keys return focus to the real field, while native range keys stay with the range. It is session-only DOM state, not a saved setting, and follows the same WebXR DOM Overlay limits as the rest of the keyboard.

In desktop they are ordinary overlay/ray controls. In WebXR the HUD buttons remain scene controls and work by controller ray; panels/keyboard additionally need a session that grants WebXR’s optional DOM Overlay (requested through the existing VRButton path). Some headset/browser combinations grant it, others do not. Without it the panels cannot be shown in the session; the app flashes an explicit notice and painted podium keys remain the existing fallback. No physical headset, actual DOM Overlay grant, room-scale comfort, controller mapping, mobile/emulator cross-browser panel behavior, real IME/composition or accessibility conformance was validated here; treat Development/keyboard in headsets as implemented and browser-tested through seams, not device-certified.

Diagnostic screenshots can contain whatever was in the jarred page at the time: personal/account/basket/search words, tokens/hidden fields, product/price/stock, diagnostics and non-idle form messages. They are local DOM panel content, not sanitized public screenshots, and are not automatically transmitted by Development mode; capturing/sharing/publishing one is your choice and responsibility. The public milestone images use only the invented fixture and label it; do not substitute real personal pages or imply they show Tesco.

## 7. Screenshots and example cabins

Reviewed 1600×900 captures, with 800×450 variants, are in `public/site/images/`:

- `forms-cabin.jpg(-800)` — Fieldfare Market cabin: ordered category doors, entrance-adjacent overflow board, product/content posters, featured heading and Search podium; HUD includes Original/Decisions in Development mode. Fixture, not Tesco.
- `forms-keyboard.jpg(-800)` — Ray-focused Search with the HUD keyboard: field label, value `Cable`, caret, layers, key actions, including Enter. Shows desktop field focus plus HUD value/caret, not a separate typing implementation.
- `forms-results.jpg(-800)` — Filter-rich Search kept as an entrance wall panel with query/filters/Search, not squeezed onto the podium; results, menu overflow and room sign/content.
- `forms-development.jpg(-800)` — Actual `Decisions` panel in Development mode at 0% Transparency: fixture URL/title, real plan diagnostics (filtering, categories/doors/overflow, Search hoisting, podium fit) and derived room/podium facts. Not a mock-up.

Earlier Alpha site images remain where they were; their captions treat the product/shop capture as historical assessment, not a current/every-site guarantee. README/About attach these images with fixture labelling and caveats.

Screenshots are evidence of inspected states, not image-recognition tests, pixel-perfect baselines, accessibility proof, or guarantees every poster word is legible at distant views. Headless SwiftShader/default views showed real readability limits: side walls were often edge-on or obscured under the HUD column, long results rooms put products/filters far from spawn, filter/body text could be tiny, and post-submit GOV.UK opened on filter chrome rather than result-first. Those remain genuine UX issues to design for next, not hidden test failures.

## 8. Verification, coverage and what was not tested

### Fresh integrated gates on the final working tree

- `npm run typecheck` — passed.
- `npm run test:coverage` — 85 test files / 3,243 tests passed, with the configured thresholds passing. Measured whole-repository V8 unit coverage: **86.31% lines (16,910/19,590), 83.60% statements (19,944/23,854), 75.90% branches (11,512/15,167), 83.69% functions (3,157/3,772)**. It excludes `src/main.ts`; other files are included even when poorly covered.
- `npm run build` — production client/server build passed after integration and image/doc placement.
- Focused final Chromium run — 49 passed, one intentionally skipped optional capture helper, across integrated cabin flows, original forms/basket/validation/Ajax/hostile handler/headset-podium-layer cases, GET outcome fixtures, Development mode, and HUD keyboard tests; ~9.1 minutes on software WebGL. These drove actual built-app ray/input paths, not only direct controllers/functions.
- Unit suites cover analysis, planner, feature, navigation, outcome classification, keyboard state, Development logic/overlay and link filtering, plus all prior application/server/layout/scene behavior. New/substantially new logic has per-file thresholds of ≥99% statements, branches, functions and lines for `navigation.ts`, `intelligence.ts`, `pagePlan.ts`, `feature.ts`, `formOutcome.ts`, `hudKeyboard.ts`, `development.ts`, `hudOverlay.ts` and `linkFilter.ts`; focused measured results were at or above this, mostly 100%.

### Literal coverage requirement: not met, and not hidden

A request for **at least 99% test coverage** was not achieved for the whole repository, before or after this work, and no 99% claim is made. The configured global thresholds are a ratchet at 83% statements / 75% branches / 83% functions / 86% lines, reflecting the measured run with a small floor, not 99. Browser execution through Playwright is behavioral evidence and is **not merged into those line-coverage numbers**. Application composition, canvas/renderers, Workers and server entries remain substantially less covered/unmeasured by the Vitest line report; covering them to 99% would require a separate scope agreement and large unit/instrumentation/refactor/browser-coverage programme. Excluding them to produce 99% would manufacture the number, not meet it. If the requirement is a release blocker, it needs that programme or an explicit new definition (for example, per-changed-module ≥99 plus integration behavior, which is what we implemented) before release.

### Browser/test boundaries

Passing means what those runs actually exercised. It does not mean:

- every Playwright browser spec was rerun after every final change (the focused integrated/forms/outcome/development/keyboard suites were rerun; no final all-spec browser suite or historical broad suite is claimed green/certified);
- Firefox/Safari form/HUD execution (Firefox’s existing separate check is scoped; it does not execute the new form suites);
- a physical headset, real WebXR session, controller hardware, DOM Overlay grant behavior, device layout, comfort, performance, keyboard/IME or accessibility certification;
- every screen size, every panel combination, every website, every response, every redirect, every network/failure timing, every long-room/readability case, or every possible form/control;
- a security audit beyond the limits described and for which tests exist.

## 9. Post-integration live-site smoke (18 December 2026)

Read-only, ordinary headless Chromium at 1600×900, no stealth, no accounts/baskets/checkout/payment/contact/newsletter/actions other than public nonpersonal GET searches where applicable, fresh contexts per site, `?debug`, Development mode used only as diagnostics. Sites can change; these are one-time observations, not current/guaranteed behavior, other regions/accounts/sessions, or every page/form. Resource/telemetry/cookie flags may occur; screenshots are internal, not republishable site content.

- **Adafruit Home:** 200; two rooms; capped-page behavior notice; six eligible nav doors, product hatches and a fitted Search podium (1.80 × 0.89 m at 98% face scale), matching planner decisions. Actual ray activation + typed `pico` with HUD keys + HUD Enter → `Search Results for 'pico' on Adafruit Industries`, with product hatches/filters/pagination in two rooms. Separate read-only Product 3922 cabin: Add to Cart POST podium, Search hoisted to a wall, notice; Add was never activated/changed and no cart/basket action was made. This does **not** show Add works after this integration, despite earlier separate assessment evidence.
- **GOV.UK:** Home: 200; Search podium; Menu as sole eligible nav door; real HUD `tax` + Enter → `tax - Search - GOV.UK`. Results spanned rooms; room 0 was dominated by fits-not-podium wall panels/Sort order rather than results. Product/form outcomes observed; not every filter/content validated.
- **Wikipedia Main Page:** 200; Search podium; no eligible nav doors; real HUD `HyperSpace assessment`, including Shift and Space, → `HyperSpace assessment - Search results - Wikipedia`; results/article rooms had no eligible navigation and hatches/article links, not category doors.
- **Excalidraw:** 200; only a JavaScript-required paragraph; no readable app/forms. **YouTube results:** 200 with large scripts; zero readable blocks; honest no-JavaScript room, not working results.
- **Tesco:** normal preview got 403 and hid the hut; only the directed preview-stub forced entry exposed the 403 problem cabin. No real Tesco content/search/forms/results and no Tesco-specific behavior or bug established.

Across these, placement/doors/labels/podiums generally matched diagnostics, keyboards/submissions worked for those searches, and no confirmed placement/focus regression was found. Real UX limitations were visible and are not test passes: spawn views often favour front/podium, side walls are edge-on or under the HUD, body/filter text can be tiny, long results rooms distance content, and post-submit can open on filter chrome/missing lead results. These deserve separate design work rather than being papered over by semantic checks.

## 10. Practical notes and next steps

- Turn Development mode on only for development/inspection deployments; reload with config, open a cabin, press **Original** to compare what the app read versus what the cabin shows, and **Decisions** to see door/board/search/podium/content choices and measured fit. Turn it off for ordinary use. Screenshot/private-page caution applies.
- Useful fixture review: `npx playwright test --project=chromium intelligent-integration.spec.ts` (slow software-WebGL; writes behavior screenshots under `test-results/…`). Use `README.md`, `TESTING.md` and the source tests for exact scenarios rather than treating this report as a new guarantee.
- If Tesco remains the priority, the highest-value next evidence is an authorized ordinary capture/session that reaches Tesco normally: saved HTML, visible navigation/categories/search fields/labels/form actions/methods, search submission network/navigation/results, size/script/consent state, screenshots. That can distinguish blocking, client rendering, hidden/buried forms, a normal GET, a script-handled submit, a no-op response and same-content reload; the environment here cannot. Do not route around access controls for it.
- Product-quality follow-ups suggested by live smoke: design search-results-first rooms/routes (especially GOV filter-first outcome), improve default reading views/panel legibility or intentional focus navigation paths, decide whether category/hatch content should be more compact/readable, use Development diagnostics on pages where placement looks wrong, and test long-room/harness coverage broadly. Then re-evaluate coverage scope if 99% is a hard requirement.

## 11. Follow-up merged work: breadcrumbs, keyboard slider, Ada formatting and avatars

This section supersedes only the relevant integration-state statements above; it does not rewrite the dated live smoke or turn this milestone into a certification of every browser/site. It records the requested follow-up work, the design choices made for it, and evidence on the merged tree.

### Icing out “Development hidden” and adding the keyboard slider

The default became `development.enabled: true` in `src/config.ts` and `public/config.json`, so a fresh Alpha cabin shows separate **Original** and **Decisions** HUD controls with no per-visitor Settings toggle and no browser-side feature flag. Deployment configuration can still set `false`, after which those two are absent and `?debug` remains independent. The two buttons lay out with the ordinary HUD controls, including on short/narrow screens, and the built app test opens the shipped config without routing an override, enters a fixture cabin, and toggles Decisions through the real HUD ray path.

The HUD keyboard gained a session-only Transparency range with the same semantics as the Development panels (`0 opaque · 100 clear`, start/reset 25%). It is built outside Development, visible in ordinary form editing, kept across key/layer repaints, and discarded on a new editing session/teardown. It is not part of `state().hudKeyboard`, Settings, config or account state. On desktop it is a native focusable range: taking focus to use it does not deliver the field’s blur/commit, range-navigation keys stay native, and other editing keys move focus back to the real hidden field before the browser performs the edit. This is a DOM/accessibility contract, not a claim that every assistive technology, IME/composition path or device keyboard was audited. Headsets need the same optional DOM Overlay as the rest of the keyboard; podium keys do not gain a physical transparency slider.

### Intelligent breadcrumbs: chosen contract, and what it does not monumentalise

`src/app/historyTrail.ts` (with Navigator/session/App integration) plans every successful arrival. A target already in the trail resets the trail there, drops every later entry/no forward, and builds that page fresh rather than reviving its old room/pose; current-page arrivals do the same. Otherwise, when the current tip is the result of the immediate predecessor’s logical form and this is another use of that same form from the tip, the tip is replaced in place: the breadcrumb leading into the form stays, later uses continue to replace, the depth does not grow, and the new page is shown fresh. A normal link, a different page, or no arrival breaks the run. Persisting/reloading keeps the stamps; history navigation/trail saving is an app trail, not the browser History API.

 Entry identity is the page address with its fragment removed: `gear.html#boots` and `gear.html` reset to the same trail entry, and the location uses that canonical address, while queries remain significant. Clicking an in-page anchor does not give it a separate cabin/history entry or scroll the room. “Same logical form” means authored structure and occurrence—source page plus structural tag/method/action-ish/control kinds/names—not submitted values, hidden CSRF/session values, button values, response URLs, titles or site outcomes. Distinct authored occurrences remain distinct. This is a deliberately coarse stability rule, not semantic understanding of an application, and an identical template reached by unrelated forms/pages is not collapsed unless those stamps line up. It changes saved visit history, not what responses a site produced. URLs/titles/submitted GET query strings in kept entries remain as documented in README; reset/replacement drops discarded entries rather than retaining every visit forever.

### Adafruit “View Your Cart”: real page diagnosis, then general control formatting

A saved, real Adafruit **Added to Adafruit Shopping Cart** page for product 5200 (**Adafruit PiCowbell Proto for Pico - Reset Button & STEMMA QT**, $1.95, quantity 1) was inspected for the reported failure that the cart-view control was lost in an unformatted frame. The page’s main outcome column contains an ordinary link:

```html
<a href="/shopping_cart" class="blue-button">View Your Cart <i class="fa fa-chevron-right"></i></a>
```

It is a cart/basket **view** link, not a form, submit button, Add-to-Cart mutation, checkout/payment form, account action or hidden-token operation. It follows a visible “Item added to your cart” outcome. Return to Shopping in the saved page is a `#` link with JavaScript `goBack()`, so it has no safe non-JavaScript destination and was not given an invented action. This is evidence from one saved response, not a claim about every Adafruit Added page or current service.

The root cause was in the cabin layout/poster path: the nearest decorated ancestor was a one-pixel right-border box, so the meaningful black outcome section’s fill was lost or painted edge-only while text contrast still assumed it, the blue button became a full-column bar far from its intended size, and only the text rectangle became a hotspot. Formatting now carries measured box/backdrop metrics through extraction into blocks/posters, resolves section fills under cards/controls, and turns one-control action paragraphs into bounded, content-sized CTAs with their whole painted box as link hotspot. `pageAction.ts` separately recognises a unique prominent cart/basket/bag-view link after a visible add/order outcome and reports it as an emphasis/planning diagnostic. It stays where the content appears, as a real link hotspot; it is not put on the podium, submitted, turned into a purchase, treated as proof anything was added, or made a general checkout system. Rejected/ambiguous/personalized/transactional signals are diagnosed rather than actioned.

The deterministic fixture (`tests/fixtures/format.html`/`format-cart.html`) and Chromium test paint and activate the CTA including padded edges into a local fixture cart at depth 2. Saved real-page captures were used for before/after comparison and local activation, bypassing a fresh live basket mutation; they are not a post-integration live Add, Added-page guarantee, payment/checkout result, or proof every CTA in the Adafruit catalogue now fits. General formatting remains heuristic: block model, simplified poster layout, no real browser engine, no arbitrary site CSS/layout/fonts/overflow/contrast guarantee.

### Avatars and third-person camera

Five code-built profession-caricature adapters live in `src/scene/avatars/styles/`: doctor, engineer, police officer, farmer and chef. Each conforms to one builder/adapter contract registered by id and validated at build time; catalog copy drives Settings; adding one follows the existing adapter pattern without a new camera path. They are code/geometry, not uploaded user models, real likenesses, animations, multiplayer avatars or accessibility claims.

**Settings → Landscape → Your avatar** offers all five plus **No avatar — first person** (default). Choosing applies immediately, with no Apply. Signed-out choices persist under `vr-browser.avatar` in this browser; signed-in choices persist with the account; first sign-in adopts this browser’s valid choice if the account has none, and afterwards the account wins. Invalid/oversized data is ignored; a build or storage failure leaves the prior view (or visit-only choice with notice) rather than falsely reporting persistence.

Desktop/flat viewing with a selection uses a trailing over-the-right-shoulder camera anchored to the person-shaped rig: the avatar is rendered at the rig position, and the camera booms behind/above it with a slight down pitch. Before collision this is about 3 metres behind, 2.15 above and 0.55 right, and the app shortens it for walls/objects/terrain/podium/walk-disc bounds; if clearance is inadequate it temporarily falls back to the original eye view while keeping the selection, then returns when clear. Aim/pitch/yaw remain rig semantics, avatar pixels are excluded from rays/targets, and the avatar does not change collision, layout, speed, room entry or world state. On a headset/XR session a selected avatar is not rendered and the existing first-person headset camera remains; the choice persists and Settings says so. This is a deliberate Alpha presentation scope, not tested physical-headset third person, comfort, tracking, body fit, or other-person visibility.

### Fresh merged evidence and test environment

`npm run typecheck`, `npm run test:coverage` and production build passed; coverage is 112 files / 3,749 tests, measured whole-repository **84.43% statements, 76.96% branches, 84.40% functions, 86.94% lines** (V8 over `src/**/*.ts` and `server/**/*.ts`, excluding only `src/main.ts`). New/substantially new logic carries per-file ≥99% gates in `vite.config.ts`, including format/action, trail/navigator/trail-uses and avatar modules; this is not 99% whole-repository coverage, which remains unmet.

On that merged Chromium/software-WebGL build: Development passed including unrouted shipped-default smoke; HUD keyboard passed 7 tests including the merged slider interaction; Avatars passed 16/16 (about 7.3 minutes) including Settings, persistence, room/outdoor cameras, collisions, rebuild/disposal, ray exclusion and a simulated XR seam; breadcrumbs passed 18/18 through actual App journeys plus HUD/browser breadcrumb subsets and fresh capture tests; formatting passed its fixture CTA/hotspot/activation test; intelligent-integration/forms/formsOutcome passed 36 with one older opt-in capture skipped; layout-sensitive browser HUD/slider/breadcrumb subsets passed 32/32. These are targeted local evidence on this tree/environment, not physical headsets, all browsers/devices, every site/page/layout, performance/comfort/accessibility certification, or every historical spec after the final edits. Where numerical screenshot visuals were produced, they are local SwifShader captures for this run and are not public-site guarantees.

A separate full `browser.spec.ts` run later in the follow-up work finished in 33.4 minutes: **223 passed, 1 failed, 0 skipped**. The failure was a pre-trail-integration expectation, not a crash: after following an inline link, it expected `gear.html#boots`, while the new trail reports the canonical page identity `gear.html` without a fragment. That test was migrated to the shipped contract and passed on rerun; the rest of the broad suite was not re-executed as one final invocation after that spec-only change. Report both facts, not “all green” without the qualifier.

Development’s hidden sandboxed Original-page frame also made Playwright splash/storage init scripts throw inside that intentionally script/storage-denied frame once Development defaulted on; specs now tolerate that frame in their own setup. That is a test-harness correction, not an app bypass, scene script execution, frame storage access or blanket error suppression.

### Report erratum on the Ada product wording

The Ada link evidence above is for product **5200**, titled in the saved page as **Adafruit PiCowbell Proto for Pico - Reset Button & STEMMA QT** at **$1.95**, quantity 1. Do not read the live-smoke product 3922 cable assessment as this Added-page case, and do not treat either as a post-integration purchase/basket result.
