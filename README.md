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
  font-src 'self' data:; script-src 'self'; connect-src 'self'; frame-src 'self' about:;
  object-src 'none'`, since it reads other sites through the proxy into same-origin frames.
- **The public pages** (landing, about, contact, privacy and terms): `default-src 'self'; img-src 'self' data:; style-src
  'self'; font-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-src
  'none'; object-src 'none'; base-uri 'self'`. Their own stylesheets, scripts, pictures and fonts
  (under `/site/` and the build's `/assets/`) and requests to this server only: no inline scripts
  or styles, and nothing from other sites.

The server adds `frame-ancestors 'self'` to both.

### Packaging it

The `dist` folder is the whole app, and needs only Node to run: `node dist/server.js`. The
MySQL driver and the mailer are built into it. Or `npm pack` makes a single file with no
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
| `world.trees` | How many trees stand around the village, up to 400 |
| `world.treeSeed` | Change it for a different arrangement of trees |
| `world.wildlife` | About how many creatures live round the village (a few more in a big land, at most twice as many), up to 60; `0` for none. Default 12 |
| `world.skyTurnMinutes` | How long the stars take to turn once round the sky; `0` keeps the sky still |
| `world.layout` | How each village's cabins stand: `scattered` (the default) along winding, branching paths, or `wheel`: in a circle facing in, round a ring of path, each reached by a straight path like a spoke (in up to three circles for many cabins). A choice made in **Settings → Landscape** takes over from it, and is kept with your account when signed in, otherwise in this browser (`vr-browser.layout`). Unlike the scattered layout, a wheel moves its cabins round when one is added |
| `world.environment` | What the village stands in: `mountains` (the default), `island`, `city`, `moon` or `wasteland`. A choice made in the app takes over from it |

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
from a quarter to four times normal, and is remembered. The whole HUD is in the 3D scene, so in a
headset the same buttons work with the controller ray.

### In a headset

WebXR needs a secure context, so a headset can't just use a plain LAN address. Either:

- **USB (recommended on Quest):** `npm run dev`, then `adb reverse tcp:5173 tcp:5173`, and
  open `http://localhost:5173/app/` in the headset browser.
- **Wi-Fi:** `npm run dev:lan` serves HTTPS with a self-signed certificate. See the note on
  the proxy below before doing this on a network you don't trust.

Then press **Enter VR**. Left stick walks in the direction you're facing, right stick
snap-turns, trigger opens what the ray points at (or presses a HUD button), and B goes back.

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
it, including in a headset, with the controller.
The panel needs the page for typing, so it isn't available inside a headset.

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

| Kept | Signed in | Without an account |
| --- | --- | --- |
| Bookmarks, feeds, friends | The account | This browser (`vr-browser.bookmark-list`, `vr-browser.feeds`); friends need an account |
| Landscape, layout, trees | The account's settings | This browser (`vr-browser.environment`, `vr-browser.layout`, `vr-browser.trees`) |
| Where you were, speed, ignored links, the welcome | The account (`/api/state`) | This browser (`vr-browser.session`, `.speed`, `.ignore`, `.splash`) |
| Titles and logos, refused sites | This browser (`vr-browser.page-info`, `vr-browser.blocked-sites`) | The same |

### What's cached

Titles, summaries, door colours and logos are kept in local storage for a week (a failed lookup
for an hour), so doors dress themselves at once with no requests on later visits. Doors inside
rooms also fetch the title and logo of the page behind them this way. **Refresh titles and
logos** in the bookmarks panel clears it all. Page content itself isn't cached between visits.

## How a page becomes a building

```
URL ─ proxy ─ sanitize ─ hidden iframe ─ extract ─ SiteModel ─ paginate ─ plan rooms ─ three.js
```

1. **Proxy** (`server/proxy.ts`). Browsers won't let a page read other sites' HTML or upload
   their images to WebGL, so all site content is fetched through a small same-origin proxy.
2. **Sanitize** (`src/site/sanitize.ts`). Scripts and event handlers are removed, every
   resource URL is rewritten to go through the proxy, and stylesheets are inlined.
3. **Lay out** (`src/site/loader.ts`). The clean document is rendered in an invisible iframe
   with `sandbox` lacking `allow-scripts`, plus a locked-down CSP. Letting the browser run its
   real cascade means colours, fonts and sizes are what the site actually renders.
4. **Extract** (`src/site/extract.ts`). A walk over the DOM and computed styles produces a
   `SiteModel`: headings, paragraphs, lists, quotes, code, tables and images, plus the
   palette, logo, fonts and classified links.
5. **Paginate** (`src/layout/poster.ts`). Blocks flow onto posters, breaking between lines.
   Large images hang as pictures of their own.
6. **Plan** (`src/layout/rooms.ts`). Posters and boards hang in reading order down the left
   wall, across the far wall and back up the right, a section at a time. Long pages become a
   chain of rooms, and only the current room's textures exist, which keeps headset memory bounded.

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
| Forms, `iframe`, `canvas`, audio, scripts | Left out: forms aren't supported, and the rest need scripts to show anything |

A board carries its section's heading, and up to two short lines introducing it ("Read, watch
and be inspired", "Shop all offers", still clickable), so a section's words and its hatches are
seen together. Boards of hatches hang larger than they're drawn, up to 3.6 m by 2.6 m, so their
hatches can be read across the room. A wall's boards can be taller than its posters, and a room
grows higher to fit its tallest board, so that nothing is cropped or crammed.

### How a room is arranged

A page's major headings divide it into sections, and a section is kept together: a room is
filled a section at a time (at most six posters or boards, and no more than 18 m of them), and a
wall gives way to the next between sections unless keeping one whole would make the room much
longer. The menu's doors stand together by the entrance, half to each side, as a menu is the
first thing on a page, rather than scattered between the posters.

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
| The main navigation, if it leads to content pages | A door in the first room, up to 8 |
| Paging links: first, previous, next, latest, random, as a web comic or a blog steps through its pages | Doors named for the way they go. **Previous** and **Next** stand either side of the far wall's picture, the rest lead the other doors. A paging link that goes nowhere, as "Next" on the latest comic does, is left out |
| Main navigation beyond what doors can hold | A board of hatches (one or two left over go on a poster as a line of links) |
| Other menus, lists of links, grids of cards | A board of hatches, one to each |
| A link in running text | Clickable on its poster, styled as on the site |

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

A door takes the title of the page behind it, as "Gear" becomes "Gear - Alpha", only when that
title is about what the link said. Otherwise the link's own words stay its name, with the page's
title as fine print, so that xkcd's "Archive" isn't renamed after the site's slogan.

Doors only lead to content. Account links (log in, register, change password, profile and
so on), search, checkout and donate pages, feeds, button-like links and downloadable files don't get
doors. They stay clickable where they appear on a poster, except in the main menu, which isn't
drawn as text. Forms are ignored completely, along with everything inside them; a form
wrapping a whole page is read through. The rules are in `src/site/linkFilter.ts`.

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

See [TESTING.md](TESTING.md) for every command, what the tests run against, and how to try
signing in, friends and email on your own computer.

```sh
npm test              # Unit tests (Vitest), about a second
npm run test:e2e      # Real Chromium and WebGL against local fixture sites (Playwright)
npm run test:coverage
npm run test:all      # Typecheck, then everything
```

The first end-to-end run needs `npx playwright install chromium firefox`. Everything runs in
Chromium; `tests/e2e/firefox.spec.ts` runs in Firefox as well, for what's known to differ between
the two (`npx playwright test --project firefox` runs just those). Those tests use software
WebGL, so they need no GPU. They reach the app's internals through a debug surface that only
exists with `?debug` in the URL, and their interactions go through the real raycasting.

## Limitations

- **JavaScript doesn't run**, by design: running arbitrary sites' code on this origin would
  be unsafe. Pages built entirely by scripts open as an empty room, with a message saying
  so. Server-rendered pages work well. Rendering such pages would take a headless browser on
  the server.
- **No sessions or forms.** Cookies are never sent, so there is no signing in, and forms
  aren't shown. Sites behind bot protection may refuse the proxy.
- **Very short text with nothing to join**, under about 25 characters, is left off the walls if
  the page has other content. A sentence alone on a page, with no other text, still gets a poster
  rather than being lost.
- **Error pages:** if a site answers with an error, like a 504, its cabin keeps the bookmark's name
  and says that it isn't available. That isn't remembered, so it's tried again next time. Going in
  shows the site's own error page, with a message saying so.
- **Video and audio** aren't played. A video's poster image is shown if it has one.
- **Page layout isn't kept:** content reads in a single column on posters, so side-by-side
  columns are stacked. Grids of links and cards become boards of hatches, which keep their grid.
- **Menus that need scripts:** a main menu whose items are buttons opening dropdowns has few
  real links to make doors from. MDN and GOV.UK, for instance, get only one door each.
- **Bot protection:** many large sites refuse the proxy, and this app doesn't disguise itself
  to get past that. A site that answers 403 Forbidden, as eBay does, gets no cabin: its plot
  stays empty, and in the bookmarks list it's marked with an asterisk and a note saying why.
  That's remembered for a day, then the site is tried again; **Refresh titles and logos** tries
  it at once. Amazon answers with a bot challenge instead. Other shops, such as IKEA and John
  Lewis, respond normally.
- **Real headsets:** VR input logic is unit tested, but automated tests don't drive a real
  WebXR session. Check comfort, performance and how the HUD sits on your device. The textured
  rooms use more GPU than before.

## Keeping it safe

The proxy is what's worth abusing: it fetches pages on behalf of whoever asks. It refuses private
and loopback addresses (checked at connection time, which also stops DNS rebinding),
non-standard ports, non-web schemes and cross-site callers, and caps size and time. On a server
anyone else can reach, also turn on signing in, so that only people with an account can use it.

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
