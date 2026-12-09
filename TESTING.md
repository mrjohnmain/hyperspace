# Testing HyperSpace

Everything here runs on your own computer. The automated tests need nothing but `npm install`
(and, once, the Playwright browsers). Trying sign-in, friends and email by hand needs a Google
OAuth client and, if you want real emails, a local mail catcher.

## The automated tests

| Command | What it runs | How long |
| --- | --- | --- |
| `npm run typecheck` | TypeScript over everything, tests included | ~10 s |
| `npm test` | Unit tests (Vitest, in `tests/unit/`) | ~10 s |
| `npm run test:watch` | Unit tests, again on every save | |
| `npm run test:coverage` | Unit tests with a coverage summary | ~20 s |
| `npm run test:e2e` | End-to-end tests (Playwright) in Chromium and, for `firefox.spec.ts`, Firefox | ~25 min |
| `npm run test:all` | Typecheck, unit tests, then end-to-end | ~25 min |
| `npm run build` | The production build: typecheck, the client, and `dist/server.js` | ~15 s |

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

### What the end-to-end tests run against

`playwright.config.ts` starts two servers of its own, so they don't touch anything you have
running:

- **Fixture sites** on `http://127.0.0.1:4610`: `tests/e2e/fixtureServer.ts` serves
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
