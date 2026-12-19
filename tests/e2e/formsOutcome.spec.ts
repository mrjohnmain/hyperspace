import { expect, test, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { activateAndSettle, openApp, openHut, state, waitIdle } from './helpers';

const FIXTURES = 'http://127.0.0.1:4610';
const startUrl = (kind: string) => `${FIXTURES}/shop/outcome/start?kind=${kind}`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { if (!new URLSearchParams(location.search).has('splash')) localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ }
  });
});

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/404|502|Failed to load resource|net::/.test(msg.text())) errors.push(msg.text());
  });
  return errors;
}

const forms = async (page: Page): Promise<any[]> => (await state(page)).forms ?? [];
const findForm = async (page: Page, needle: string): Promise<any> => {
  const found = (await forms(page)).find((form: any) => form.label.toLowerCase().includes(needle.toLowerCase()));
  if (!found) throw new Error(`No form labelled like ${needle}; have: ${(await forms(page)).map((form: any) => form.label).join(', ')}`);
  return found;
};
const control = (form: any, name: string): any => {
  const found = form.controls.find((item: any) => item.name === name);
  if (!found) throw new Error(`No control ${name} in ${form.label}`);
  return found;
};
const activateControl = async (page: Page, formId: string, controlId: string) => {
  const aimed = await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [formId, controlId]);
  expect(aimed, `could not aim at ${formId}/${controlId}`).toBeTruthy();
  await activateAndSettle(page);
};
const typeInto = async (page: Page, formId: string, controlId: string, textToType: string) => {
  await activateControl(page, formId, controlId);
  await expect.poll(async () => page.evaluate(() => (document.activeElement as HTMLInputElement | HTMLTextAreaElement | null)?.id ?? '')).toMatch(/form-entry/);
  await page.keyboard.press('Control+a');
  await page.keyboard.type(textToType);
};

const openShop = async (page: Page, kind: string) => {
  await openApp(page, [{ title: 'Outcome', url: startUrl(kind) }], { awaitPreviews: false });
  await openHut(page, 0);
  return state(page);
};

const submit = async (page: Page, form: any, query: string, useEnter = false) => {
  await typeInto(page, form.id, control(form, 'q').id, query);
  if (useEnter) {
    const before = await staySnapshot(page);
    await page.keyboard.press('Enter');
    await waitIdle(page);
    return before;
  }
  const submitter = form.controls.find((item: any) => item.buttonType === 'submit');
  const aimed = await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [form.id, submitter.id]);
  expect(aimed, `could not aim at ${form.id}/${submitter.id}`).toBeTruthy();
  await page.waitForTimeout(100);
  const before = await staySnapshot(page);
  await page.evaluate(() => (window as any).__vrb.activate());
  await waitIdle(page);
  return before;
};

const staySnapshot = async (page: Page) => {
  const value = await state(page);
  return {
    location: value.location,
    depth: value.depth,
    pose: value.pose,
    rooms: value.rooms,
    room: value.room,
    linkDoors: value.linkDoors,
    hatches: value.hatches,
    decor: value.decor,
    busy: value.busy,
  };
};

test('SSR search results enter one room with rendered products and push one history entry', async ({ page }) => {
  const errors = watchForErrors(page);
  const before = await openShop(page, 'results');
  const form = await findForm(page, 'Results form');
  await submit(page, form, 'Cable');
  const after = await state(page);
  expect(after.depth).toBe(before.depth + 1);
  expect(after.location.kind).toBe('site');
  expect(after.location.url).toContain('/shop/outcome/results?');
  expect(after.location.url).toContain('q=Cable');
  expect(after.site.title).toContain('Search results for Cable');
  expect(after.site.blocks).toEqual(expect.arrayContaining(['heading', 'list', 'form']));
  expect(after.room.posters.map((poster: any) => poster.text).join(' ')).toContain('1 product for');
  expect(after.room.posters.map((poster: any) => poster.text).join(' ')).toContain('Cable');
  expect(after.room.doors.some((door: any) => door.href?.endsWith('/shop/product/cable')) || after.room.posters.flatMap((poster: any) => poster.hotspots).some((hotspot: any) => hotspot.href?.endsWith('/shop/product/cable'))).toBeTruthy();
  expect(after.busy).toBe(false);
  expect(errors).toEqual([]);
});

test('SSR results reached with Enter enter through the same outcome path', async ({ page }) => {
  const before = await openShop(page, 'results');
  const form = await findForm(page, 'Results form');
  await submit(page, form, 'Cable', true);
  const after = await state(page);
  expect(after.depth).toBe(before.depth + 1);
  expect(after.location.url).toContain('q=Cable');
  expect(after.busy).toBe(false);
});

for (const [kind, expected] of [['spa', 'didn’t provide readable results'], ['noscript', 'didn’t provide readable results'], ['loading', 'didn’t provide readable results'], ['empty', 'didn’t provide readable results']] as const) {
  test(`${kind} GET outcome stays in the current room with the form value, message and history intact`, async ({ page }) => {
    const errors = watchForErrors(page);
    await openShop(page, kind);
    const form = await findForm(page, `${kind[0].toUpperCase()}${kind.slice(1)} form`);
    const before = await submit(page, form, `Query-${kind}`);
    const after = await state(page);
    expect(await staySnapshot(page)).toEqual(before);
    expect(after.depth).toBe(before.depth);
    expect(after.location.url).toBe(before.location.url);
    const submitted = after.forms.find((candidate: any) => candidate.id === form.id);
    expect(control(submitted, 'q').value).toBe(`Query-${kind}`);
    expect(submitted.runtime.status).toBe('error');
    expect(submitted.runtime.message).toContain(expected);
    expect(submitted.runtime.message).toContain('ordinary browser');
    expect(submitted.runtime.message).toContain('entries are still here');
    expect(after.message).toContain(expected);
    expect(after.busy).toBe(false);
    expect(errors).toEqual([]);
  });
}

for (const [kind, details] of [['error403', '403'], ['error500', '500'], ['soft502', '502']] as const) {
  test(`${kind} stays, names the site problem, and keeps the submitted form`, async ({ page }) => {
    const errors = watchForErrors(page);
    await openShop(page, kind);
    const form = await findForm(page, `${kind[0].toUpperCase()}${kind.slice(1)} form`);
    const before = await submit(page, form, 'KeptQuery');
    const after = await state(page);
    expect(await staySnapshot(page)).toEqual(before);
    const submitted = after.forms.find((candidate: any) => candidate.id === form.id);
    expect(control(submitted, 'q').value).toBe('KeptQuery');
    expect(submitted.runtime.status).toBe('error');
    expect(submitted.runtime.message).toContain('The site answered with');
    expect(submitted.runtime.message).toContain(details);
    expect(submitted.runtime.message).toContain('entries are still on the form');
    expect(after.message).toContain('The site answered with');
    expect(after.busy).toBe(false);
    expect(errors.filter((message) => !message.includes(details))).toEqual([]);
  });
}

test('identical SSR content returned for another query is treated as the page already here', async ({ page }) => {
  await openShop(page, 'same');
  const form = await findForm(page, 'Same form');
  const before = await submit(page, form, 'ChangedQuery');
  const after = await state(page);
  expect(await staySnapshot(page)).toEqual(before);
  const submitted = after.forms.find((candidate: any) => candidate.id === form.id);
  expect(control(submitted, 'q').value).toBe('ChangedQuery');
  expect(submitted.runtime.status).toBe('error');
  expect(submitted.runtime.message).toBe('The site returned the same page for this request. No new results or content were shown; your entries are still here.');
  expect(after.message).toContain('The site returned the same page');
  expect(after.busy).toBe(false);
});

test('a redirect back to identical content uses the final page and still stays', async ({ page }) => {
  await openShop(page, 'redirect-same');
  const form = await findForm(page, 'Redirect-same form');
  const before = await submit(page, form, 'ChangedQuery');
  const after = await state(page);
  expect(await staySnapshot(page)).toEqual(before);
  const submitted = after.forms.find((candidate: any) => candidate.id === form.id);
  expect(submitted.runtime.message).toContain('returned the same page');
  expect(after.location.url).toBe(before.location.url);
});

test('an honest no-results page with a noscript note still enters, rather than being called empty', async ({ page }) => {
  const before = await openShop(page, 'mixed');
  const form = await findForm(page, 'Mixed form');
  await submit(page, form, 'Cable');
  const after = await state(page);
  expect(after.depth).toBe(before.depth + 1);
  expect(after.location.url).toContain('q=Cable');
  expect(after.site.title).toContain('Search results for Cable');
  const text = after.room.posters.map((poster: any) => poster.text).join(' ');
  expect(text).toContain('1 product for');
  expect(text).toContain('Cable');
  expect(after.busy).toBe(false);
});

test('image-only gallery outcomes enter and keep their pictures', async ({ page }) => {
  const before = await openShop(page, 'gallery');
  const form = await findForm(page, 'Gallery form');
  await submit(page, form, 'Cable');
  const after = await state(page);
  expect(after.depth).toBe(before.depth + 1);
  expect(after.location.url).toContain('/shop/outcome/gallery');
  expect(after.site.blocks).toContain('image');
  const images = after.room.posters.flatMap((poster: any) => poster.images ?? []);
  expect(images.some((src: string) => src.includes('cable.svg'))).toBeTruthy();
  expect(after.busy).toBe(false);
});

test('a form-only outcome enters when it offers a different form to work', async ({ page }) => {
  const before = await openShop(page, 'advanced');
  const form = await findForm(page, 'Advanced form');
  await submit(page, form, 'Cable');
  const after = await state(page);
  expect(after.depth).toBe(before.depth + 1);
  expect(after.location.url).toContain('/shop/outcome/advanced');
  const entered = after.forms.find((candidate: any) => candidate.label.includes('Advanced search'));
  expect(entered).toBeTruthy();
  expect(entered.controls.some((item: any) => item.name === 'maxPrice')).toBeTruthy();
  expect(control(entered, 'q').value).toBe('Kept');
  expect(after.busy).toBe(false);
});

test('a network/HTTP load failure stays in the room, reports it, and releases busy', async ({ page }) => {
  await openShop(page, 'fail');
  const form = await findForm(page, 'Fail form');
  const before = await submit(page, form, 'DoNotLoseMe');
  const after = await state(page);
  expect(await staySnapshot(page)).toEqual(before);
  const submitted = after.forms.find((candidate: any) => candidate.id === form.id);
  expect(control(submitted, 'q').value).toBe('DoNotLoseMe');
  expect(submitted.runtime.status).toBe('error');
  expect(submitted.runtime.message).toContain('Couldn’t open this page:');
  expect(submitted.runtime.message).toContain('502');
  expect(submitted.runtime.message).toContain('entries are still on the form');
  expect(after.message).toContain('Couldn’t open this page:');
  expect(after.busy).toBe(false);
  const stillThere = await findForm(page, 'Fail form');
  await activateControl(page, stillThere.id, control(stillThere, 'q').id);
  expect((await forms(page)).find((candidate: any) => candidate.id === stillThere.id).runtime.focus).toBe(control(stillThere, 'q').id);
});

test('hidden CSRF token changes alone do not make an otherwise identical page new', async ({ page }) => {
  await openShop(page, 'same');
  const form = await findForm(page, 'Same form');
  await submit(page, form, 'TokenCheck');
  const after = await state(page);
  const submitted = after.forms.find((candidate: any) => candidate.id === form.id);
  expect(submitted.runtime.message).toContain('same page');
  expect(control(submitted, 'q').value).toBe('TokenCheck');
});


const startCrossServer = async (body: string): Promise<{ server: Server; url: string; hits: () => number; requests: string[] }> => {
  let count = 0;
  const requests: string[] = [];
  const server = createServer((req, res) => {
    count += 1;
    requests.push(req.url ?? '');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { server, url: `http://127.0.0.1:${port}/reply`, hits: () => requests.filter((request) => request !== '/favicon.ico').length, requests };
};

const openCross = async (page: Page, target: string) => {
  await openApp(page, [{ title: 'Outcome', url: `${startUrl('cross')}&target=${encodeURIComponent(target)}` }], { awaitPreviews: false });
  await openHut(page, 0);
  return state(page);
};

const confirmAndSubmit = async (page: Page, form: any) => {
  const submitter = form.controls.find((item: any) => item.buttonType === 'submit');
  await typeInto(page, form.id, control(form, 'q').id, 'CrossQuery');
  await activateControl(page, form.id, submitter.id);
  const waiting = (await forms(page)).find((candidate: any) => candidate.id === form.id);
  expect(waiting.runtime.status).toBe('validation');
  expect(waiting.runtime.message).toContain('Activate');
  expect(waiting.runtime.message).toContain(new URL((await state(page)).location.url).hostname);
  await activateControl(page, form.id, submitter.id);
  await waitIdle(page);
};

test('cross-origin GET asks for confirmation, then enters the target results on second activation', async ({ page }) => {
  const cross = await startCrossServer('<!doctype html><html lang="en"><head><title>Cross results | Fixture Shop</title></head><body><main><h1>Cross results</h1><p>Readable cross-origin results for the search.</p><a href="https://example.com/item">Found item</a></main></body></html>');
  try {
    const before = await openCross(page, cross.url);
    const form = await findForm(page, 'Cross form');
    await confirmAndSubmit(page, form);
    const after = await state(page);
    expect(cross.hits()).toBe(1);
    expect(after.depth).toBe(before.depth + 1);
    expect(after.location.url).toContain(cross.url);
    expect(after.location.url).toContain('q=CrossQuery');
    expect(after.site.title).toContain('Cross results');
    expect(after.room.posters.map((poster: any) => poster.text).join(' ')).toContain('Readable cross-origin results');
    expect(after.busy).toBe(false);
  } finally {
    await new Promise<void>((resolve) => cross.server.close(() => resolve()));
  }
});

test('cross-origin GET to a script-only reply asks twice, then stays with entries and history intact', async ({ page }) => {
  const cross = await startCrossServer('<!doctype html><html lang="en"><head><title>Cross SPA | Fixture Shop</title></head><body><div id="root"></div><script>document.getElementById("root").textContent = "Client rendered";</script></body></html>');
  try {
    await openCross(page, cross.url);
    const beforeDepth = (await state(page)).depth;
    const currentUrl = (await state(page)).location.url;
    const form = await findForm(page, 'Cross form');
    const submitter = form.controls.find((item: any) => item.buttonType === 'submit');
    await typeInto(page, form.id, control(form, 'q').id, 'CrossHeld');
    await activateControl(page, form.id, submitter.id);
    const waiting = (await forms(page)).find((candidate: any) => candidate.id === form.id);
    expect(waiting.runtime.message).toContain('not 127.0.0.1');
    expect(cross.hits()).toBe(0);
    const aimed = await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [form.id, submitter.id]);
    expect(aimed).toBeTruthy();
    await page.waitForTimeout(100);
    const before = await staySnapshot(page);
    await page.evaluate(() => (window as any).__vrb.activate());
    await waitIdle(page);
    const after = await state(page);
    expect(cross.hits()).toBe(1);
    expect(await staySnapshot(page)).toEqual(before);
    expect(after.depth).toBe(beforeDepth);
    expect(after.location.url).toBe(currentUrl);
    const submitted = after.forms.find((candidate: any) => candidate.id === form.id);
    expect(control(submitted, 'q').value).toBe('CrossHeld');
    expect(submitted.runtime.status).toBe('error');
    expect(submitted.runtime.message).toContain('didn’t provide readable results');
    expect(after.busy).toBe(false);
  } finally {
    await new Promise<void>((resolve) => cross.server.close(() => resolve()));
  }
});

