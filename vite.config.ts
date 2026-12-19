import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import type { Connect } from 'vite';
import { defineConfig, type Plugin } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { apiOptionsFromEnv, createApi } from './server/api.ts';
import { cspFor, PAGES, withTrailingSlash } from './server/pages.ts';
import { loadSecrets, SECRETS_FILE } from './server/secrets.ts';

/** Mounts the server's own routes (the proxy, sign-in, bookmarks) on both the dev and preview servers. */
function siteProxy(): Plugin {
  // Made when a server starts, not when the config is read, so that a build opens no database.
  const mount = (middlewares: Connect.Server) => {
    const secrets = loadSecrets(process.env);
    secrets.warnings.forEach((warning) => console.warn(`Warning: ${warning}`));
    const options = apiOptionsFromEnv(secrets.env);
    const api = createApi(options);
    // As the production server says, so that it's clear what a local test is using.
    if (options.auth) {
      console.log(options.auth.mysql ? `Accounts are kept in MySQL at ${options.auth.mysql.host}` : `Accounts are kept in ${options.auth.database}`);
    } else {
      console.log('Sign-in is not set up: no accounts or friends.');
    }
    console.log(options.mail?.smtp ? `Email is sent through ${options.mail.smtp.host}` : 'SMTP is not set up: emails are written here instead of sent.');
    if (options.contactEmail) console.log(`Contact form messages go to ${options.contactEmail}`);
    else if (options.mail?.smtp) console.log('The contact form is off: set contactEmail (VRB_CONTACT_EMAIL) to turn it on.');
    api.ready.catch((err) => console.error(`The accounts database couldn't be opened: ${err instanceof Error ? err.message : String(err)}`));
    middlewares.use((req, res, next) => {
      // /app, /about and /contact go on to their pages, as the packaged server sends them.
      const slashed = withTrailingSlash(req.url ?? '/');
      if (slashed) {
        res.writeHead(301, { Location: slashed });
        res.end();
        return;
      }
      if (!api.handle(req, res)) next();
    });
  };
  return {
    name: 'vrb-site-proxy',
    configureServer: (server) => mount(server.middlewares),
    configurePreviewServer: (server) => mount(server.middlewares),
    // Defence in depth for built pages, each with its own policy (server/pages.ts); the packaged
    // server sends the same as a header. Dev is skipped because Vite's HMR needs inline scripts.
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        // Shared page chrome is expanded for both the dev server and production build, so
        // navigation and footer content have one source of truth.
        const shared = (name: string) => readFileSync(resolve(import.meta.dirname, 'site/partials', `${name}.html`), 'utf8').trimEnd();
        let output = html
          .replace('<!-- shared:head -->', shared('head'))
          .replace('<!-- shared:header -->', shared('header'))
          .replace('<!-- shared:footer -->', shared('footer'));
        if (ctx.server) return output;
        return output.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${cspFor(ctx.path)}" />`);
      },
    },
  };
}

export default defineConfig(({ mode, isSsrBuild }) => ({
  // Several pages, each its own index.html: no falling back to the landing page for unknown paths.
  appType: 'mpa',
  plugins: [siteProxy(), ...(mode === 'https' ? [basicSsl()] : [])],
  // The site's static files belong with the site, not beside the server as well.
  publicDir: isSsrBuild ? false : 'public',
  // The dev server serves files from the project, and the secrets file mustn't be one of them.
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', SECRETS_FILE, '*.db', '*.db-*'] } },
  // The site goes in dist/public, beside the server that serves it, so the server's own code isn't served.
  // The server's dependencies (the MySQL driver, nodemailer) are bundled into one server.js, so that dist needs only Node.
  ...(isSsrBuild ? { ssr: { noExternal: true } } : {}),
  build: isSsrBuild
    ? {
        outDir: 'dist',
        emptyOutDir: false,
        rollupOptions: { output: { entryFileNames: 'server.js', banner: '#!/usr/bin/env node', codeSplitting: false } },
      }
    : {
        outDir: 'dist/public',
        emptyOutDir: true,
        chunkSizeWarningLimit: 1200,
        // The landing, about and contact pages, and the app at /app/.
        rollupOptions: { input: Object.fromEntries(PAGES.map((page) => [page.replace(/\/?index\.html$/, '') || 'main', resolve(import.meta.dirname, page)])) },
      },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // Focused suites can force a longer timeout for the heavy world-limit cases on slow machines.
    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'server/**/*.ts'],
      exclude: ['src/main.ts'],
      reporter: ['text-summary', 'text', 'json-summary'],
      // Global ratchet from the milestone tool run, not a claim of 99% whole-repo coverage.
      // Raise it when the suite improves; do not lower it just to make a change pass.
      thresholds: {
        statements: 83,
        branches: 75,
        functions: 83,
        lines: 86,
        // New logic in this milestone carries a much stronger gate; browser execution is tested separately.
        'src/site/navigation.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/site/intelligence.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/layout/pagePlan.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/layout/feature.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/layout/blockFormat.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/layout/pageAction.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/formOutcome.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/hudKeyboard.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/development.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/hudOverlay.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/site/linkFilter.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        // History/trail integration carries the same reach as its contract; browser behaviour is tested separately by Playwright.
        'src/app/historyTrail.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/navigator.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/trailUses.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        // Avatar integration: every non-render avatar/choice/view module carries a per-file gate. Browser pixels are tested separately by Playwright.
        'src/scene/avatars/catalog.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/contract.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/registry.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/parts.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/avatarView.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/styles/doctor.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/styles/engineer.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/styles/police.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/styles/farmer.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/scene/avatars/styles/chef.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/avatarChoice.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/avatarRuntime.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/avatarCollision.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/avatarCamera.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
        'src/app/avatarSettings.ts': { perFile: true, statements: 99, branches: 99, functions: 99, lines: 99 },
      },
    },
  },
}));
