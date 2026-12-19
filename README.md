# HyperSpace

*The web, as places you can walk through.*

A VR web browser. You stand in a moonlit valley ringed by mountains, and your bookmarks are
cabins joined by dirt paths. Each door carries its site's logo and title. Open one and you
walk into that site as a building: its text and images hang on the walls as posters, its
links are more doors, and the whole place is in its colours and fonts.

Everything shown inside a building comes from the page itself. It is TypeScript, using
[three.js](https://threejs.org/) and WebXR.

## Running it

```sh
npm install
npm run build
npm start          # http://127.0.0.1:4173/app/
```

`npm start` runs the site and its proxy together from one address, which is what lets the page
read other sites' content without CORS problems. `npm run dev` does the same with live reload.

### The site

The app is at `/app/`. Around it are the pages that say what it is, each its own `index.html` in
the project and built by Vite as a page of its own:

| Address | Page | Source |
| --- | --- | --- |
| `/` | The landing page | `index.html` |
| `/about/` | About | `about/index.html` |
| `/contact/` | Contact, with a form that posts to `/api/contact` | `contact/index.html` |
| `/privacy/` | Privacy Policy | `privacy/index.html` |
| `/terms/` | Terms of Service | `terms/index.html` |
| `/app/` | The app | `app/index.html` (its code starts at `src/main.ts`) |

`/app`, `/about`, `/contact`, `/privacy` and `/terms` are sent on (`301`) to the same address with a slash, query and
all, so the page's relative addresses read from the right place. Sign-in, invitations and
signing in again after a problem all come back to `/app/`.

Each page has its own Content Security Policy, set in `server/pages.ts`, sent as a header by the
server and also written into the built page:

The public pages share their common head elements, navigation header and footer from
`site/partials/`. Vite expands the `shared:head`, `shared:header` and `shared:footer` markers
for both development and production, keeping the page files focused on their own content.


- **The app**: `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline';
  font-src 'self' data:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; frame-src 'self' about:;
  object-src 'none'`. Other sites are read through the proxy into script-free same-origin frames. Site behaviour never enters those frames: it is data to a Web Worker, which runs it in a WebAssembly QuickJS sandbox in that Worker, while a pattern attribute can be tested by a separate QuickJS sandbox loaded in the page only when a form needs it. `wasm-unsafe-eval` lets those sandboxes compile WebAssembly; no site `<script>` is loaded or evaluated by the page.
- **The public pages** (landing, about, contact, privacy and terms): `default-src 'self'; img-src 'self' data:; style-src
  'self'; font-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-src
  'none'; object-src 'none'; base-uri 'self'`. Their own stylesheets, scripts, pictures and fonts
  (under `/site/` and the build's `/assets/`) and requests to this server only: no inline scripts
  or styles, and nothing from other sites.

The server adds `frame-ancestors 'self'` to both.

### Packaging it

The `dist` folder is the whole app, and needs only Node to run: `node dist/server.js`. The
MySQL driver and the mailer are bundled into the server; no packages to install. Form behaviour is not part of `server.js`; it and pattern checks travel as separate browser Worker and WebAssembly assets, loaded only when a room needs them. Or `npm pack` makes a single tarball with no
dependencies, runnable with `npx ./hyperspace-0.1.0.tgz`. Set `PORT` and `HOST` to change where
it listens. It listens only on this computer unless told otherwise; see the note on the proxy
below before changing that.
To serve HTTPS, as a headset needs over a network, set `VRB_TLS_CERT` and `VRB_TLS_KEY` to PEM
files.

Desktop controls:

| Action | Keyboard | Mouse |
| --- | --- | --- |
| Turn | `←` `→` | Drag (the view comes with the mouse, as if pulling the scene round), or `M` for captured mouse look (`Esc` to leave) |
| Step sideways | `Shift` + `←` `→` | Hold the HUD's arrows |
| Walk | `↑` `↓` | Hold the HUD's arrows |
| Look up and down | `Shift` + `↑` `↓` | Drag |
| Change movement speed | | The slider under the HUD's buttons |
| Open a door or link | `Space`, `E` or `Enter` | Click it |
| Back a page | `Backspace` | HUD back button |
| Back to the valley (the landscape) | `V` | HUD house button, or the door in any room |
| Home: back to the start | `H` | HUD **Home**, straight under the compass |
| Bookmarks | `B` | HUD Bookmarks button |
| Settings: the landscape, friends and feeds | `S` | HUD cog, bottom right |
| Places: go to another village, a feed's or a friend's | `P` | HUD **Places** (shown once there's a feed or a friend), or an arm of the fingerpost |
| Hide the HUD for a clear view, and bring it back | `U` | HUD hide button (bottom left of the controls), then the small down arrow at the top right |
| The welcome | `?` | |

Each shortcut is the first letter of what it does. The letter keys are kept for these, so walking
and turning are on the arrow keys alone.

The browser's own Back (its button, a mouse's back button or a trackpad swipe) also steps back
a page within HyperSpace rather than leaving it, and its Forward does nothing.

The first time, a welcome says what the app is for and how to get about. Tick **Don't show this
again** to keep it away; `?` brings it back.

### Settings

The main settings are in [`public/config.json`](public/config.json), read when the app starts
(in a build, `dist/public/config.json`, so they can be changed without rebuilding). Anything
left out keeps its default, and a value of the wrong type or an unknown setting is reported in
the browser console and ignored, so a mistake can't stop the app starting.

| Setting | What it does |
| --- | --- |
| `app.name`, `app.logo` | The name in the corner, the window title and the search cabin; the logo beside it and on doors with none of their own |
| `app.splash` | Whether the welcome greets a first visit |
| `movement.walkSpeed` | Metres a second |
| `movement.lookSpeed` | How fast the keys turn you and look up and down, in radians a second |
| `movement.defaultSpeed` | The speed slider's setting until it's moved, from 0.25 to 4 |
| `hud.compass`, `breadcrumbs`, `speedSlider` | Whether the HUD has each of them |
| `hud.brand`, `hud.help` | The name in the corner, and the line of keyboard help along the bottom. With the help on, each person can still turn it off for themselves in **Settings → Landscape** (kept with their account, or in the browser); on small screens it's never shown |
| `hud.buttons.<name>` | Each HUD button; `false` leaves it off. Its key still works |
| `bookmarks.newAccount` | What a new account starts with: by default NASA, BBC News, BBC Weather and xkcd. Each is a URL, or `{ "url": "...", "title": "..." }` as in the bookmarks file. They're then the person's own, to rename, reorder or remove |
| `rooms.decorations` | Pot plants, ornaments and the like, at most this many to a room, up to 12; `0` for none |
| `development.enabled` | Development mode, **on by default in this Alpha** (`true` in `public/config.json`). When true, two distinct buttons named **Original** and **Decisions** join the HUD, for examining a cabin. Set it to `false` and reload for ordinary deployments where those controls should not show. It is a deploy-time setting in `config.json` / `AppConfig`, not a control in Settings and not a per-person browser toggle. See [Development mode](#development-mode). |
| `world.trees` | How many trees stand around the village, up to 400 |
| `world.treeSeed` | Change it for a different arrangement of trees |
| `world.wildlife` | About how many creatures live round the village (a few more in a big land, at most twice as many), up to 60; `0` for none. Default 12 |
| `world.skyTurnMinutes` | How long the stars take to turn once round the sky; `0` keeps the sky still |
| `world.layout` | How each village's cabins stand: `scattered` (the default) along winding, branching paths, or `wheel`: in a circle facing in, round a ring of path, each reached by a straight path like a spoke (in up to three circles for many cabins). A choice made in **Settings → Landscape** takes over from it, and is kept with your account when signed in, otherwise in this browser (`vr-browser.layout`). Unlike the scattered layout, a wheel moves its cabins round when one is added |
| `world.environment` | What the village stands in: `mountains` (the default), `island`, `city`, `moon` or `wasteland`. A choice made in the app takes over from it |

### Avatars

**Settings → Landscape → Your avatar** offers five profession caricatures—**Doctor**, **Engineer**, **Police officer**, **Farmer** and **Chef**—or **No avatar — first person**, which is the default. They are simple code-built caricatures with profession-coloured clothing and props, not scans, real people, or a character creator, and they do not speak, walk, animate or change what the world is. Choosing one applies it immediately, without an Apply button. With the choice kept, reloading or another visit starts with it; if it cannot be built or kept, Settings and the HUD say so and the choice lasts only for that visit rather than pretending it was saved.

The choice is kept like your other Landscape choices: in this browser’s local storage (`vr-browser.avatar`) when signed out, or with your HyperSpace account when signed in. The first time you sign in, this browser’s valid choice is brought to an account that has none, and afterwards the account’s choice is used; the browser copy is left alone. An invalid, oversized or unreadable stored value is ignored and you start in first person, rather than a lookalike being chosen.

With an avatar selected while viewing on a flat screen/desktop, you see your own avatar from a trailing over-the-shoulder third-person camera: the avatar stands at your position on the ground, and the camera sits above and behind its right shoulder, looking along with you. The boom is about three metres behind and just over two metres above the avatar before collision, with the view tilted slightly downwards; rooms, walls, the ground, the podium and the edge of the walkable disc shorten it, and if there is not enough clearance the app temporarily falls back to the original eye view while keeping the avatar choice. When clearance returns, the third-person camera returns. Your aim, pitch, yaw, walking and room entry still belong to the same person-shaped rig, not to a separately animated camera.

The avatar is not a target and does not block rays, doors, posters or the podium; your centre ray goes past it to what you are looking at. It does not have its own collision body beyond the ordinary player footprint, nor does it change room layout.

**Headsets are first person in this Alpha.** A selected avatar is hidden and the headset keeps its own camera, rather than the desktop boom being forced into a headset view; the choice is kept and Settings says so. This is a scoped presentation choice, not a claim that third-person avatars or natural headset comfort have been tested on physical hardware. No mirror, other-person avatars, multiplayer presence or body tracking is included.

<p><a href="public/site/images/avatar-doctor.jpg"><img src="public/site/images/avatar-doctor-800.jpg" width="800" height="450" alt="A night village on a flat screen with the Doctor avatar in the foreground, viewed from behind and slightly above its right side. A red-cross backpack, teal scrubs and dark hair are visible in front of a Search podium, with Original and Decisions buttons on the HUD."></a><br><em>The Doctor caricature in the Alpha’s desktop third-person view, in a local Alpha fixture village, with the default HUD. Headless Chromium/SwiftShader capture, not a physical-headset render or a measure of comfort. The avatar stands between the camera and the podium and can cover content.</em></p>
<p><a href="public/site/images/avatar-settings.jpg"><img src="public/site/images/avatar-settings-800.jpg" width="800" height="506" alt="The Settings Landscape Your avatar fieldset. No avatar — first person is followed by Doctor, Engineer, Police officer, Farmer and Chef. Engineer is selected, with its own description. Notes say the choice is kept in this browser and headsets browse in first person in this Alpha."></a><br><em>Settings → Landscape with the Engineer choice applied. The browser capture is 710 by 449 and enlarged only for display.</em></p>

Each avatar is an adapter behind one builder contract, in `src/scene/avatars/styles/`, registered by name and validated at build time. A new one supplies its id, catalog words and a builder; it does not need a new App camera path. See `contract.ts`, `registry.ts`, `parts.ts` and the five existing adapters to copy the pattern. Those are code modules, not uploaded models or image assets.

### Environments

The village can stand in one of five places, all at night:

- **Mountain valley** (`mountains`): grass, dirt paths, and snow-capped mountains all round,
  their foothills rising where the walk ends.
- **Island** (`island`): sand underfoot everywhere, every village standing on it, drifting paler
  and darker, warmer and greyer so it never looks flat; boardwalks for paths and a round deck in
  the clearing, palms and sea grape, then a beach with low dunes along it running down to the sea,
  which closes the island in all round and goes on to the horizon, with surf at the shore and the
  moon's path glittering on the water. You can walk to the top of the beach but not into the sea.
- **City park** (`city`): a paved square out to the kerb, pale flagstones (about 0.8m) whose
  tint wanders gently, with walks and clearings of brick pavers in a basketweave, laid across
  the world so the bricks are the same size everywhere and meet seamlessly; limes and poplars,
  a kerb and street lamps, a road you can cross, then rows of buildings with lit windows,
  higher the further back they stand, and a skyline beyond.
- **The Moon** (`moon`): grey dust pocked with craters, its tint drifting, trodden tracks for
  paths, boulders strewn beyond the village (you walk round those you reach) and no trees, inside
  the rounded grey peaks of a crater's rim. The sky is black and the stars brighter; the Earth
  hangs still over the horizon in place of the moon, and no shooting stars cross a sky with no
  air. A low, cold sun lights it from the side.
- **Wasteland** (`wasteland`): parched earth cracked into curling plates of dried mud, ochre
  and grey-brown by turns, gritty and oil-stained, sand drifted pale beyond the walk; broken
  tarmac for paths, potholed, its edges crumbling and the ghost of a dashed line down it; dead
  trees, snapped-off stumps and dry scrub (`bare`, `stump`, `scrub`), tyres, drums and lumps of
  concrete lying about (you walk round the bigger ones). Just beyond the walk a ring of ruins
  closes it in: concrete blocks broken off raggedly, their windows empty and rebar sticking out
  of their tops, floors fallen in and walls collapsed into rubble, rusted car wrecks, a leaning
  water tower and electricity pylons, one toppled, and beyond them a ruined skyline fading into
  bands of ochre haze. Fires burn in oil drums among the cabins and out in the ruins, flickering,
  with a warm glow on the ground round them. The sky is smoky, a dull orange-brown glow at the
  horizon, the stars few and dim, and the moon a sickly yellow (`moonTint` in the sky's style).

Every world is sized to what's in it, whatever it's made of: the level ground reaches a few metres
beyond the furthest cabin of any village, the walk ends `WALK_MARGIN` (24m) beyond it, or 60m from
the middle for a small village (`MIN_WALK_RADIUS`), and the boundary (foothills, the beach and
sea, the buildings across the road, the crater's rim, the ruins) begins just beyond that. The rule is
`walkableReach()` in `src/layout/village.ts`, which every environment's `dimensions()` uses. You
can walk anywhere inside that circle, sliding round anything in the way, but never past it, so you
can't reach the mountains, the sea or the buildings, and every cabin's doorstep stays well inside.
Each place looks the same on every visit. `world.environment` sets where a visit starts; `App.setEnvironment()` moves the village
there, rebuilding the world round you where you stand, and the choice is remembered in the
browser (`vr-browser.environment`). The places and their labels are listed in
`src/scene/environments/catalog.ts`, and a thumbnail of each is in `public/environments/<name>.jpg`.

Each environment is an adapter in `src/scene/environments/styles/`, keeping the contract in
`src/scene/environments/contract.ts`: its size for a village of a given radius, the lie of the
land, the trees that grow there, the light, and a `build()` that puts up the ground, paths,
clearing and boundary. It can also colour the sky, brighten its stars, hang the Earth in it
instead of the moon, and keep shooting stars away (`sky` in the contract), and set where its main
light shines from. A tree style with `habitats` grows only in the environments it names; the
others grow wherever every style is taken, as in the mountains, and an environment with
`trees: []`, like the moon, grows none.

### The night sky

The stars wheel slowly about the pole, to the north, rising in the east. The moon crosses a
little faster, on a circle of its own, and once it has set it rises again somewhere else on the
horizon. Editing the bookmarks rebuilds the landscape, and the sky carries on from where it was.

### Head-up display

The compass at the top right turns with you; north is the way you face on arrival. Below it
are clickable buttons for everything the keyboard does: back, open and home, then look left
and right, walk and step, and look up and down. Hover over one to see its name and key. Back
and home are dimmed when there's nowhere to go. The slider beneath them sets how fast you walk,
from a quarter to four times normal, and is remembered. The HUD’s own buttons, slider, breadcrumbs and status are in the 3D scene, so in a
headset the same controls work with the controller ray. The DOM keyboard and development panels are
different: see [Development mode](#development-mode) for where a headset can show them.

### In a headset

WebXR needs a secure context, so a headset can't just use a plain LAN address. Either:

- **USB (recommended on Quest):** `npm run dev`, then `adb reverse tcp:5173 tcp:5173`, and
  open `http://localhost:5173/app/` in the headset browser.
- **Wi-Fi:** `npm run dev:lan` serves HTTPS with a self-signed certificate. See the note on
  the proxy below before doing this on a network you don't trust.

Then press **Enter VR**. Left stick walks in the direction you're facing, right stick
snap-turns, trigger opens what the ray points at (or presses a HUD button), and B goes back. Activating a text field in a form opens the HUD keyboard when the session provides a DOM overlay; without one, the podium’s painted keys remain the fallback. Development mode’s Original and Decisions buttons are ray-activated the same way, but their panels also need that overlay. See [Development mode](#development-mode).

### Bookmarks

The starting list is [`public/bookmarks.json`](public/bookmarks.json). Each entry is a URL string
or `{ "url": "...", "title": "..." }`. The title is only used until the site's own `<title>` has
loaded, or if it can't be reached.

The **Bookmarks** button on the HUD (or `B`) lists your sites, with **Move to** taking you to just
in front of a cabin, even from inside a building. **Manage** adds the rest: adding a site, editing
a name or address, reordering, removing, which asks first, and links to ignore. A site's place in
the list is how near the start its cabin stands, so the arrows bring it closer or send it further
out. When you're signed in and share only the bookmarks you choose with friends, each has a
**Share** pill, pressed (**Shared**) for the ones friends see. Pressing outside the panel, or
`Escape`, closes it. Your first edit copies the list to the browser's
local storage, which is used from then on, so later changes to the file won't show until you
press **Reset list**. A name you choose stays on the door in place of the site's own title.
Reordering or removing a site can move the cabins after it in the list; adding never moves any.

Everything else is under **Settings**, the cog at the bottom right of the HUD, on its tabs:
**Landscape** (where your cabins stand, how they stand, and how many trees), **Friends** and
**Feeds** (see [Villages](#villages-feeds-and-friends)), and, when you're signed in,
**Profile**. It shows who you're signed in as at the top, and closes like the Bookmarks panel
does.

The **Trees** slider on the Landscape tab goes from *None* through *Sparse*, *Some* (where it
starts, as it always was), *Many* to *Dense*. It's applied and saved once you stop dragging, with
your account when signed in, otherwise in this browser (`vr-browser.trees`).

**Profile** shows your Google picture and email, which is your Google sign-in and can't be changed
here, and the name friends see, which you can change (1 to 60 characters, on one line) and
**Save**: it's what's on their friends list, on your village's sign in their landscape, and in
invitations you send. Signing in again with Google doesn't put Google's name back once you've
chosen your own. **Sign out** is here too. Set apart below it, **Delete your account** deletes
everything kept with it, for good: your bookmarks, your friends and invitations both ways, your
feeds, your settings, and where you left off with your history. Type your email address to
confirm (or `DELETE`). Your session ends everywhere, this browser forgets its copies of your
things, and the app goes back to the sign-in screen; signing in again with Google starts a
fresh, empty account. Your friends simply lose you as a friend.

### Ignoring links

Under **Manage**, you can list parts of an address to ignore, for every site or for one. A site's
links to itself that match don't become doors and can't be clicked, while their words stay. Links
to other sites aren't affected. Wikipedia's `Talk:` and `File:` pages are ignored to begin with,
and can be removed like any other rule.

### Breadcrumbs

The trail at the top left shows the places you've come through. Click one to go straight back to
it, including in a headset, with the controller. In a headset, the controller ray can pick a crumb just as it can pick the other HUD controls; it is not a separate typing panel.

The trail is not simply an arrival log:

- **Entries are page identities, with the fragment removed.** `gear.html#boots` and `gear.html` are the same page to the trail, and the cabin location uses the canonical page address; HyperSpace rooms do not scroll to an in-page anchor. Queries remain significant, including their order and duplicates.
- **Arriving where you already are or have been drops the later trail.** If the new page is in the trail, the entry for it becomes the tip again, earlier entries keep the poses they were left at, and the repeated page opens as a fresh cabin, not with an old room or body pose. Pages after it disappear, so there is no forward trail to those discarded rooms. This also counts when a redirect lands on an already-visited page.
- **Repeated use of the same logical form from the same tip replaces that tip instead of piling up results.** The results may have different addresses, titles, submitted words or tokens; those do not make it a different form. It stays the form you used, where you used it, and the same occurrence of it in that page, not a difference for each button you happened to press. The newest results page replaces the previous tip, the trail stays the same depth, and the breadcrumb that led into the form is preserved. The room is still built fresh, from the new content. An ordinary link in between, a different page, or a failure/no arrival breaks the run; a later use is then a normal arrival.
- **A target that is already in the trail resets first**, before repeated-form replacement is considered, so going back to a results page you have used drops what came after it rather than replacing just the last result.
- Forms outside a page you entered, or a submission that does not actually take you somewhere new, do not add a trail entry. Ajax-like refreshes and whole-page responses are handled for where they actually leave you, as described [below](#after-a-form-sends-you-elsewhere).

The form stamp used for this is structure, not submitted content: the source page, the form’s occurrence in that page, and structural details such as method and control kinds/names. It deliberately does not keep the field values you submitted, hidden CSRF/session values, the submit button’s value, or the response URL’s query. Two authored forms on one page stay distinct even if they have the same words. This governs history shape; it is not a privacy filter for URLs or titles kept in an entry, which remain as [described below](#sessions-and-baskets). These visit-history changes apply to rooms and saved browser/account history; they are not the browser History API, and HyperSpace does not create a Forward entry for a page that was dropped.

Each new cabin is placed along a new branch of path, near the middle where there's room, and
the mountains move out as the village grows.

### Searching

The podium where the paths meet searches the web. Click its box and type, or press its keys,
which also works with a controller in a headset. The results go up as a cabin beside it: the
top results are doors, and all of them are on the walls. The next search reuses that cabin, and
results aren't kept after a reload.

Results are read from Bing's ordinary results page, falling back to Wikipedia's search API if
that fails or shows a captcha. Reading a results page will break if its markup changes, so a
proper search API is the thing to move to for anything beyond personal use.

### Picking up where you left off

Your position, the page and room you're in, your history, the text in the search box and the
results cabin are all saved as you go, so a reload puts you back. The **Home** button under the
HUD's compass (or `H`) returns you to the start.

Signed in, this is kept with your account, so you pick up where you left off on another browser
or computer too. So are your other choices: the landscape, how your cabins stand, your walking
speed, the links you ignore and whether to show the welcome, alongside your bookmarks, feeds and
friends. They're loaded once as the app starts and saved as they change, a walk about being one
save every few seconds at most, with whatever is waiting sent as the page is hidden or closed.
The first time you sign in, whatever this browser had kept is brought up to your account, so
nothing is lost; after that your account's win. If they can't be loaded as the app starts, this
browser's are used for that visit, and the HUD says so.

Without accounts (no sign-in set up), there's no one to keep them for, so everything is kept in
this browser's local storage, as it always was. Either way, what's only a cache stays in the
browser: page titles and logos, sites that refuse the proxy, and, signed out, the bookmark list
and feeds.

Your avatar choice is kept too: in this browser under `vr-browser.avatar` when signed out, or with your account when signed in; the
first sign-in brings this browser's choice up if the account has none. See [Avatars](#avatars).

| Kept | Signed in | Without an account |
| --- | --- | --- |
| Bookmarks, feeds, friends | The account | This browser (`vr-browser.bookmark-list`, `vr-browser.feeds`); friends need an account |
| Landscape, layout, trees | The account's settings | This browser (`vr-browser.environment`, `vr-browser.layout`, `vr-browser.trees`) |
| Avatar | The account | This browser (`vr-browser.avatar`) |
| Where you were, speed, ignored links, the welcome | The account (`/api/state`) | This browser (`vr-browser.session`, `.speed`, `.ignore`, `.splash`) |
| Titles and logos, refused sites | This browser (`vr-browser.page-info`, `vr-browser.blocked-sites`) | The same |

### What's cached

Titles, summaries, door colours and logos are kept in local storage for a week (a failed lookup
for an hour), so doors dress themselves at once with no requests on later visits. Doors inside
rooms also fetch the title and logo of the page behind them this way. **Refresh titles and
logos** in the bookmarks panel clears it all. A ready page’s title/description/logo can name a
personal page reached through a jar, especially in your history; link-door previews themselves are
requested without site cookies, but can still carry whatever their URLs carry.

Page HTML isn’t written to storage for future visits. This single page-viewing session does keep
recently loaded pages in memory: up to 32 entered-site pages and 32 preview ones, keyed by page address,
with no time expiry until the least-recently-used entry makes way, the page reloads, or a form likely to
have changed the site clears them. That can keep a visited basket or other personal page on screen after the
server has forgotten its jar, and going Back can reuse it rather than reload. After a form likely to have
sent something, the app clears those caches, preview dressing and saved titles/logos before entering, refreshing
or navigating, although a preview lookup already in flight can still finish and write a title or logo afterwards.
Sites’ non-personal responses can also be browser-cached by the proxy for five minutes; form/Ajax responses aren’t stored.

## How a page becomes a building

```
URL ─ proxy ─ sanitize ─ hidden iframe ─ extract ─ SiteModel ─ paginate ─ plan rooms ─ three.js
                              └─ inert execution bundle ─ (forms, on demand; capped pages: detected handlers refused, else native) ─┘
```

1. **Proxy** (`server/proxy.ts`). Browsers won't let a page read other sites' HTML or upload
   their images to WebGL, so all site content is fetched through a small same-origin proxy.
2. **Sanitize** (`src/site/sanitize.ts`). Scripts and event handlers are removed, every
   resource URL is rewritten to go through the proxy, and stylesheets are inlined.
3. **Lay out** (`src/site/loader.ts`). The clean document is rendered in an invisible iframe
   with `sandbox` lacking `allow-scripts`, plus a locked-down CSP. Letting the browser run its
   real cascade means colours, fonts and sizes are what the site actually renders.
4. **Extract** (`src/site/extract.ts`). A walk over the DOM and computed styles produces a
   `SiteModel`: headings, paragraphs, lists, quotes, code, tables, images and forms, plus the
   palette, logo, fonts and classified links. The tag adapter for each form control reads it into that form’s model.
5. **Paginate** (`src/layout/poster.ts`). Blocks flow onto posters, breaking between lines.
   Large images hang as pictures of their own, and forms become labelled control panels.
6. **Plan** (`src/layout/pagePlan.ts`, then `src/layout/rooms.ts`). First, [Cabin intelligence](#cabin-intelligence-what-gets-a-cabins-attention) filters and orders what the page offers, chooses its main navigation doors and any overflow, decides which form a podium would carry, and records why. `planBuilding` then turns that plan into rooms. Posters and boards hang in reading order down the left
   wall, across the far wall and back up the right, a section at a time. Long pages become a
   chain of rooms, and only the current room's textures exist, which keeps headset memory bounded. A primary form described under [Forms in rooms](#forms-in-rooms) may carry on every room’s podium. The plan's diagnostics come back on `BuildingPlan.intelligence`.
7. **Use** (`src/app/*`, only when you act on a form). The room keeps that form’s state, checks it, then either runs its site behaviour in an isolated Worker, refuses a detected inline-handler form on an oversized page, or treats the form as ordinary HTML if no behaviour could be run. A native GET or handler navigation is then judged by the answer, as under [After a form sends you elsewhere](#after-a-form-sends-you-elsewhere); otherwise what comes back is loaded as a page, shown as Ajax state, or messaged at the podium. No site code enters the room.

### Adding tags and cabin styles

Each HTML tag the extractor understands has an adapter in `src/site/tags/adapters/`, holding all
the logic particular to it. Every adapter keeps the contract in `src/site/tags/contract.ts`, and
any file added to that folder is picked up automatically: its default export, an adapter or an
array of them, is registered. `defineTag()` checks an adapter against the contract while you
write it, and the registry checks again on load, refusing two adapters for one tag.

| Field | What it does |
| --- | --- |
| `tag` | The tag it reads, such as `'IMG'` |
| `display` | `false` leaves the tag out, with everything inside it |
| `extract` | Reads an element standing as a block of its own, calling `page.emit()` with what goes on the walls |
| `formControl` | Reads an `<input>`, `<textarea>`, `<select>` or `<button>` into its form’s model, for podiums, validation and submission |
| `breaksText`, `usesMargins` | Always a block of its own, never part of a line; keeps its CSS margins |
| `omit`, `roles` | Leaves out particular elements; ARIA roles that read as this tag |
| `inlineRuns`, `linkFor` | Within a line of text: what it contributes, or where its contents link |

Tags without an adapter, such as `<div>` and `<span>`, are read as plain containers of text.
Adapters turn elements into the existing block kinds (headings, paragraphs, lists, pictures and
so on). A new kind of block also needs drawing in `src/layout/poster.ts`.

Cabin styles work the same way: one adapter per style in `src/scene/cabins/styles/`, keeping
the contract in `src/scene/cabins/contract.ts`. A style gives its roof's shape, its windows' size,
the finishes it allows itself (`walls.finishes`, `roof.finishes`: any of the usual ones if not
given) and anything else it adds, and can use the shared parts in `src/scene/cabins/parts.ts`.
Setting `display: false` keeps a style out of the village.

What each cabin is made of is chosen for it in `src/scene/cabins/finishes.ts`, seeded from its
bookmark's name, so a cabin looks the same on every visit:

- **Walls:** timber (weatherboard, logs, barn boards, painted boards), stone (fieldstone, ashlar),
  brick (red, yellow stock, limewashed), render and half-timbering, sod, or riveted plates.
- **Roofs:** wooden shingles, thatch, slate, clay pantiles, painted corrugated tin, turf with wild
  flowers, or green copper. Roofs that go with the walls are likelier (slate on brick, thatch on
  render, turf on sod), and the roof's gable ends are in the walls' finish.
- **Windows:** framed (painted white, dark timber, or in the site's colour) with glazing bars, a
  sill and a lintel, square or arched with a fanlight; some with shutters or a box of flowers;
  behind the glass, a lamp-lit room with curtains, a plant on the sill or a lamp.
- **The environment** weights the choice: timber and stone in the mountains, timber, render and
  thatch on the island, brick, render and slate in the city, plates, tin and copper on the Moon,
  weathered boards, plates and scrap tin in the wasteland.

The site's own colours go on the door, the room inside, and the cabin's painted accents (the
fascia board under the eaves, shutters, window boxes, awnings), never on its walls or roof. Each
finish's tile (`src/scene/cabins/paint.ts`) is painted once, when the first cabin wants it, and
shared by every cabin in it, mapped in metres so it's the same size on every face; each cabin's
windows are merged into a mesh per material. All of it is freed when the world is rebuilt.

Trees too: one adapter per style in `src/scene/trees/styles/` (fir, oak, bare, palm, birch, and
for other environments lime, poplar and sea grape),
keeping the contract in `src/scene/trees/contract.ts`. A style gives how common it is, how far
it spreads, its trunk and the sizes it grows to, and builds itself from shared pieces (limbs,
clumps of leaves, cones and fronds), which are merged into one mesh per material so a tree costs
only a couple of draw calls. They're planted by `src/layout/trees.ts` where people go: beside
the cabins, along the paths and round the clearing, never on a cabin's plot or across a path,
the same way each time for the same `world.treeSeed`. Their trunks are solid.

**Wildlife** too: one adapter per creature in `src/scene/wildlife/styles/`, keeping the contract in
`src/scene/wildlife/contract.ts`. Each names the environments it lives in, how common it is there,
its size, how it gets about (walking, hopping, scuttling, flying round or hovering), whether it
shies away from people, its colours (some of which glow, so eyes and lights show in the dark), and
builds itself from low-poly pieces with a few parts that move (legs, wings, a head that goes down
to graze, a wagging tail). In the mountains, deer graze in little herds out toward the edge,
rabbits hop about, a fox trots by and an owl sits on a treetop or glides round; on the island,
crabs scuttle sideways over the sand, seagulls wheel and land, and a sea turtle plods by the
shore; in the city park, pigeons peck about and clatter up when you come close, a cat and a fox
slink round and bats flit overhead; on the Moon, little green aliens with big glowing eyes and lit
antennae bounce about in twos, a saucer drone hovers and a glowing jelly drifts; in the wasteland,
rats scurry, vultures circle high, mangy three-eyed dogs sniff about and a giant beetle trundles.
`src/scene/wildlife/wildlife.ts` puts them out in the open (inside the walk, out of the clearings,
off the paths, clear of cabins, trees and rocks), the same each visit for the same
`world.treeSeed`, and moves them on each frame: wandering, pausing, turning smoothly, fleeing (or
taking off) when you come within a few metres, flying round and coming down to land. Every step is
checked against the cabins, trees and rocks, so nothing walks through a cabin. They're not solid
and can't be pointed at. One model is made of each style and copied, and every creature shares two
vertex-coloured materials, so each costs a few small draw calls; all of it is freed with the world.

Rooms are furnished the same way, from `src/scene/decor/styles/` (pot plants, a fern, a cactus, a
tall fig, vases, a sculpture and a standard lamp), keeping the contract in
`src/scene/decor/contract.ts`. A style gives how much floor it takes and whether it goes in
corners or against walls; tall ones are for corners only. `src/layout/decor.ts` stands them
around the edges, in corners and on stretches of wall with nothing on them, never in front of a
poster or where a door swings. Each one is its own height, from squat to tall (never over
2.2 m), and its own colours: terracotta, glazed or painted pots, several shades of foliage,
different stones for plinths. Some glazed ornaments take the site's accent colour. Each room looks
the same on every visit, and they can't be walked through. Trees and decorations are both built
from the shared pieces in `src/scene/lowPoly.ts`.

### How each kind of content is shown

Every tag the extractor reads is shown in the way that reads best on a wall, a few metres off:

| On the page | In the building |
| --- | --- |
| Headings, paragraphs | On posters, in the site's fonts and colours, a major heading starting a fresh poster |
| `ul`, `ol` of words | A bulleted or numbered list on a poster, nested lists set in, in the site's marker style |
| `ul`, `ol` of links: menus, topic lists, link columns in a footer | A **board of hatches**, one to each link, under the heading that introduced them. A hatch is a little door that swings open, like the doors do, onto where its link leads |
| Cards in a list (a picture, a title and a blurb, all leading one way) | Larger hatches, each with its picture, title and blurb |
| Cards built from plain boxes: a shop's "Gifts for her / Gifts for him", a strip of offers, a row of story teasers | The same: three or more alike boxes side by side (two, if they're pictures), each a heading or picture with a few words and leading one way, are a board of hatches. Wrappers that only arrange them, such as a row within a grid, are looked through. A card's heading names its hatch, its other words (such as a price) go beneath, and its button ("Shop now", "Read more") is left off. Pictures marked as decoration for screen readers are still used, as cards' usually are |
| A secondary `nav` that's a row of links, with separators at most | A board of hatches |
| `table` | A **board of its own**, sized to the table: narrower than a poster for a small one, up to 3.6 m wide for a wide one. Column widths follow the content as a browser's would, with no word ever broken where it fits; past that the text shrinks a little rather than break words. Column headings are bold on a tinted band, row headings bold, numbers, amounts and times right-aligned, and rows faintly striped. A long table carries on to further boards, each headed "(continued)" with the column headings repeated. Its `caption` is shown above it |
| `dl` | Terms in bold, each with what it means set in beneath it |
| `details` with its `summary` | The question in bold, the answer set in beneath it. Answers are shown, as there's nothing to click to open them |
| `figure` with `figcaption` | The picture with its caption beneath, smaller and in italic, never parted from it |
| `blockquote` | Set in, with a bar down its side, its attribution beneath |
| `pre`, `code` | In the site's code font, spacing kept |
| `sup`, `sub` | Raised and lowered, and never split from the word they belong to, as in H₂O |
| `q` | In quotation marks, which a browser adds with CSS |
| `kbd` | Drawn as keys |
| `strong`, `em`, `mark`, `del`, `ins`, `small`, `abbr`, inline `code`, links | As styled on the site |
| `img`, `picture`, `svg`, a `video` with a poster image | A picture, in the flow of a poster beside its words, or on its own if it's large. Words shown on hovering over a picture (its `title`), when they're a sentence of their own, become its caption, since nothing can be hovered over on a wall: xkcd's jokes are in them |
| `hr`, `address` | A rule across the poster; the address as the site styles it |
| `form`, `input`, `textarea`, `select`, `button`, `fieldset`, `legend`, `label` | **Form podiums**: labelled control panels in the page’s reading order, or on the room’s central podium for the case below. See [Forms in rooms](#forms-in-rooms) |
| `iframe`, `canvas`, audio, scripts | Left out: the first two cannot be driven by this browser, audio is not played, and scripts never reach the page. Form behaviour is the only exception, and only as data to the isolated evaluator described below |

A board carries its section's heading, and up to two short lines introducing it ("Read, watch
and be inspired", "Shop all offers", still clickable), so a section's words and its hatches are
seen together. Boards of hatches hang larger than they're drawn, up to 3.6 m by 2.6 m, so their
hatches can be read across the room. A wall's boards can be taller than its posters, and a room
grows higher to fit its tallest board, so that nothing is cropped or crammed.

### How a room is arranged

A page's major headings divide it into sections, and a section is kept together: a room is
filled a section at a time (at most six posters or boards, and no more than 18 m of them), and a
wall gives way to the next between sections unless keeping one whole would make the room much
longer. The menu's doors stand together by the entrance, half to each side, in the display policy
described under [Cabin intelligence](#cabin-intelligence-what-gets-a-cabins-attention), rather than
being scattered between the posters or simply taken as the page's first eight links. Room dimensions,
wall capacities and section spacing are unchanged; where the doors and overflow board fall, and what
gets priority, can change to follow what the page is for.

### What you see first

Whatever the page marks as its main content (`<main>`, `role="main"` and the like) comes before
banners, notices and sidebars. The site's logo and title stand on a podium in the middle of the
room. The far wall, facing you as you walk in, has the page's main picture, hung on its own as in
a gallery, with a brass plaque beside it at reading height: the picture's description as its title, and
its caption beneath (a `figcaption`, or the words shown on hovering over it, which is where xkcd
keeps its jokes). The page's words are on the side walls, in order. A page with no picture to lead
with has its opening words on the far wall instead, and one with neither, like a later room, hangs
the middle of its reading there, so the reading runs on round the room, with the door onward to
one side. The doors out are on the wall behind you, the one you came in by.

Pictures stay in the flow of a poster, in the page's order, next to the words they go with. A
heading and its picture aren't split between posters, and neither is a picture and the text after
it. One with no words around it is captioned with its description. A poster always has some
substance to it: anything too short to stand alone joins the text beside it.

Adverts are left out, recognised by their class names and ids, the networks serving them, their
standard banner sizes, and labels like "Sponsored". This can't catch everything, and sites' own
promotions are kept, since a shop's offers are part of its content.

### Logos

A logo that loads can still show nothing, so each one is drawn and inspected first. Artwork that
would vanish on the site's colour gets a black or white panel, and a blank image or featureless
block gives way to the site's icons. Inline SVGs take their computed CSS and any shared symbols
with them. A door always has a picture: the link's own image, otherwise the logo of the page it leads to,
otherwise the logo of the site it's in, and at the very least the HyperSpace logo.

### Pictures on posters

Images are scaled to fill their frames, cropping a little at the edges where the shape differs
slightly, and fitting inside where it differs a lot. Images under 100 pixels across or down aren't
hung at all, because they don't scale well, though one can still go on a door.

### Fitting sizes to a room

`src/layout/scale.ts` keeps a site's proportions where they work and clamps where they
don't. Body text always maps to 5cm high, whatever its CSS size; other text keeps its ratio
to body text, clamped between 0.75× and 3×. Images scale with their on-page size, up to what
fits on a wall. Text colours are kept unless they would be unreadable on their backdrop, and
then are moved only as far as needed.

### Links

| On the page | In the building |
| --- | --- |
| The main navigation, if it leads to content pages | A door in the first room, up to 8. Validity filtering happens before selection, and grouped menus get a category-diverse round-robin order |
| Paging links: first, previous, next, latest, random, as a web comic or a blog steps through its pages | Doors named for the way they go, first in the door order when they survive filtering. **Previous** and **Next** stand either side of the far wall's picture, the rest lead the other doors. A paging link that goes nowhere, as "Next" on the latest comic does, is left out |
| Main navigation beyond what doors can hold | An entrance-adjacent board of hatches at the start of the first wall run, ahead of the page's ordinary content, in the same order. With only one or two left over, the opening poster carries them as a line of links instead |
| Other menus, lists of links, grids of cards | A board of hatches, one to each, after low-value destinations are filtered out |
| A link in running text | Clickable on its poster when it leads somewhere worth opening; low-value action links keep their words but lose the link |

The main navigation is picked by scoring the page's menus: being in the page header, labels
like "main" or "primary", position and length count for a menu, while breadcrumbs, footers,
sidebars and the like are ruled out. Pages with no menu element fall back to a header full
of links, then a list or line of links near the top, before the page's content gets going, as
xkcd's is. An entry of several links with only separators between, as "Feed • Email" is, is a
door or a hatch for each. Other menus follow the page's own content.

Paging links are recognised by `rel="prev"` and `rel="next"`, or by the words and arrows sites
use for them: `|<`, `< Prev`, `Next >`, `>|`, "Older", "Newer", "First", "Latest", "Random".
Only a list that's mostly paging links counts, so a headline beginning "Next" isn't one. A
paging door keeps its name, with the title of the page it steps to as its fine print.

The door policy is described in [Cabin intelligence](#cabin-intelligence-what-gets-a-cabins-attention).

A door takes the title of the page behind it, as "Gear" becomes "Gear - Alpha", only when that
title is about what the link said. Otherwise the link's own words stay its name, with the page's
title as fine print, so that xkcd's "Archive" isn't renamed after the site's slogan.

Doors and hatches lead to content, not to an action merely because a page offers it. Checkout, payment, “Add to cart/basket/bag”, “Buy now”/“Order now”, donation, feed, file and other low-value destinations do not become ordinary doors or hatches, even when a menu or button uses their words. A form’s own controls are not link destinations: submitting it is a form action, not a door you can open. Baskets and carts are different: “Cart”, “Basket (2)”, `/cart`, `/shopping_cart` and similar views get doors or hatches like any shop page, because seeing what you’ve put in one is part of browsing a shop. Search and category links can be content, especially as grouped menu destinations, rather than being discarded as the site’s search box.

Account links are context-sensitive, not a universal ban. On an ordinary page they are filtered as private/low-value doors and hatches; on a personalised page (one whose fetch used or received site cookies), account-looking links may be kept as content, because they can lead to the person’s own pages rather than to a stranger’s account area. Checkout, payment and basket-changing actions remain actions in either context. The words of a filtered link in ordinary content can stay on a poster without remaining clickable. Content decisions are heuristic, alongside the extraction-time rules in `src/site/linkFilter.ts` and the cabin rules in `src/site/intelligence.ts`; they are not an account, checkout, or rights guarantee.

Door labels use the link's text, with its `title`, `aria-label`, image `alt` or SVG title as
finer print where those add something. Cabin doors use the site's meta description.

Every room also has a door on its entrance wall, labelled "Back to the valley", which swings
open on the night sky and takes you straight back to the landscape. A door back to the
previous page appears as well when that isn't already the landscape.

### Styling

As much as possible comes from the site's computed styles:

| On the page | In the building |
| --- | --- |
| Page background colour, gradient or tiled image | Wallpaper (with a generated pattern and plaster texture if it has none) |
| Header or banner | The band around the top of the walls |
| Footer | The panelling around the bottom of the walls |
| Accent and commonest colours | Beams, carpet, floor tint |
| Commonest border colour | Picture frames, rails and skirting |
| Navigation link colours, font and weight | Doors and the sign |
| Cards and sections: fill, gradient, image, borders, radius, shadow | Drawn on the posters, full-width if they span the page |
| Fonts, weights, letter spacing, line height, shadows, underlines, inline highlights | Kept on poster text |
| Margins, list marker styles, table cell fills and alignment, image corners and cropping | Kept on posters |

Walls and floors also have bump maps, so that lamps pick out their relief.

## Tests

See [TESTING.md](TESTING.md) for every command, what the tests run against, how to regenerate the fixture captures, and how to try signing in, friends and email on your own computer.

```sh
npm test              # Unit tests (Vitest); seconds to tens of seconds depending on machine
npm run test:e2e      # Real Chromium/WebGL and the Firefox checks against local fixture sites (Playwright)
npm run test:coverage # Unit tests with V8 coverage and the thresholds below
npm run test:all      # Typecheck, then everything
```

The first end-to-end run needs `npx playwright install chromium firefox`. Most tests run in Chromium through software WebGL; `tests/e2e/firefox.spec.ts` is the Firefox scope and does not execute forms. Tests reach the app’s internals through a debug surface that only exists with `?debug` in the URL, and their interactions go through the real raycasting. Browser passes and screenshots are behavior evidence for those runs, not line coverage of the application, canvas/renderers, Workers or server entries.

### What the current coverage gate is, and is not

The forms/cabin integration milestone uses `npm run test:coverage` as a **ratchet**, not a certificate. The global thresholds are **83% statements, 75% branches, 83% functions and 86% lines**. On the fresh follow-up run for this release-candidate work, the whole repository measured **84.43% statements (21,705/25,706), 76.96% branches (12,739/16,551), 84.40% functions (3,431/4,065) and 86.94% lines (18,375/21,133)**. Those are the figures to quote for this configuration, not rounded-up “about 99%”. Unit coverage uses V8 over `src/**/*.ts` and `server/**/*.ts` (excluding `src/main.ts`); browser/integration tests are not counted as line coverage.

In addition, logic modules that are new or substantially new for these milestones must each stay at **≥99%** statements, branches, functions and lines: `src/site/navigation.ts`, `src/site/intelligence.ts`, `src/layout/pagePlan.ts`, `src/layout/feature.ts`, `src/layout/blockFormat.ts`, `src/layout/pageAction.ts`, `src/app/formOutcome.ts`, `src/app/hudKeyboard.ts`, `src/app/development.ts`, `src/app/hudOverlay.ts`, `src/site/linkFilter.ts`, `src/app/historyTrail.ts`, `src/app/navigator.ts`, `src/app/trailUses.ts`, and each avatar catalog/builder/view/runtime/collision/camera/settings module listed in `vite.config.ts`. These are floors for those files, not evidence that every runtime interaction was exercised. Raising a threshold because the suite improves is good; lowering one to make a change pass is not; adding coverage exclusions to manufacture 99% would be a different claim and was not done. Renderers, WebXR sessions and site behaviour are not turned into unit-covered lines by those gates.

The fresh unit evidence was **112 test files and 3,749 tests passing**, and `tsc --noEmit` passed. Those are unit/component results, not a headset or site-wide guarantee. Later headless Chromium runs against the same built app are reported separately in [TESTING.md](TESTING.md); browser assertions and images can show behavior, but they are not a 99% coverage number, and no whole repository-wide browser suite is claimed as exhaustive.

A literal request for at least 99% test coverage for the whole repository was **not met, and never has been**. The ratchet and per-file gates do not change that. Claiming 99% would require agreeing what scope counts and then a much larger coverage program over the currently unmeasured/low-covered application, canvas, renderers, Workers and server entries, not just the new logic modules. Browser assertions and images can show behavior, but they are not a 99% coverage number.

## Cabin intelligence: what gets a cabin’s attention

A page is not just poured onto the walls in source order. Before `planBuilding` sizes any poster or room, `planCabinPage` in `src/layout/pagePlan.ts` reads the extracted `SiteModel` through the page-intelligence rules in `src/site/intelligence.ts` and returns a plan. `planBuilding` then decides the size and placement of the feature, podium, posters, boards, doors and rooms, and returns those decisions on `BuildingPlan.intelligence` as `{ diagnostics }`. The raw plan keeps the primary form in its blocks; `planBuilding` removes it only when it will actually stand on the podium. The report you can look at in Development mode comes from the integrated plan, not a second guess at what the rooms ought to say.

This is layout intelligence, not a second browser, a safety proof or an understanding of what the page means to a human. It sees the extracted text, structure, links, forms and page’s personalised state. It cannot know that a word is ironic, that a shop’s real stock is wrong, or that an unrecognised destination is sensitive.

### Doors: filtering, then order, then overflow

Main-navigation links are filtered for validity before there is a door contest, using `analyseLink`, and duplicates at the same address are dropped. Paging doors that survive keep their earlier special place; eligible paging doors other than **Previous** and **Next** come before ordinary menu doors, and Previous/Next still flank the far-wall picture.

What remains is not taken flat from the top. If the menu has visible group labels from the page’s navigation structure and more than one group, the first link of each group, in order of first appearance, is taken, then further rounds until the menu is used up. With one group, or no groups, the page’s original order is kept. This makes a long shop menu show its categories rather than eight adjacent links from one aisle, while a flat menu stays as it was. Groups come from the page, not from the app inventing aisles.

Only the first eight doors fit the entrance. The rest are not appended after every poster and room, where a visitor would have to walk past the whole page to find them. They become an entrance-adjacent overflow destination at the start of the first wall run: a board of hatches when there are enough, or a line of links on the opening poster when there are only one or two, still in the same door order. A hoisted search form can come first, with the overflow board after it. Overflow links obey the same content filtering as doors.

### Content, product details and features

The same pass makes small judgement calls and records them: repeated form blocks can be dropped, unsupported forms become explanations instead of controls, invalid or low-value entries in link grids can be removed (or the whole grid dropped), low-value link runs in prose lose their destination while their words remain, and disconnected short text fragments can be dropped or kept for review. Ordinary substantive text, media, tables, lists and link grids are kept rather than rewritten. Product-page work kept item names, descriptions, prices, stock, images and links through this filtering, rather than mistaking their short fragments for interface debris.

Those blocks also feed the room’s opening. `pickFeature` in `src/layout/feature.ts` chooses the far-wall picture, or, with no picture, opening prose for a lead poster. A lead must have enough to it; it can draw on up to three paragraphs, and its window closes at the first non-prose block after prose has begun. That can change which paragraphs open an editorial page compared with earlier runs. Room dimensions are unchanged, but which blocks are placed first, where overflow hangs, and which form becomes primary can legitimately change. The section spacing is still the one described above.

### Forms get attention in a set order

Forms are first-class content in that plan, not stripped before a page is read. The planner first applies form-intelligence support checks, then prefers a single clear task form over a search, while still using a site search when there is no POST task to carry. The exact podium rule, including when a detailed GET search stays on the wall, is under [Seeing them](#seeing-them). A hoisted search is moved once, not copied, ahead of the ordinary reading when it is buried or there is no higher-priority POST; with a competing POST, a near-top search can stay in place. Later rooms still carry that POST form on their podiums.

The diagnostics name these decisions with ids and kinds, such as `navigation` for drops, door choice and overflow; `search` for hoist/keep; `podium` for the form on the podium or why it stays on a wall; and `content`, `form` or `feature` where they apply. They are words in the plan, not hidden measurements. [Development mode](#development-mode) shows them live.

## Forms in rooms

Forms are first-class content now, not stripped with their fields before a page is read. This is Alpha scope: real, labelled controls, submission and basket state, within the limits below. It is not a general-purpose browser engine.

### Seeing them

A form has one of two places, chosen from what its page is for:

- **The room’s central podium.** A page with exactly one supported POST form that has a usable, enabled, visible submit button can make that form primary. It carries on every room’s podium, labelled with the site and with its own name, its method and destination, and its controls. This is what makes a typical product page’s **Add to basket**, a contact form’s **Send**, or a feedback form’s **Submit** the thing you see when you walk in. A POST add form keeps that priority even when the page also has GET filters, because the rule counts POST forms, not whether filters exist. Several POSTs (a basket with a remove form for each line, for example) select no single POST, and a page with no POST has no POST to prefer. The podium is tilted like the room’s existing sign, and its face is a live control surface, not a picture. The form panel must fit one podium page; if it does not, it stays a labelled panel on the walls rather than being clipped.
- **A preferred site search when no single POST claims the podium.** Search evidence, not merely a box’s presence, identifies a likely search form: an explicit search role weighs most, then a search-typed input, then search words in labels, field names, actions or buttons. It must also have a text query control and a submitter. Among candidates, the planner prefers that role, then input type, keeping the first in content order at the best tier. With no supported single-POST task form, this preferred search can take the primary podium even though it is not a product or contact form. The rival to beat is a POST with a usable submit, not a GET filter form; a POST search can itself be the single POST and is reported as a search podium.
- **Search placement depends on what the podium face would do to it.** A focused GET search that fits is scaled like a form and can stand on the podium. A detail-rich GET search, with filters, options or other fields, may only fit by shrinking. `planBuilding` measures its unscaled form panel against the podium face and computes the scale that would be used (`podiumScale`: the smaller of face-width/page-width and maximum podium height/page-height). If that preferred non-POST GET search would render below **95%** of its layout size, it is not put on a shrunken lectern. It stays, or is hoisted to, a full entrance wall panel with all its fields and context, and the room keeps the ordinary sign. In the integrated fixture, a focused search’s panel fit the podium, while the approximately 90% scale of the dense filter/results search kept it on the wall. A single POST search form is not denied the podium by this GET readability minimum. A wall search is an ordinary form panel, not a picture: activating its text control opens the same HUD keyboard as any other field.
- **A control panel in the reading order.** Every form that neither takes the podium nor is replaced for being unsupported is a labelled podium panel on the walls, flowing where it appeared in the page (or first, for a hoisted search), breaking between controls and repeating its heading on later posters. Sorting forms, several POST forms, non-primary searches and forms on pages that are mostly other content are shown this way. A page-wrapper `<form>` is read as both a form and the content it wraps. A form inside a list or card grid that is turned into a board of hatches is not separately shown; follow the card’s link to the page with its form. Shop result cards generally lead to a product page where its purchase form is available. Later rooms still have the primary POST podium, if the page yielded one, while a wall search stays content to read and use on the first wall.

“Supported” is not only about passwords and files. After extraction and before planning, form adapters run `normalizeFormIntelligence`, and the planner applies the same support rules again when it measures an integrated cabin. A recognised unsupported form cannot be the primary, is not kept as controls, and does not stand on the podium: planning replaces it with a non-control paragraph saying it is not supported and naming the reason. [Sending it](#sending-it) describes what is recognised and why that is a heuristic, not a payment guarantee.

A panel/podium shows:

- the form’s accessible name when it has one, then its fieldset legend, its submit button, or its action, plus the site’s title on a central podium;
- action as method + host/path, so “Add to cart” does not hide where it sends to (credentials, query and fragment are not shown; a path can itself contain a token);
- text-like controls as controls: text, search, email/url/tel and similar, and number/range; date/time/colour have no native picker or slider, but are shown as text with the page’s constraints. Checkboxes, radio buttons, textareas, selects and buttons are controls too. Selects list up to eight single-choice options or ten multiple-choice options individually; a longer single-select keeps the selected choice and a cycle control, while a longer multiple-select is summarised. Only the first 80 options from the page are read and can be shown, submitted or cycled; the panel notes when there were more, and activating a summarised multiple select cycles to one replacement choice rather than offering a general multi-select editor;
- labels (`<label for>` or wrapping), fieldset legends and groups, required markers, constraint hints where they fit, disabled and read-only states, and selected options;
- one dim line counting hidden fields, never their names or values. Hidden CSRF/session fields still go with the form;
- not a supported form: unsupported controls are not offered. In an integrated cabin a recognised unsupported form has already become the explanation above, so you cannot fill it in, put it on the podium or send it from the form path. Hidden fields in a supported form remain content the form sends, as below;
- a fixed two-line status beneath the controls: validation problems, what a script said, what the site returned, or whether something failed. Site words are shown as text, never as markup.

Controls must be inside the form element; a `form="…"` attribute does not bring in controls elsewhere in the page. Form actions resolve against the page address, not a `<base href>`. Field labels and buttons use the page’s words, including screen-reader-only product words on an “Add to Cart” button. Required and constraint hints are kept in the page’s fonts and colours as far as a canvas can; “optional” is not separately invented. Forms styling is simplified to readable panels, not a recreation of the site’s CSS box model.

### Working them

Activating a text-like control—an ordinary single-line text/search/email/url/tel-like input, a number or range shown as text, or a textarea—begins one field’s editing session and opens the HUD keyboard. That is true for a podium field and for a form panel on a wall, including a hoisted search; the keyboard does not depend on the form being primary. It is a semi-transparent DOM overlay over a dark backing, showing the field’s label, the form, whether it is required, its current value with a caret, and the live layer. It is the same control you activate through the room’s ray or with the mouse.

On the desktop, activation also focuses a real, screen-reader-labelled but visually off-screen input or textarea. The browser entry remains a text entry (`number` and `range` get a decimal input mode, not a number widget), values are the form’s strings, and ordinary browser focus, selection and editing continue while it is focused. The HUD value and caret mirror that field, and a HUD key changes the same FormController runtime state, then places the hidden field’s value and selection back at the controller caret. HUD pointer-down is prevented so clicking a key does not pull focus away from that field. Your physical or system keyboard therefore keeps working alongside the HUD: type, move the caret, select, then carry on with either. HUD keys are Letters, Shift, Symbols, digits, Space, Left/Right arrows, Backspace, Clear, Enter and Done. This is the layout keyboard’s layers and the form key path, not a second text buffer.

<p><a href="public/site/images/keyboard-transparency.jpg"><img src="public/site/images/keyboard-transparency-800.jpg" width="800" height="450" alt="The built Alpha keyboard over a fixture validation form at 1600 by 900. The field order code shows AB with a caret; the keyboard has letter, digit and editing keys, and a centred Transparency slider reads 25 percent with the note 0 opaque · 100 clear. The HUD also has Original and Decisions buttons."></a><br><em>The merged keyboard in a local fixture, with its session-only Transparency slider at the default 25%. This is a current capture, unlike the preserved <code>forms-keyboard.jpg</code> capture above, which predates the slider. Fixture form, not a live shop.</em></p>

On a headset, activating the field puts the same runtime editing state into the form that the room paints—the controller has no desktop text field to focus. The HUD overlay is the normal typing surface when the WebXR session provides a [DOM overlay](#development-mode); ray-activate its keys as you would any HUD button. The painted podium keys remain a fallback and compatibility path, not the preferred typing surface, and are what a session without a usable overlay can still use. They route through the same form-key code rather than a different set of values. The HUD keyboard is not gated by Development mode; the two Development buttons are.

The physical keyboard’s Enter and the HUD Enter are not new form semantics. In an ordinary single-line field, Enter submits the form by the same path a submit activation uses, with the first usable submit button and its name/value when there is one. In a textarea, Enter inserts a newline instead. Done simply finishes editing and commits the text through the form’s change path; it does not submit. Letters/Shift/Symbols change the key layer, arrows move the caret, Backspace deletes before it, and Clear empties the field.

Only one field is edited at a time, across forms and across desktop and headset entry. Activating another text control replaces it; activating a button, checkbox, radio, select or other non-text control, pressing Done, submitting, changing room, or tearing the building down ends the text-editing state and takes the keyboard away (while values you already put in the form stay with it). A HUD key press does not steal focus from the hidden desktop field. The system keyboard’s composition behaviour is not something the HUD key path imitates key by key.

The keyboard has its own centred horizontal **Transparency** slider, the same kind of control as the Development panels’ but independent of them and available when Development is off. Higher Transparency lets more of the cabin show through, from **0 opaque** to **100 clear**; it starts at **25%** (75% opaque backing) each time a new keyboard editing session begins, and changing it restyles the keyboard immediately without hiding its keys, label or caret. The chosen value is kept while that keyboard stays open, including when you switch layers or edit a key, but it is not saved to Settings, configuration or your account, and a new session starts at 25% again.

On a desktop it is a real focusable range input. Taking focus to use it does not finish the text-editing session behind it: the field’s selection is kept, and pressing an ordinary editing key returns focus to that field and lets the browser perform the edit there, while arrows, Home/End and similar keys stay with the range. Only when focus leaves the keyboard area for something else does the hidden field get its usual blur and commit. You can also drag or click the range with the pointer; HUD keys prevent their pointer actions from pulling focus out of the field. In a headset it is part of the same DOM overlay when one is granted, so it follows that overlay’s availability and focus behaviour; the painted podium keys are a fallback without it.

<p><a href="public/site/images/forms-keyboard.jpg"><img src="public/site/images/forms-keyboard-800.jpg" width="800" height="450" alt="The HUD keyboard open over a Search form in a Fieldfare Market fixture cabin, an invented grocery-style test market, not Tesco, showing the field label, current value “Cable” with caret, and letter, digit and editing keys. This capture predates the Transparency slider."></a><br><em>Typing “Cable” into Search on the Fieldfare Market fixture, an invented grocery-style test market, not Tesco. The same form state backs the podium field and the HUD keyboard. This capture predates the slider described above.</em></p>

IME, multi-field editing and composition were not manually exercised for this milestone. Desktop’s real entry remains the text-editing element; in a headset there is no claim of a system keyboard beyond whatever that browser itself offers.

Buttons and choices work by looking at them and pressing, as poster links do. Selects are choices on the panel rather than native dropdowns.

Choices apply immediately to that form’s state, then any eligible change behaviour can run. Text state updates as you edit, but site code does not: there is no `input` event dispatch, and typing or a keyboard key does not run behaviour. Change behaviour runs through the page’s inline `change` handler, if any, only when text behaviour is committed—on a real desktop-entry blur/Enter (or Escape), with Done/Enter on the HUD keyboard—and for checkbox/radio/select controls when activated. A podium action that instead uses the app’s entry-blur path can put the latest text into the form without dispatching a change handler, and submitting uses the latest state without promising a change event happened first. The app controls the caret and layers; a handler sees the state at dispatch, not every keystroke.

Change behaviour is not a validation gate by itself. A handler that throws, times out or cannot be run is reported in the two-line status and does not, just by failing, make the form unsubmittable; entries and any mutations it managed to make remain. A later submit runs submit behaviour separately or submits natively if there is none. What can persist is `setCustomValidity` text (until you edit that control, the handler clears it, or reset), and other control/element changes applied before a failure. Truncated pages with detected target handlers are different: the change itself is kept but its handler is refused, as below.

Each form keeps its state while you stay in the building, across rooms, but leaving the page discards it. Reset restores the page’s defaults after a cancelable reset handler, if behaviour can run; on pages too large for behaviour, detected target handlers make reset refuse rather than reset, while undetected/no-handler pages reset natively. A timed-out or failing reset handler makes the room keep the live state rather than guess no veto. Desktop text entered in the real input/textarea also lives in form state as you edit; Done, Enter, submission, a blur or navigation decides when behaviour sees it. Leaving the building discards that unsubmitted state.

Unsubmitted fields are not saved to your account, bookmarks, history or session, deliberately: a form can contain private words. That is about what you typed but didn’t send. A field sent by a GET form is part of that request’s URL; if the answer becomes a new cabin, that URL is saved ([below](#sessions-and-baskets)), while a GET outcome that stays in the cabin pushes no results history. Either way, don’t put private words or tokens in GET forms.

### Validation

A form submitted in the room is checked before anything is sent:

1. The page’s own constraints, through the browser’s real form elements: required fields and groups, lengths, types, numbers/ranges/steps, and patterns. `novalidate` on the form, or `formnovalidate` on the button, skips this, as in a browser. Read-only, disabled and hidden controls don’t take part, though successful hidden fields are still sent.
2. Patterns are **not** run in the browser’s regular-expression engine, because a site can choose one that takes exponential time and would freeze your room. They are evaluated in a WebAssembly QuickJS sandbox with time, memory and stack limits; nested quantifiers such as `^(a+)+$` are refused, not just capped. A pattern whose logic we can’t check safely, or which takes too long, makes the form unsubmittable with “This form’s validation could not be run safely”, rather than a guess that it passed. This runs lazily, only for forms with a pattern, and loads its engine separately from the usual room.
3. Then any site behaviour that can run, [below](#limited-javascript-for-forms). A custom validator can reject a value the input itself accepts, set a control’s validation message, stop submission, or let it go to the site.

If validation fails, the room shows the browser’s or site’s message, focuses the offending control where it can, stays put, and sends nothing. On a page whose behaviour can run, if custom behaviour fails, times out or asks for something the sandbox can’t do, the submit is **not** sent: this browser does not silently drop a failing submit handler. Forms with only native constraints can still submit when there is no submit behaviour to run. This is not a promise that every change handler already ran or succeeded; see [Working them](#working-them).

### Pages too large or complex for behaviour

Before applying the execution caps, extraction looks through the whole page for inline event-handler attributes (`onsubmit`, `onclick`, etc.) that could touch each form: on the form itself, its controls/submitters, fieldsets, labels, legends, other descendants, or ancestors from which events could bubble. Only the presence, element kind and scope are kept, never handler source, attribute values or form values. The limit that matters is the isolated execution snapshot, not a judgement that a shop is “too big”: among others, more than 4000 extracted elements, more than 400 handlers, too many or too-large scripts (48, or size budgets), or an oversized attribute or handler can mark it truncated. Real large pages can hit this because of one long SVG path or data/gallery attribute, even with ordinary forms.

On such a truncated page, every form starts idle with:

> “This page is too large or complex for HyperSpace to run its site behaviour. Forms may work as ordinary browser forms, but the site’s scripts and custom validation code don’t run.”

If extraction found any target inline handler for a form—not necessarily one for the event being used—that form is **not** treated as an ordinary HTML form. Native validation still runs first. If it passes, submission, a plain-button click, reset, or a change commit then stops with an error leaving entries in place, without confirmation, executor, network, navigation, Ajax or reset. The message names the action, for example “It can’t be submitted here. Your entries are still on the form.” Detection is deliberately conservative and event-agnostic.

With no detected target inline handler, the capped page uses ordinary native fallback: scripts and custom validation code do not run, but a GET form is sent and its answer judged by the outcome rule, a POST form makes its request and outcome, hidden fields are sent, reset resets, a plain button simply stays, and change/text commits only keep control state. Detection sees inline attributes only. Behaviour registered from a script (`addEventListener`, property handlers, framework/runtime delegation), external bundles by themselves, or anything needing layout/parser is not detected or run; if no inline attribute is found, submission can succeed without that behaviour ever running. A detected-handler-free GET still goes through the outcome check under [After a form sends you elsewhere](#after-a-form-sends-you-elsewhere); it does not necessarily become a new cabin merely because it was sent. There is no silent-validator guarantee on truncated pages; the podium notice is the disclosure, not a per-form proof that no custom validation mattered.

### Sending it

Only HyperSpace sends, and only after you activate a submit button, or Enter in a single-line field. Enter uses the form’s first enabled submit button if it has one, with that button’s name/value; if it has none, submission proceeds without a submitter. That is not a recreation of every browser’s implicit-submission rules (which depend on the fields and button). A real browser-equivalent request is built from the form: in page order, named, enabled controls that are successful; checked checkboxes/radios with their values (`on` when they have none); selected options that were read; text and hidden values; textarea line breaks as CRLF; only the button used, with its name/value and any `formaction`, `formmethod`, `formenctype`, `formnovalidate` or `formtarget`. Targets other than this page (`_self` or empty target) are refused, because a 3D room has nowhere to show a new tab. Encodings are form-urlencoded, multipart without files, or text/plain. GET replaces the action’s query as a browser does; POST sends the body. The clicked button can change where and how it goes.

Actions must be http or https with no embedded credentials. A form whose effective action is outside the page’s exact origin—scheme, host and port—asks for a second activation within 15 seconds first, naming the other host; same-origin forms don’t. This is an exact-origin check, not “same site” across subdomains/schemes/ports. Redirects are followed later and aren’t pre-confirmed.

Payment and checkout are not a supported use. This Alpha has no real buying flow, card-entry chrome, account sign-in, payment guarantee or confirmation that an order was placed. Do not use HyperSpace to pay or to sign in to a site; sites’ own terms/privacy and our [Privacy Policy](/privacy/) apply.

Recognised checkout, payment and card forms are different from other ordinary forms now. Form adapters run `normalizeFormIntelligence` when they read a form, and planning applies the same checks. Alongside password and file controls and unusable actions, a supported form can be made unsupported by payment signals such as:

- fields identified by type, name, label or `autocomplete` as card numbers, card security codes (CVC/CVV/etc.), cardholder names or card-expiry details, including some concrete hidden card fields;
- checkout, payment or order action paths, labels or fieldsets, submit buttons such as “Pay now”, “Place order”, “Checkout” or similar, and submitter-specific `formaction` overrides;
- combinations whose weights add up to the support threshold (7): for example, a card field on its own, a generic expiry plus a checkout address, or several weaker signals together. A lone “order” address or generic expiry is not enough by itself, and address or contact wording, or card words merely inside a textarea’s value, is not a card control.

Such a form is refused through the same unsupported-form support path as a password or file form: in an integrated cabin it is replaced by its non-control explanation and cannot be filled, podium-carried or submitted. There is no special card-entry interface.

That recognition is a heuristic, not a guarantee or a security boundary. It looks at extracted field/action/button/fieldset signals, not at what a merchant will actually do. It can miss a checkout that uses unfamiliar names, ordinary-looking text/number fields, script-only behaviour, a disguised destination, a later step, or another kind of payment; and it can decline a form whose words look like checkout without being one. Merely having payment words in a textarea value does not refuse it. The absence of detection does not make a real payment supported, safe or okay to send; a form that is not recognised as payment can still be filled and submitted like an ordinary form, just as any ordinary text/number card field could before this rule. Building it this way reduces ordinary accidental checkout/card submission; it does not make HyperSpace a way to buy things, and nothing here verifies card data, merchant legitimacy, fulfilment or PCI compliance.

Redirects are followed manually with the same SSRF checks and caps as the proxy: only http/https, every hop checked, five redirects and the usual time/byte limits. 301/302/303 change a POST to GET; 307/308 keep method/body. What a redirect is allowed to carry depends on the hop, exactly below. Sites that refuse the proxy, challenge it, or need a browser fingerprint it doesn’t have won’t be worked around.

### Full-page answers, and Ajax answers

What happens next depends first on how the page handled the submission, then, for the outcomes below, on what the answer actually offers to a script-free room:

- **A plain POST submission that no script prevented** is still a navigation, even if the site answers JSON, text or an error page. Redirects are followed. The final response is loaded into a new building: its title, HTML and controls, its own error if it had one, at its final address. The current room and form state are gone, as a browser would leave the page. It does not go through the GET outcome comparison below merely because it is a form; the rare exception is a script-driven navigation from a form that then leaves through the same navigation path described there.
- **A POST with nothing to display**: a 2xx response with no content (204, or an empty non-HTML body) leaves you in the room, says the site accepted it, and reads the original page again with GET, never replaying the POST, showing the fresh basket/content and any message. If that refresh fails, the form outcome is still reported and the room kept, with a warning that the page may be stale.
- **A script preventing the default and using `fetch` or `XMLHttpRequest`** is Ajax. The handler runs to completion in the sandbox and its requests are performed under the same limits; what it does with the answer decides what you see. The app only sends initially same-origin Ajax targets; a same-origin request may redirect elsewhere, with whatever can cross that hop under [Keeping it safe](#keeping-it-safe), and the handler can read the final response across origins without CORS. The room stays put. Response words and field changes show at the podium, and a successful POST that could have changed state makes the app read the page again with GET afterwards and put its fresh basket/count into the room. If a same form is still on the refreshed page, the typed values and message are kept on it; a redesigned/missing form can’t carry them. A GET handler that returns another whole HTML page may replace the content without inventing a history entry. If the handler instead asks for a full-page navigation (`location`, `replace`, `pushState`), that is one of the outcomes under [After a form sends you elsewhere](#after-a-form-sends-you-elsewhere), reported as a push navigation rather than reproducing each browser history API distinction. Handler navigation takes precedence over an Ajax response if both happen; timeout/error without prevention fails first.
- **A script preventing the default but doing nothing** is a client-side result: stay, show whatever it changed or said, and if it said nothing, say that it stopped without a reason rather than pretend it submitted.

Failures keep your values and say what happened. A timed-out or failed request that might have reached the site is reported as such: don’t press again without checking the basket. Client-side validation/Ajax timeouts and messages come from the sandbox or the site, marked as far as we can; nothing is injected into rooms as HTML.

This is enough for ordinary, server-rendered baskets: browse to a product, fill or choose what the form offers, Add to basket, then open Basket/Cart like any other page. The fixture in `tests/fixtures`/Playwright exercises search and filtering, native full-page add, Ajax add, both success and error messaging, and basket views. It is not a promise that every shop’s JavaScript cart, account or checkout will work; see [Limitations](#limitations).

### After a form sends you elsewhere

Native GET forms, and script-triggered navigation outcomes that reach the app’s `finishFormWork` navigation path (`visitSite(..., true)` before this rule), no longer replace the building as soon as the request is made. After submission, the app invalidates its site/preview/page-info caches as it did before, fetches the target’s final model, compares what that final response offers with the current page, and only then decides. This is a readable-content check, not a search-engine relevance judgement and not proof that results match what you meant.

- **Changed, readable results or content enter the cabin.** A response with readable text beyond boilerplate, meaningful structure such as images, a links/results list, a table, a form worth working, or no-results wording can be a new room. No-results text, images and forms count; a full results page carrying a “please enable JavaScript” note still enters, because the rest of it is readable. Entering pushes one history entry, as an ordinary navigation would, and the new cabin is the results. A final URL reached after redirects is the URL whose content is judged and entered.
- **A script-only or otherwise unreadable page stays in the current cabin.** An empty application shell, “JavaScript required” placeholder, loading skeleton, no other readable content, or a page whose only form is not new is not somewhere to walk into. You keep the current room, the form and its values; the form gets a red error status saying **“This page didn’t provide readable results. It may need JavaScript; your entries are still here. Try an ordinary browser.”** and the HUD shows the same message.
- **A problem response stays too.** A 403, 500, other HTTP/site problem or error page does not become a room replacing your form. The status names the problem, such as `The site answered with HTTP 403: … Your entries are still on the form.`, and your entry state remains. A network/load failure also stays and reports what failed.
- **The same visible page stays too.** If the page has readable content but its rendered model is unchanged, submitting again for another query does not pretend a new cabin exists. Different URL or changed hidden token alone do not make it new; the comparison is about visible content/features, not merely the address or hidden field values. The status is **“The site returned the same page for this request. No new results or content were shown; your entries are still here.”**

Staying is not a navigation: no new room, no history entry, no teardown of the current room, and no resetting the form to its defaults. The typed values and the red runtime status remain on it, and Development mode’s form attention can show that status and message. Submitting again is possible, but this is not a basket/transaction guarantee. Cache invalidation still happens before the decision, so a form likely to have changed the site does not leave earlier pages fresh merely because its answer stayed here; a preview already in flight can still finish afterwards, as before. Focus and editing are not kept as a live typing session: submission ends editing, and the status is a message to read, not a promise that the caret, field focus or exact productivity state survive for immediate continued typing. POST full-page navigation and Ajax outcomes keep their own semantics above; only the rare script-navigation path that uses this same outcome flow gets this comparison.

<p><a href="public/site/images/forms-results.jpg"><img src="public/site/images/forms-results-800.jpg" width="800" height="450" alt="A Fieldfare Market fixture results cabin, an invented grocery-style test market, not Tesco: a detail-rich Search form kept as a wall panel with filters, plus results on posters and a menu board, with no form on the podium."></a><br><em>A filter-rich Search on the wall rather than a shrunken podium, and its results cabin, on the Fieldfare Market fixture, an invented grocery-style test market, not Tesco.</em></p>

### Sessions and baskets

Sites’ cookies are not shown to your browser, and your HyperSpace sign-in cookie/Authorization is never sent to them. Instead, **entry-page requests and form/Ajax requests** use cookie jars kept in the app server’s memory. Cabin previews, link titles/logos and search-result dressing use plain cookie-free fetches. That stops a preview from using this browser’s site jar or putting something in its cookie-backed basket, and keeps door labels from being cookied for you. It cannot stop every effect: a URL can itself name a basket or token, a non-compliant site can make a plain GET change state, and sites can vary by address/client. Previewed titles/logos/descriptions may be kept as described above.

Each browser stores an opaque token in local storage (`vr-browser.site-jar`), used to name its jars; if storage is unavailable, it lasts only for that page visit in memory. Jars are further split by the caller: your account when signed in (`u:<account>`), or the client address without accounts (`ip:<address>`; behind a trusted proxy, the last forwarded address). Two signed-in people using one browser profile therefore don’t ride each other’s site sessions, because the account key differs even with the same token; signing out changes the caller to the address, and a public/non-account profile shares its jars as a browser profile shares cookies. Signing out or deleting your HyperSpace account does not erase this local token, and clearing site data only makes your browser forget it. In either case the server-side jars remain until they expire or the server restarts/evicts them, though a forgotten token can no longer select them from that browser; account-synced history is separate and isn’t cleared by clearing site data.

Jars are **host-only**, never widened by a `Domain` attribute to a suffix or public suffix; a `Domain` is accepted only when it exactly equals the request host, and the stored cookie stays host-only. Paths, Secure (HTTPS only), expiry/Max-Age, deletion and duplicate rules apply. Size/count limits apply too: per-host and whole-jar counts/bytes, response-header size, at most two hours idle or 24 hours from creation, whichever comes first, and removal when the store is full. Cookies aren’t sent to other origins even same-site ones, and `SameSite` is not used to relax that: the rule is exact origin (scheme, host and port), not “last two labels”, and even `SameSite=None` doesn’t cross it. This is stricter/different from a browser’s site model.

A room’s **assets aren’t jarred**: images, fonts and media loaded as room assets don’t get the token. An entered page’s HTML does, and so do the stylesheets and `@import`s fetched to lay that page out (with cookies, and any `Set-Cookie` they return stored). Form submissions, Ajax and eligible same-origin behaviour scripts use them too. A preview never does. Baskets/form HTML aren’t fetched through personal asset requests the way a browser might; only those content/data paths use jars.

Requests using one jar to one origin go one at a time, across entry pages, CSS, form posts and Ajax, because otherwise two requests could arrive before either got a cookie and build separate baskets, stranding a form token. That serialises that browser’s jar traffic to that origin; it doesn’t make another jar/origin wait, and doesn’t queue ordinary room asset fetches.

Site cookie values cannot be read by podiums, posters or your account/friends/feeds, and aren’t returned to the browser; hidden form fields can be read/sent because they’re page content, which is what a form is. Preview titles/logos come from cookie-free responses, but the room you entered uses the jar, so account-like pages can show personal titles; link-door previews fetch their target URLs without cookies but those URLs may carry their own data.

**Submitted form values can be saved in your history when the results are entered.** Unsubmitted field contents aren’t. But an ordinary GET form sends its successful named controls—hidden CSRF/session fields included—as the results URL’s query. When that outcome enters a new cabin, its address becomes an entry on the changeable [trail](#breadcrumbs), kept in:

- this browser’s local `vr-browser.session` history when you don’t have an account, and
- your HyperSpace account’s `/api/state` history when you do, making it available on your other signed-in browsers/devices, subject to the trail behavior below.

That history is not an ever-growing log. Arriving at a page already in the trail drops the later entries and opens the target fresh; repeated use of the same logical form from the results tip replaces that results entry while preserving the breadcrumb into the form, instead of keeping every use separately. Titles, query strings and final POST-response addresses are kept when they are in a surviving entry; discarded entries are gone from the trail rather than retained invisibly. See [Breadcrumbs](#breadcrumbs) for matching, pose and room semantics. None of this turns a site basket or account into something HyperSpace synchronizes; only the trail entries are kept.

When [After a form sends you elsewhere](#after-a-form-sends-you-elsewhere) keeps you in the current cabin instead, no results URL is pushed, so those submitted GET fields are not newly written to your history by that submission, although your current page, caches, account history and any earlier visits remain as they are. The same history rule applies to a final URL reached after a POST redirect, and titles can name personal pages either way. Don’t put private words or tokens in a GET form, and don’t visit/bookmark a page whose URL/title you wouldn’t want remembered. HyperSpace accounts don’t log you into sites, synchronise baskets across devices, or offer site registration, and a basket follows only this browser profile plus that server’s jar until it expires/restarts. Checkout is outside this Alpha. A site’s later form, if unrecognised by the heuristic above, can still be sent rather than being made safe by checkout words in its address.

See [CABIN-FORMS-REPORT.md](CABIN-FORMS-REPORT.md) for the implementation/test/Tesco live-site report behind those changes.

## Cabin formatting, and page-action diagnostics

Cabin posters are not a recreation of a site’s CSS engine. They lay extracted content out themselves for a walkable room. This milestone taught that pipeline to preserve and use more of what a page actually styles for controls and section fills: box size, padding, opaque fills and corner radii are carried into the model, blocks paint a section’s backdrop under cards and controls, and a paragraph that is essentially one control becomes a content-sized call to action rather than a full-column bar or a body-copy line-height box. The poster aims to paint the button at about the size the page gave it, within the room’s layout limits, and the link hotspot is the painted button box, not just the letters inside it. Fonts, positions, overflow, floats, transforms, real browser flex/grid and site scripts are not reproduced.

One special case is recognized beyond painting: a unique, prominent **cart/basket/bag view** link that follows a visible add/order outcome in the same content can be recorded as a page action. This is an emphasis and diagnostic decision, not a new purchasing machine. The application does not submit it as a form, call a basket endpoint, treat it as Add to Cart, move it into a podium, sign you in, or assume the item was really added; the page’s words are evidence for presentation, not proof of an order. It stays where its content appears, as a real link hotspot, and Development mode reports the decision or why it was rejected. Checkout, payment, personalized and ambiguous links are not made safe merely by sounding like checkout. Other links remain ordinary poster hotspots or page content under the existing rules.

This came from a saved, real Adafruit **Added to Adafruit Shopping Cart** page for product 5200, where “View Your Cart” is an ordinary `/shopping_cart` link, not a form or basket mutation. Before the change, its nearest decorated ancestor was a one-pixel-right-border box, so the section’s black backdrop and the link’s blue button were painted badly and only the text rectangle was clickable; with the change, the section reads as a black panel and the button is a bounded blue CTA whose whole painted region activates. The fixture and browser test exercises desktop and narrow room captures, the actual poster hotspot padding, and activation into a local fixture cart, not a live purchase. It is evidence for that captured shape and the generic control rules, not a promise about every Adafruit page, product or future layout. “Return to Shopping” in that page has no safe non-JavaScript destination (its page behavior is `history.back()`), so it is shown as words, not given an invented working action.

## Development mode

Development mode is for examining how a cabin was made, especially while developing HyperSpace. It is **on by default in this Alpha**: `development.enabled` is `true` in `public/config.json`, and the setting is deployment configuration (`AppConfig`), not a Settings-page toggle for each visitor. Set it to `false` and reload to hide the controls; the form keyboard and its Transparency slider are not Development controls and remain available. The config is read when the app starts, so an already-open app does not change by itself.

When it is on, two distinct HUD buttons appear alongside the usual controls: **Original** and **Decisions**. They are separate buttons, not one “development mode” button; press either to toggle its panel, press the same one again to close it, or press the other to switch panels. They are real 3D HUD controls: mouse them through the pointer/ray path, or point at them with a WebXR controller and pull the trigger. They work while a headset session is presenting, but a DOM panel in a headset also needs the overlay described below.

<p><a href="public/site/images/forms-cabin.jpg"><img src="public/site/images/forms-cabin-800.jpg" width="800" height="450" alt="A HyperSpace cabin for the Fieldfare Market fixture, an invented grocery-style test market, not Tesco: category doors, an entrance-adjacent menu board, posters and a Search form on the central podium, with Original and Decisions buttons on the HUD."></a><br><em>A cabin from the Fieldfare Market fixture, an invented grocery-style test market, not Tesco. The central Search podium, doors and entrance board follow this cabin’s plan.</em></p>

### The panels

Both panels are responsive DOM overlays over a dark, semi-transparent backing, readable at phone and desktop widths, with scrolling when the content is longer. They can take mouse/touch input and keyboard focus: the slider is a labelled range input, the Close button and panel controls are keyboard reachable, and focus outlines stay on the overlay rather than moving the walker. Real HUD ray activation opens them; that is separate from using the keyboard inside them.

Each panel has a centred horizontal slider labelled **Transparency**, with the note **“0 opaque · 100 clear”** and a live output percentage. Higher values are more transparent; 0 is fully opaque and 100 lets the backdrop show through entirely. It starts at **25%** (a 75% opaque panel background). Changing it restyles the open panel immediately. The value stays as you switch between Original and Decisions and across ordinary panel toggles, but it resets to 25% when the building is torn down or rebuilt and on a fresh page load, along with the panels themselves.

**Original** shows the script-free layout document HyperSpace actually fetched and laid out for this cabin: `SiteModel.source.srcdoc`, scaled to the panel width and scrollable, inside a sandboxed iframe. Alongside it are the cabin URL, any different page URL the model reports, and the final response URL after redirects when the source carries one (even if it is the same address); if no final URL is reported, the panel says so. This is not a pixel-perfect browser screenshot, a live embed of the original site, or a newly sandboxed execution of its JavaScript. Site scripts did not run in that document, and there is no original DOM to query. A layout is browser-dependent in real life; cookies, bot protection, client differences and server responses can make what HyperSpace fetched different from what you would get in an ordinary browser. Opening it can ask the app’s proxy for the document’s already-rewritten images or fonts again, subject to the source’s CSP and `no-referrer` policy; that can reach the proxy and, on a miss, the site serving a resource, but it does not execute site scripts, keep site cookies for room assets, or make links/forms into working shortcuts. It is a panel to inspect, not a page to operate.

**Decisions** shows the rendering decisions for the cabin actually open. Where the plan carries `BuildingPlan.intelligence`, it lists the diagnostics in order with their ids, kinds, subjects, actions and reasons: door drops and selection, category-diverse order, overflow placement, search hoist/keep, the podium or why a form stays on a wall (including the measured scale behind a search-podium refusal), and content decisions such as filtering or fragment review. It also shows the page and any problem status, blocks before and after ignore rules, links, ignore-rule matches, rooms/posters/doors derived from the plan, which form is on the podium, and form attention/outcomes: focused control labels, whether the typing layer is active, status and any non-idle message. These are diagnostics and derived layout facts, not a hidden rerun of the planner, and diagnostics that are absent, malformed or omitted are said to be so; the panel then labels the room facts as derived instead of presenting them as planner reports. It refreshes on form state and outcomes and on room changes while open.

<p><a href="public/site/images/forms-development.jpg"><img src="public/site/images/forms-development-800.jpg" width="800" height="450" alt="The Decisions development panel over a Fieldfare Market fixture cabin, an invented grocery-style test market, not Tesco. Transparency is at 0 (an opaque panel), with planner diagnostics for doors, overflow, search, podium and content, and room facts."></a><br><em>Decisions in Development mode on the Fieldfare Market fixture, an invented grocery-style test market, not Tesco, with Transparency at 0% (fully opaque), so the diagnostics read against a solid panel. The diagnostics shown are the cabin’s own plan, not a mock-up.</em></p>

### Panels and keyboards in a headset

The 3D HUD itself is in the scene, so controller-ray activation works while a WebXR session presents, with or without a DOM overlay. DOM content is different. HyperSpace asks WebXR for an optional DOM Overlay through three.js’s `VRButton` (`domOverlay: { root }`, with `dom-overlay` as an optional feature), using the same overlay root as the HUD keyboard and the development panels. Support varies by headset and browser: a session that grants one can show those DOM surfaces over the immersive view; one that does not cannot. Optional means headsets without it can still enter VR.

When a session presents without a DOM overlay, the app flashes a warning that panels cannot be shown there. With Development mode on, that warning names the development panels; otherwise it points you to the podium typing keys. This is not a promise the overlay was granted, and there is no separate way to force DOM into a session that refused it. The painted podium keys remain the existing fallback/compatibility path for typing there. Development panels themselves have no painted equivalent, so they are unavailable in such a session; use a desktop browser, or a headset browser that grants a DOM overlay. Automated tests exercise the HUD keyboard and development buttons in Chromium through a ray/presenting seam, but they do not drive a real headset session, real controller hardware, room-scale comfort, or an actual DOM Overlay grant. Desktop behavior is what has been verified headlessly; no physical headset validation is claimed.

## Limited JavaScript for forms

A site’s validation and submit behaviour is useful and often necessary, but running that site’s scripts inside HyperSpace would compromise the app: its origin holds your signed-in account cookie, local storage, friends, feeds and the proxy. A form validator is not trusted code just because the page you’re reading shows it.

So there are two layers, deliberately not a browser engine:

1. **The page you see never gets scripts.** The layout iframe keeps its scriptless sandbox and CSP, scripts/handler attributes are removed, and no site script is evaluated by the layout document or the app page. Nothing a site does can touch the app, another site, your headset controls, or any room except through the narrow results described here.
2. **On a page within the execution limits, form behaviour can run in an isolated QuickJS sandbox**, in a Web Worker on your device, when a page voluntarily ships inline handlers or inline scripts that could matter, or such scripts plus eligible same-origin external ones. It gets a synthetic DOM over the extracted form/elements: fields and their values/checked/selected state, attributes, labels, basic `querySelector(All)`, forms, events, constraint validity supplied by the browser, `preventDefault`, and simple style/text mutations. It has no layout, CSS engine, images, browser storage, cookies except the page text it was given, timers, workers, modules, navigation, or arbitrary DOM/parser. `eval`/`Function` stay inside the sandbox and are bounded, but modules are not loaded.

Pages over the execution snapshot limits do not get this sandbox, even if they ship behaviour; the capped-page rule cited above decides whether a form may submit natively or must refuse a detected inline handler.

Execution is bounded, on pages whose snapshot isn’t truncated: a context is created lazily on the first behaviour and kept for that building; scripts, elements and output are capped; 48 MiB memory, a 512 KiB stack; a registration budget (~1.2 seconds) and per-event budget (normally under a second for synchronous behaviour, up to 15 seconds when a handler plausibly waits for the network); an interrupt deadline; and the Worker is terminated if it overruns its last-resort timeout. An infinite `while (true) {}`, a recursive function, a huge allocation or an adversarial pattern stops that handler, not your room. After a fatal overrun the context is not reused for later events. Registration/script exceptions don’t automatically kill a form: later scripts still run, and outcome is judged by the selected submit/click/reset handler. A submit/click/reset handler that itself blew up fails that action rather than being skipped. Change-handler failure is different, as above. A truncated page never gets this executor; see [Pages too large or complex for behaviour](#pages-too-large-or-complex-for-behaviour).

Network is **not** available to handlers while they register, while native/pattern validation runs, while typing, or for a change commit. External script files for eligible behaviour are fetched separately through the proxy during registration, with the page’s jar; that is script loading, not a handler’s network. After you activate, network becomes available to a submit, plain-button click or reset handler (not a change handler), only through the sandbox bridge: GET or POST, absolute or page-relative http/https, JSON/text body, a handful of ordinary fetch headers allowed by the endpoint (below), up to a few requests and capped bodies/responses. A submit-time custom validator runs in that handler call, so it can use the network before deciding. The app requires the behaviour’s chosen Ajax target to be same-origin with the page; actual form posts can initially target another origin without this restriction, untrusted as below. Handlers never see cookie values. Browser-style Ajax can read its response inside the handler; navigation it asks for is reported, not performed. What happens on redirects is precise below. HttpOnly cookies are never visible to the handler, though hidden input values are page content.

Only same-origin targets chosen by the page’s behaviour are performed for Ajax in the app: an absolute or relative URL resolving to another origin is refused rather than passed through. A same-origin Ajax URL may redirect elsewhere, however; Ajax isn't CORS-limited and the response returned to a handler can be cross-origin, but untrusted hops carry no jar/site credentials, as [Keeping it safe](#keeping-it-safe) spells out. Treat that as a non-browser fetch through HyperSpace, not as proof the other site participated in CORS.

Site code that tries to exfiltrate through a form, hide a destination, set another form’s field to a message, throw, spin forever, or tamper with anything outside its sandbox changes only its own outcome or is cut off; the app applies only known per-control value/checked/disabled/custom-validity changes from this form and turns all other element text into plain podium messages. It cannot make the room add a link, load an image, run account code, read your bookmarks, or submit a request you didn’t activate. It can read the rendered form/page snapshot it was given, including hidden fields’ values and other forms’ markup/values, and can send what it reads through an allowed activated request.

This is intentionally not “general JavaScript support”. A page with **only** external scripts gets native form behaviour, with its validation/buy scripts not run, because downloading and executing every analytics bundle to make one form work would both break under cap and widen what must be trusted; a shop can still use server-rendered attributes and ordinary posts. A page with inline form behaviour can pull in bounded same-origin scripts, but large webpack/React bundles, modules, and framework behaviour usually won’t work. Pages over the execution snapshot limits follow [the capped-page rule](#pages-too-large-or-complex-for-behaviour), not this sandbox. A shop whose search, filters or basket are implemented entirely in client JavaScript, or behind bot protection, may open as incomplete rooms, fail validation/submit, or not be addable/viewable at all. The assessment used Adafruit Industries, below, because it serves real HTML forms; scripted shops are a separate, harder problem.

## Limitations

- **Limited JavaScript, not a browser engine.** Pages built entirely by scripts open as an empty room, with a message saying
  so. Detected form behaviour gets the sandbox above; unrelated page scripts do not, external-only script sites get native forms only, and anything needing layout/CSSOM/modules/storage/WebSocket/etc is out. Server-rendered pages work best.
- **Sessions are kept only while this browser uses that site through this server.** Entry-page and form requests use per-browser, server-side, in-memory cookie jars, explained under [Sessions and baskets](#sessions-and-baskets). There is no cross-device login or site-account synchronisation, nothing persisted after a server restart, and no guarantee a site accepts our client. Sites behind bot protection may refuse the proxy, and HyperSpace doesn’t disguise itself. Jar clearing, SameSite rules, cache lifetimes and form values in history have their own caveats there.
- **Forms inside card grids/link boards are not independently shown.** Follow hatches to product/content pages; see [Forms in rooms](#forms-in-rooms).
- **No real login, payment or signing-in flow.** Password and file controls are refused, and recognised checkout/payment/card forms are refused as [Sending it](#sending-it) describes; there is no checkout/payment UI, account registration or supported site sign-in. Recognition is heuristic, so other forms can still be filled and sent, and an unrecognised real checkout could be too. Absence of detection does not make payment supported or safe. Don’t use it for payment or credentials.
- **Large/complex pages don’t get form behaviour.** See [Pages too large or complex for behaviour](#pages-too-large-or-complex-for-behaviour): detected inline handlers block the action; otherwise forms may work only as ordinary HTML while scripts/custom validation are skipped.
- **Very short text with nothing to join**, under about 25 characters, is left off the walls if
  the page has other content. A sentence alone on a page, with no other text, still gets a poster
  rather than being lost.
- **Error pages:** if a site answers with an error, like a 504, its cabin keeps the bookmark's name
  and says that it isn't available. That isn't remembered, so it's tried again next time. Going in
  shows the site's own error page, with a message saying so.
- **Video and audio** aren't played. A video's poster image is shown if it has one.
- **Page layout isn't kept:** content reads in a single column on posters, so side-by-side
  columns are stacked. Grids of links and cards become boards of hatches, which keep their grid.
  The control/backdrop rules above improve measured boxes and fills; they do not preserve a site’s
  full CSS layout, and no General guarantee is made for every control size, contrast, overflow or pixel.
  Formatting diagnostics/page-action emphasis do not verify that a cart action occurred, that a linked
  basket is yours, or that any checkout can be used.
- **Avatar checks were desktop/headless.** Browser tests covered building all five adapters, Settings choices,
  persistence, room/outdoor camera behaviour, collisions/fallbacks, rays and a simulated XR presentation seam,
  not a physical headset, room-scale comfort, tracking, another person’s view, animation, clothing fit or accessibility
  conformance. The caricatures are not guaranteed recognizable to everyone or suitable as professional likeness.
- **Menus that need scripts:** a main menu whose items are buttons opening dropdowns has few
  real links to make doors from. MDN and GOV.UK, for instance, get only one door each.
- **Bot protection:** many large sites refuse the proxy, and this app doesn't disguise itself
  to get past that. A site that answers 403 Forbidden, as eBay does, gets no cabin: its plot
  stays empty, and in the bookmarks list it's marked with an asterisk and a note saying why.
  That's remembered for a day, then the site is tried again; **Refresh titles and logos** tries
  it at once. Amazon answers with a bot challenge instead.
- **A reported Tesco issue is not a Tesco result.** Someone reported Tesco search trouble in HyperSpace. What this environment actually found is narrower: Tesco’s homepage, category and search pages all answered Akamai **403 Access Denied**, through curl, headless Chromium and headful Chromium with automation/UA exposed, with preview/entry forced where that was tried. No real Tesco page content was accessed; no Tesco form was found or submitted; no results were seen; and no Tesco-specific bug was proven. The normal app bookmark preview got 403, so its hut stayed hidden for about a day via blocked-sites; forced diagnostic entry rooms had titles such as Access Denied/Error. Search behaviour reported for Tesco could be a block, an error, client-rendered content this app cannot show, or a separate feature gap; these checks cannot distinguish those. Do not read the generic cabin/search/form improvements here as a fix for Tesco, as measured Tesco functionality, or as evidence that any Tesco request would now succeed. The GET-outcome and keyboard evidence comes from local fixtures, not Tesco.
- **Fieldfare Market is a fixture, not a retailer.** The shop pages used for the integrated forms/cabin tests and for the `forms-*.jpg` captures are invented grocery-style test pages served by the test suite, called Fieldfare Market. They are not Tesco, not affiliated with any supermarket or brand, not a trading business, and not evidence about real product availability, prices, baskets, checkout or search. Deterministic pass/fail interaction there shows how this app treated that fixture, not how any real shop behaves.
- **Live cabin smoke happened after integration, but is still not a guarantee.** On 18 December 2026, the then-built app (Chromium/software WebGL, fresh contexts, ordinary automation, no stealth or access-control bypass) was exercised against these pages. Adafruit Home opened a two-room cabin with a fitted Search podium (98% face scale), six eligible nav doors, product hatches and a capped-page notice; a real ray activation plus typed HUD `pico` then Enter submitted GET and reached `Search Results for 'pico' on Adafruit Industries` (second room products/forms/pagination). A separate read-only Product 3922 cabin showed its Add to Cart POST on the podium, Search on a wall panel, and the same notice; Add was never focused, changed or activated, and no basket/cart request was made. GOV.UK Home showed a Search podium and only Menu as an eligible door; real HUD `tax` Enter reached `tax - Search - GOV.UK`; result filters were kept as wall panels, but room 0 was filter/chrome-heavy and the result list lived behind Next doors. Wikipedia Main Page opened with Search podium; real `HyperSpace assessment` search reached `HyperSpace assessment - Search results - Wikipedia`; it had no eligible nav doors and hatches included article links. Excalidraw yielded only a JavaScript-needed paragraph; YouTube yielded no readable blocks with a no-JavaScript message; neither is presented as working app content. Doors, labels, posters and outcomes were compared with planner state; no confirmed placement/focus regression was found. Earlier on 17 December, native Adafruit product/cart/basket behavior was exercised in a separate assessment; that is prior evidence, not a post-integration basket guarantee. Resource 403s, article telemetry and personalization flags also occurred; those runs were one time-bound observation per page, not site certification, and later site behavior can differ. On the 18 December smoke, room 0 often framed mostly front/podium content while side walls were edge-on or behind the HUD, body/filter text was small at spawn, and search/results could sit behind room navigation; leaning on walls was possible but readability was not independently certified. Consider those real Alpha limits, not merely test status.
- **Feature and navigation regressions:** the product fix in `planCabinPage`/`feature.ts` keeps product details through filtering, and targeted unit/integration tests pass, but the feature window now closes at the first non-prose block after prose has begun. That can legitimately alter which paragraphs lead an editorial page. Door order and placement are intentionally different from before (grouped round-robin, paging first, overflow at the entrance), which can also change what a returning layout feels like. These are not claims that every editorial lead is chosen as an editor would choose it.
- **Real headsets:** input logic and the HUD keyboard/development controls have Playwright coverage through a browser ray/presenting seam, including real ray activation on fixture controls and keys through the same path. Desktop layout and behavior are verified headlessly in Chromium; Firefox gets its existing scoped set, with no form execution. Tests do not drive a physical WebXR session, controller hardware, comfort/performance, every headset browser, or an actual DOM Overlay grant, and no physical headset has validated this milestone. Painted podium keys remain fallback/compatibility, not proof of headset usability. Check those on your device. The textured rooms use more GPU than before.

## Keeping it safe

The proxy and form endpoint are what's worth abusing: they fetch and send pages on behalf of whoever asks. They refuse private and loopback addresses (checked at connection time, which also stops DNS rebinding), non-web schemes and cross-site callers, cap size and time, and throttle per person/address. “Standard ports” here means web ports 80 and 443, plus the also-allowed alternates 8080 and 8443, not every port a site might use. On a server anyone else can reach, also turn on signing in, so that only people with an account can use it. The form endpoint additionally requires a same-origin JSON request, only accepts form fields/text bodies up to fixed limits, and never forwards your browser’s `Cookie`, `Authorization` or similar headers; it uses only jar cookies described above, for matching targets. It cannot be used to post to `file:`, `javascript:`, URLs with credentials, or in a simple cross-site form forgery.

Redirects are re-checked for scheme, credentials, address, port, count and time at every hop. What they may carry depends on whether that hop is **trusted**, and trust is decided once and kept conservatively:

- The first hop is trusted exactly when its origin equals the initiator origin (for form/Ajax requests, the page the behaviour comes from when given; otherwise the request target). Without an initiator, the first target is its own initiator.
- A redirect to a different origin turns trust off permanently, even if a later redirect returns to the first origin. Merely continuing same-origin hops keeps it.
- A trusted hop may receive: jar cookies under the same fixed-initiator policy; allowlisted site headers—`Accept`, `X-Requested-With`, CSRF-token header names, and arbitrary non-forwarded `X-*` headers supplied by the behaviour (equivalent infrastructure headers are refused); the form `Content-Type`; and a fragment-stripped `Referer` equal to the full page URL, including any query. If the hop method is POST, it may also receive the page origin as `Origin`; when 301/302/303 turns a POST into GET, there is no `Origin`. Method/body follow the usual rules.
- An untrusted hop receives none of those: no jar cookies, no site/custom headers other than a supplied `Accept`, no `Referer`, no `Origin`. A 307/308 still preserves method and body byte-for-byte and sends `Content-Type` when a body is present; that body can contain form values or tokens the original site expected to go elsewhere, so a cross-origin 307/308 can carry them even though cookies/headers don't. 301/302/303 drop the body as described. If a later hop returns to the initial origin, its headers stay stripped; the fixed-initiator jar policy can still send that origin’s jar cookies, but never another origin’s.

An ordinary cross-origin form post is untrusted from its first hop: body, `Accept` and, for a body, `Content-Type` may go; your jar cookies, `Referer`, `Origin` and site headers do not. An Ajax request initially must be same-origin in the app, but may redirect to an untrusted hop and let its handler read that hop’s non-credentialed response; CORS isn't enforced on that response. A form's redirects are followed the same way whether GET or POST. This is not browser redirect metadata fidelity; it is HyperSpace’s documented boundary.

Form intelligence classifies support; it does not make a submission safe, authorised or successful. Recognised password, file, checkout, payment and card forms are refused as [Sending it](#sending-it) describes, but that is a heuristic over the page’s extracted signals, not a detector for every real payment, account, health or other sensitive form and not a judgement about the recipient. Unrecognised forms can still be sent, including fields whose words merely resemble checkout, and recognised refusal is not a promise about what an allowed form’s site will do with its data. Treat any form you activate as sending that data to that site under its terms, and do not send what you would not send through that site itself. Form behaviour is sandboxed as described under [Limited JavaScript for forms](#limited-javascript-for-forms); pattern checks have their own sandbox, and capped pages don't run behaviour at all. Site JavaScript never runs in the app origin, a room, the hidden layout document, or with network/session/DOM access beyond that facade. Treat any remaining ability to use a site as that site behaving normally for this browser session, not as trusted code.

### Signing in with Google

Without these settings, anyone who can reach the server can use it, which suits running it on
your own computer. With them, everyone has to sign in with Google first: until they do they see
only a sign-in screen, and the proxy and bookmarks answer `401`. Their bookmarks are then kept
with their account. A new account starts with the list in `bookmarks.newAccount` in the
settings, followed by anything the browser had added or changed itself before signing in.

1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), create an
   **OAuth client ID** of type **Web application**.
2. Add `<your address>/auth/callback` as an **authorised redirect URI**, such as
   `https://hyperspace.example.com/auth/callback`.
3. Copy `hyperspace.secrets.example.json` to `hyperspace.secrets.json`, in the directory you start
   the server from, and fill it in. Git ignores it, `npm pack` leaves it out, and the dev server
   refuses to serve it. Keep it to yourself with `chmod 600 hyperspace.secrets.json`; the server
   warns if other users could read it.

```json
{
  "google": { "clientId": "….apps.googleusercontent.com", "clientSecret": "…" },
  "publicUrl": "https://hyperspace.example.com",
  "allowedEmails": [],
  "database": "hyperspace.db",
  "mysql": { "host": "db.example.com", "port": 3306, "user": "hyperspace", "password": "…", "database": "hyperspace", "ssl": true },
  "smtp": { "host": "smtp.example.com", "port": 587, "user": "hello@example.com", "password": "…", "from": "HyperSpace <hello@example.com>" },
  "contactEmail": "you@example.com"
}
```

Leave out `mysql` to keep the accounts in the `database` file, and `smtp` to have emails written
to the server's log instead of sent. `smtp` and `contactEmail` work without sign-in as well, for
the contact form.

Some names keep the app's old name, Log Inn, so that an existing set-up carries on as it was:
the secrets file (`hyperspace.secrets.json`, and its example), the accounts file's default name
(`hyperspace.db`), the `VRB_` environment variables, the session cookie (`vrb_session`) and what the
browser keeps (`vr-browser.*` in local storage).

| Setting | |
| --- | --- |
| `google.clientId`, `google.clientSecret` | From the console |
| `publicUrl` | Where people reach the site, such as `https://hyperspace.example.com` (no `/app/`) |
| `allowedEmails` | Optional: who may sign in, as addresses or `@domains`. Empty, any Google account can |
| `database` | The accounts file (default `hyperspace.db`). Back it up with the server stopped, or with `sqlite3 hyperspace.db .backup` |
| `mysql` | Optional: keep the accounts in MySQL (8 or later, or MariaDB 10.5 or later) instead of the file. `host`, `user` and `database` are needed; `port` (default 3306), `password`, `ssl` (true to connect over TLS, checking the certificate) and `sslCa` (a PEM file of the certificate's authority, for a provider with its own) are optional |
| `smtp` | Optional: send email by SMTP. `host` and `from` are needed; `port` (default 587, or 465 with `secure`), `secure` (TLS from the start), `user` and `password` are optional |
| `contactEmail` | Where the contact form's messages go. Needed for the form once `smtp` is set; without SMTP, messages are written to the log anyway |

Each can instead be an environment variable, which takes precedence over the file:
`VRB_GOOGLE_CLIENT_ID`, `VRB_GOOGLE_CLIENT_SECRET`, `VRB_PUBLIC_URL`, `VRB_ALLOWED_EMAILS`
(comma separated), `VRB_DATABASE`, `VRB_MYSQL_HOST`, `VRB_MYSQL_PORT`, `VRB_MYSQL_USER`,
`VRB_MYSQL_PASSWORD`, `VRB_MYSQL_DATABASE`, `VRB_MYSQL_SSL` (`1` or `0`), `VRB_MYSQL_SSL_CA`, and
`VRB_SMTP_HOST`, `VRB_SMTP_PORT`, `VRB_SMTP_SECURE`, `VRB_SMTP_USER`, `VRB_SMTP_PASSWORD`,
`VRB_SMTP_FROM`, and `VRB_CONTACT_EMAIL`. `VRB_SECRETS_FILE` reads the file from somewhere else.
A file that's there but broken stops the server, rather than letting it start without sign-in.

The server won't start with only some of the first three, rather than quietly running open.
Nor will it start with MySQL settings but no sign-in, since MySQL only holds accounts, or with a
MySQL server it can't reach: it says which address it tried, never the password.

### The contact form

`POST /api/contact` takes `{ "name", "email", "message", "website" }` as JSON and emails it to
`contactEmail`, with **Reply-To** set to the visitor's address and the subject
`HyperSpace contact: <name>`. It needs no account, even when sign-in is set up. `website` is a
field people never see: filled in, the answer is the same `200` but nothing is sent.

| Answer | When |
| --- | --- |
| `200 { "ok": true }` | Sent (or, without SMTP, written to the log) |
| `400 { "error", "field" }` | `name` missing or over 100 characters, or not on one line; `email` not an address, over 254 characters, or not on one line; `message` under 10 or over 5000 characters. `field` says which |
| `403` | Not from this site's own pages |
| `405`, `415`, `413` | Not a `POST`, not JSON, or over 32 KB |
| `429` | 5 messages an hour from one address, or 100 a day from everyone, already sent; with `Retry-After` |
| `502` | The email couldn't be sent |
| `503` | SMTP is set up but `contactEmail` isn't: "The contact form isn't set up on this server." |

### Where accounts are kept

With MySQL set up, accounts are kept there; otherwise in the SQLite file, which suits running it
yourself. Each account holds its name, bookmarks, settings (landscape, layout, trees and sharing), feeds,
friends and invitations, and, by name in `user_state`, where you left off (`session`), the links
you ignore (`ignore`), your walking speed (`speed`) and the welcome (`splash`). Deleting an
account (from **Settings → Profile**) removes, in one transaction, its row and everything of its
in every other table: sessions, bookmarks, settings, `user_state`, feeds, friendships either way round,
and invitations it sent or that were sent to its address. Both hold the same things, and the server brings either up to date as it starts: a file
from an older version is upgraded in one transaction, everything in it kept. MySQL can't undo a
change to a table's shape, so there each step is safe to run again instead, and is finished next
time if it was cut short. Without TLS, the server only accepts MySQL's encrypted sign-in from a
database on the same computer; set `ssl` for one elsewhere.

### Villages: feeds and friends

Your own cabins stand in the middle, as they always have. Each village is a short walk from the
next, and paths lead from yours to each one's sign and on into it. Around them, each of your feeds and
each friend who shares links with you has a village of its own, in its own clearing: a feed's
has a cabin for each of its latest items (up to 12), named as the feed names them, and opening
one opens the article; a friend's has a cabin for each link they share, dressed as its site.
Your cabins never move when villages come and go.

Each village has a board at the edge of its clearing naming it, facing the way you'd come from
home, and pointing at it takes you back home. In your own clearing a fingerpost has an arm for
each village, pointing its way: open an arm to jump there. The HUD's **Places** button (or `P`)
lists your own cabins and every other village, with a button to go to each; it only appears once
there's a feed or a friend's village to go to. In a headset, where the list can't be shown, the
fingerpost does the same.

Feeds and friends are on their own tabs of the Settings panel (the cog at the bottom right of
the HUD), beside the landscape. A feed is added by its address, checked as a feed before it's
kept; without an account the list is kept in this browser. Friends need an account: invite by
email, accept or decline what you've been sent, and choose whether friends see all your
bookmarks or only those you mark **Shared** in the Bookmarks panel. The villages are fetched
again every five minutes and whenever Settings closes after a change, so a friend's new
bookmarks and a feed's new items appear by themselves; one that can't be fetched just then keeps
what it had. Opening the link in an invitation lands you back in the app with a note saying
whether it worked.

### Friends and feeds on the server

Once signed in, people can add each other as friends. One enters the other's email address, and
the server emails them a link (`/friends/confirm?token=…`, under `publicUrl`) that lasts 7 days.
They're friends once that person opens it, signed in with Google as that address; signing in on
the way brings them back to the link. A wrong account, a used link, an expired one or a made-up
one doesn't make anyone friends. An invitation can also be accepted or declined in the app, and
sending one again sends a new link, and the old one stops working. Only a hash of each link's
token is kept.

Friends can see each other's bookmarks: all of them, new ones included, for someone who shares
everything, or only those marked shared for someone who shares chosen ones, which is where
everyone starts. Each person also picks their landscape: mountains, an island or a city.

Feeds are RSS or Atom. The server reads them, under the same address checks and limits as the
proxy, keeps each for 15 minutes, and gives the app at most 12 recent items, newest first.
Without an account the app keeps its list of feeds in the browser and still reads them here.

Without SMTP, each invitation email is written to the server's log, link and all, which is
enough to try it out on your own computer.

| Route | |
| --- | --- |
| `GET /api/me` | Who's signed in (`user: { name, email, picture }`), with their `settings: { environment, shareMode, layout, treeDensity }` |
| `GET`, `PUT /api/settings` | `{ environment?: "mountains" \| "island" \| "city" \| "moon", shareMode?: "all" \| "chosen", layout?: "scattered" \| "wheel", treeDensity?: 0 \| 1 \| 2 \| 3 \| 4 }` (trees: none, sparse, some (the default), many, dense) |
| `PUT /api/profile` | `{ name }`, 1 to 60 characters on one line, trimmed; answers `{ user: { name, email, picture } }`, or `400` |
| `DELETE /api/account` | `{ confirm }`, the account's email address or `DELETE`, else `400`; deletes everything, clears the session cookie, `204` |
| `GET /api/state` | `{ state: { session?, ignore?, speed?, splash? } }`: where you left off and your own choices, as JSON |
| `PUT /api/state` | `{ session?, ignore?, speed?, splash? }`: saves only the names given, `null` forgetting one. Any other name is `400`; `session` over 64 KB, any other over 16 KB, is `413`, and nothing is saved |
| `GET`, `PUT /api/bookmarks` | The list, each bookmark perhaps with `shared: true` |
| `GET /api/feed?url=` | `{ title, siteUrl, items: [{ title, url, published? }] }`; no account needed |
| `GET`, `POST /api/feeds`, `DELETE /api/feeds/:id` | `{ feeds: [{ id, url, title }] }`; a feed is read before it's kept |
| `GET /api/friends` | `{ friends, sent, received }` |
| `POST /api/friends/invite` | `{ email }` sends an invitation |
| `POST /api/friends/invites/:id/accept`, `DELETE /api/friends/invites/:id` | Accept one, or decline or cancel it |
| `DELETE /api/friends/:id` | No longer friends, both ways |
| `GET /api/friends/:id/bookmarks` | `{ name, shareMode, bookmarks }` for a friend; anyone else gets `404` |

Signing in uses the OpenID Connect code flow on the server, with PKCE, `state` and `nonce`: the
browser only ever holds a session cookie (`HttpOnly`, `SameSite=Lax`, and `Secure` with a
`__Host-` name over HTTPS). The database keeps sessions only as hashes, so a copy of it can't be
used to sign in. Accounts are known by Google's id rather than email, sessions last 30 days from
when they were last used, and signing out ends the session on the server. Saving bookmarks
needs a same-origin JSON request, which another site can't forge.

### Limits

The proxy is throttled per person (or per address, without sign-in), in memory, so the limits
cost almost nothing. A room's pictures come in a burst, so short overruns wait their turn rather
than failing; only sustained overuse is refused, with `429` and a `Retry-After`.

| | Default | Variable |
| --- | --- | --- |
| Requests | 8 a second, with a burst of 120, waiting up to 10 seconds for a turn | `VRB_PROXY_RATE`, `VRB_PROXY_BURST` |
| Downloads | 120 MB a minute, with 200 MB to start | `VRB_PROXY_MB_PER_MIN` |
| Fetches at once | 6 per person, 64 in all | |
| Starting to sign in | 20 times in 10 minutes per address | |
| Saving bookmarks, settings, your name, where you are or feeds, or deleting the account | 120 times a minute together, up to 500 sites and 20 feeds (the app saves where you are at most every few seconds) | |
| Inviting friends | 10 emails a day per person, sending again included | |
| Form/Ajax submissions | As the proxy; a site can also be throttled or answer `Retry-After` | |
| The contact form | 5 messages an hour per address, 100 a day in all | |
| Reading feeds | As the proxy; a feed read in the last 15 minutes is free | |

Behind a reverse proxy (nginx, Caddy, a load balancer), set `VRB_TRUST_PROXY=1` so that the
caller's address is read from `X-Forwarded-For`; only the last entry is believed, the one your
proxy added. Don't set it otherwise, or callers could choose their own address.

### Robots

Signing in is what keeps automated use out: a script can't get past Google's sign-in without a
real account, and an account is throttled like anyone. `robots.txt` lets crawlers see only the
landing, about and contact pages (and what they're drawn with), and every other response, the
app's included, says `noindex`. Pages can't be framed by other sites, links out don't say where
people came from, and nothing whose name starts with a dot is ever served.

### Other settings

`npm run dev` binds to this computer only; use `dev:lan` only on networks you trust. Sign-in
works in development too, with the same variables.

`VRB_ALLOW_PRIVATE=1` turns off the address checks, for the test suite's local fixtures. Don't
set it otherwise.

## Credits

`tests/fixtures/fonts/readex-pro.woff2` is Readex Pro, used under the SIL Open Font License.
