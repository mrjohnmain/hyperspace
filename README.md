# Log Inn

*Where you log in to the web, in a log cabin.*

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
npm start          # http://127.0.0.1:4173
```

`npm start` runs the site and its proxy together from one address, which is what lets the page
read other sites' content without CORS problems. `npm run dev` does the same with live reload.

### Packaging it

The `dist` folder is the whole app, and needs only Node to run: `node dist/server.js`. Or
`npm pack` makes a single file with no dependencies, runnable with
`npx ./log-inn-0.1.0.tgz`. Set `PORT` and `HOST` to change where it listens. It listens only
on this computer unless told otherwise; see the note on the proxy below before changing that.
To serve HTTPS, as a headset needs over a network, set `VRB_TLS_CERT` and `VRB_TLS_KEY` to PEM
files.

Desktop controls:

| Action | Keyboard | Mouse |
| --- | --- | --- |
| Turn | `←` `→` or `A` `D` | Drag, or `M` for captured mouse look (`Esc` to leave) |
| Step sideways | `Shift` + `←` `→` or `A` `D` | Hold the HUD's arrows |
| Walk | `↑` `↓` or `W` `S` | Hold the HUD's arrows |
| Look up and down | `Shift` + `↑` `↓` | Drag |
| Run | `Shift` + `W` `S` | |
| Change movement speed | | The slider under the HUD's buttons |
| Open a door or link | `Space`, `E` or `Enter` | Click it |
| Back a page | `Backspace` | HUD back button |
| Back to the landscape | `H` | HUD house button, or the door in any room |
| Return to the start | `O` | HUD pin button |
| Bookmarks | `N` | HUD Bookmarks button |

### Head-up display

The compass at the top right turns with you; north is the way you face on arrival. Below it
are clickable buttons for everything the keyboard does: back, open and home, then look left
and right, walk and step, and look up and down. Hover over one to see its name and key. Back
and home are dimmed when there's nowhere to go. The slider beneath them sets how fast you walk
and run, from a quarter to four times normal, and is remembered. The whole HUD is in the 3D scene, so in a
headset the same buttons work with the controller ray.

### In a headset

WebXR needs a secure context, so a headset can't just use a plain LAN address. Either:

- **USB (recommended on Quest):** `npm run dev`, then `adb reverse tcp:5173 tcp:5173`, and
  open `http://localhost:5173` in the headset browser.
- **Wi-Fi:** `npm run dev:lan` serves HTTPS with a self-signed certificate. See the note on
  the proxy below before doing this on a network you don't trust.

Then press **Enter VR**. Left stick walks in the direction you're facing, right stick
snap-turns, trigger opens what the ray points at (or presses a HUD button), and B goes back.

### Bookmarks

The starting list is [`public/bookmarks.json`](public/bookmarks.json). Each entry is a URL string
or `{ "url": "...", "title": "..." }`. The title is only used until the site's own `<title>` has
loaded, or if it can't be reached.

The **Bookmarks** button on the HUD (or `N`) lists your sites, with **Move to** taking you to just
in front of a cabin, even from inside a building. **Manage** adds the rest: adding a site, editing
a name or address, reordering, removing, which asks first, and links to ignore. A site's place in
the list is how near the start its cabin stands, so the arrows bring it closer or send it further
out. Pressing outside the panel closes it. Your first edit copies the list to the browser's
local storage, which is used from then on, so later changes to the file won't show until you
press **Reset list**. A name you choose stays on the door in place of the site's own title.
Reordering or removing a site can move the cabins after it in the list; adding never moves any.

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
results cabin are all saved as you go, so a reload puts you back. The pin button on the HUD
(or `O`) returns you to the start.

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
6. **Plan** (`src/layout/rooms.ts`). Posters and doors are spaced along the walls, reading
   clockwise. Long pages become a chain of rooms, and only the current room's textures exist,
   which keeps headset memory bounded.

### What you see first

Whatever the page marks as its main content (`<main>`, `role="main"` and the like) comes before
banners, notices and sidebars. The site's logo and title stand on a podium in the middle of the
room. The far wall, facing you as you walk in, has the page's opening words and the picture that
goes with them. The doors out are on the wall behind you, the one you came in by.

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
otherwise the logo of the site it's in, and at the very least the Log Inn logo.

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
| Main navigation beyond what doors can hold | A clickable list on a poster |
| Every other link, including other menus | Clickable on its poster, styled as on the site |

The main navigation is picked by scoring the page's menus: being in the page header, labels
like "main" or "primary", position and length count for a menu, while breadcrumbs, footers,
sidebars and the like are ruled out. Pages with no menu element fall back to a header full
of links, then a line of links near the top. Other menus follow the page's own content.

Doors only lead to content. Account links (log in, register, change password, profile and
so on), search, checkout and donate pages, button-like links and downloadable files don't get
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

```sh
npm test              # Unit tests (Vitest), about a second
npm run test:e2e      # Real Chromium and WebGL against local fixture sites (Playwright)
npm run test:coverage
npm run test:all      # Typecheck, then everything
```

The first end-to-end run needs `npx playwright install chromium`. Those tests use software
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
  columns and grids are stacked.
- **Menus that need scripts:** a main menu whose items are buttons opening dropdowns has few
  real links to make doors from. MDN and GOV.UK, for instance, get only one door each.
- **Bot protection:** many large sites refuse the proxy, and this app doesn't disguise itself
  to get past that. At the time of writing eBay answers 403 and Amazon a bot challenge. Other
  shops, such as IKEA and John Lewis, respond normally.
- **Real headsets:** VR input logic is unit tested, but automated tests don't drive a real
  WebXR session. Check comfort, performance and how the HUD sits on your device. The textured
  rooms use more GPU than before.

## The proxy and your network

The proxy refuses private and loopback addresses (checked at connection time, which also
stops DNS rebinding), non-standard ports, non-web schemes and cross-site callers, and caps
size and time. It has **no authentication**, though: anyone who can reach the port can use it
to fetch public URLs through your machine, which is why `npm run dev` binds to localhost only.
Use `dev:lan` only on networks you trust, and don't expose it to the internet as it stands.

`npm run build && npm start` serves a production build through `vite preview`, which suits
local use but isn't a hardened public server.

`VRB_ALLOW_PRIVATE=1` turns off the address checks, for the test suite's local fixtures. Don't
set it otherwise.

## Credits

`tests/fixtures/fonts/readex-pro.woff2` is Readex Pro, used under the SIL Open Font License.
