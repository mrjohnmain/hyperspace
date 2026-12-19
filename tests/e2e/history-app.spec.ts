/** Built-app integration for intelligent breadcrumbs through real doors, posters/forms, Ajax and persistence. No live sites. */
import { expect, test, type Page } from '@playwright/test';
import { FIXTURES, openApp, openHut, openRoomDoor, state, waitIdle, clickHud, activateAndSettle } from './helpers';

const A = `${FIXTURES}/hist/A`;
const B = `${FIXTURES}/hist/B`;

/** Record the player's pose at the exact moment the real door/poster activation runs, after helper aiming. */
const recordActivationPose = async (page: Page) => {
  await page.evaluate(() => {
    const w = window as any;
    w.__recordedActivationPoses = [];
    const original: () => void = w.__vrb.activate.bind(w.__vrb);
    w.__vrb.activate = () => { w.__recordedActivationPoses.push({ ...w.__vrb.state().pose }); return original(); };
  });
};
const recordedPoses = (page: Page) => page.evaluate(() => (window as any).__recordedActivationPoses as Array<{ x: number; z: number; yaw: number }>);


const formsOf = async (page: Page): Promise<any[]> => (await state(page)).forms ?? [];
const findForm = async (page: Page, needle: string): Promise<any> => {
  const found = (await formsOf(page)).find((form: any) => String(form.label).toLowerCase().includes(needle.toLowerCase()));
  if (!found) throw new Error(`No form ${needle}; have ${(await formsOf(page)).map((form: any) => form.label).join(' | ')}`);
  return found;
};
const controlOf = (form: any, nameOrLabel: string): any => {
  const found = form.controls.find((control: any) => control.name === nameOrLabel || control.label === nameOrLabel || String(control.label).toLowerCase().includes(nameOrLabel.toLowerCase()));
  if (!found) throw new Error(`No control ${nameOrLabel} in ${form.label}; have ${form.controls.map((control: any) => `${control.name ?? ''}/${control.label}`).join(', ')}`);
  return found;
};
const activateControl = async (page: Page, formId: string, controlId: string, optionIndex?: number): Promise<void> => {
  const aimed = await page.evaluate(([f, c, o]) => (window as any).__vrb.aimAtFormControl(f, c, o), [formId, controlId, optionIndex] as [string, string, number | undefined]);
  expect(aimed, `could not aim at ${formId}/${controlId}`).toBeTruthy();
  await activateAndSettle(page);
};
const typeInto = async (page: Page, formId: string, controlId: string, textToType: string) => {
  await activateControl(page, formId, controlId);
  // The helper aims through the rig; a frame settles activatable view/ray state before activation is observable in the room.
  await page.waitForTimeout(150);
  await expect.poll(async () => page.evaluate(() => (document.activeElement as HTMLInputElement | HTMLTextAreaElement | null)?.id ?? '')).toMatch(/form-entry/);
  await page.keyboard.press('Control+a');
  await page.keyboard.type(textToType);
};
const submitSearch = async (page: Page, query: string, submitter: 'Search history' | 'Search other' = 'Search history'): Promise<void> => {
  const form = await findForm(page, 'History search');
  await typeInto(page, form.id, controlOf(form, 'q').id, query);
  const button = form.controls.find((control: any) => control.buttonType === 'submit' && control.label === submitter) ?? form.controls.find((control: any) => control.buttonType === 'submit');
  expect(button, `no submitter ${submitter}`).toBeTruthy();
  await activateControl(page, form.id, button.id);
  await waitIdle(page);
};

const clickCrumb = async (page: Page, index: number) => {
  const point = await page.evaluate((i) => (window as any).__vrb.crumbPoint(i), index);
  expect(point, `crumb ${index} not clickable`).toBeTruthy();
  await page.mouse.click(point.x, point.y);
  await waitIdle(page);
};

test.describe('intelligent breadcrumbs in the built app', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
  });

  test('Valley -> A -> B -> A through doors resets at A fresh; Back returns Valley with original pose, no forward B', async ({ page }) => {
    await openApp(page, [{ title: 'History A', url: A }], { awaitPreviews: false });
    await recordActivationPose(page);
    await openHut(page, 0);
    const [valleyPose] = await recordedPoses(page); // the pose at the actual cabin-door activation, after helper aiming
    const atA = await state(page);
    expect(atA.location.url).toBe(A);
    expect(atA.depth).toBe(1);
    expect(atA.crumbs).toEqual(['Valley', atA.site.title]);
    await recordActivationPose(page);
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/B'));
    const atB = await state(page);
    const [leavingA] = await recordedPoses(page);
    expect(atB.location.url).toBe(B);
    expect(atB.depth).toBe(2);
    expect(atB.room.index).toBe(0);
    expect(atB.history[1].pose).toMatchObject(leavingA); // A sealed at the pose where activation actually happened
    await recordActivationPose(page);
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/A'));
    const reset = await state(page);
    const [leavingB] = await recordedPoses(page);
    expect(reset.location.url).toBe(A);
    expect(reset.depth).toBe(1);
    expect(reset.room.index).toBe(0);
    expect(reset.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', A]); // B dropped, A not duplicated
    expect(reset.history[1].pose).toBeUndefined(); // fresh arrival, no A's earlier room/pose
    expect(reset.pose).toMatchObject(atA.pose); // arrival resolver for the fresh A room, not the stored/visited pose
    expect(reset.pose).not.toMatchObject(leavingB); // did not carry B's leaving pose onto A
    expect(reset.crumbs).toEqual(['Valley', reset.site.title]);
    expect(reset.lastTrailCommit).toMatchObject({ action: 'reset', depth: 1, index: 1, url: A });
    expect(reset.history[0].pose).toMatchObject(valleyPose); // Valley sealed at first departure
    // Back through the real HUD goes to the only place left, Valley, with the pose held from before A.
    await clickHud(page, 'back');
    await waitIdle(page);
    const back = await state(page);
    expect(back.location).toEqual({ kind: 'world' });
    expect(back.depth).toBe(0);
    expect(back.pose).toMatchObject(valleyPose);
    expect(back.crumbs).toEqual([]);
    // Back at the root cannot resurrect A/B; the trail has no forward entries.
    await clickHud(page, 'back');
    await expect.poll(async () => (await state(page)).depth).toBe(0);
    expect((await state(page)).crumbs).toEqual([]);
    expect(await page.evaluate(() => (window as any).__vrb.crumbPoint?.(1) ?? null)).toBeNull();
  });

  test('Search from P: consecutive uses replace the result tip, depth stays 2, Back goes to P, reload keeps stamp, distinct title/content', async ({ page }) => {
    const PURL = `${FIXTURES}/hist/P`;
    await openApp(page, [{ title: 'History search', url: PURL }], { awaitPreviews: false });
    await openHut(page, 0);
    const p = await state(page);
    expect(p.depth).toBe(1);
    expect(p.location.url).toBe(PURL);
    await submitSearch(page, 'one');
    const r1 = await state(page);
    expect(r1.location.url).toContain('/hist/search-results?');
    expect(r1.location.url).toContain('q=one');
    expect(r1.depth).toBe(2);
    expect(r1.site.title).toContain('Results for one');
    expect(r1.lastTrailCommit).toMatchObject({ action: 'push', depth: 2, index: 2 });
    const firstStamp = r1.history[2].form;
    expect(firstStamp).toMatchObject({ sourceKey: PURL, occurrence: r1.history[2].form.occurrence });
    expect(firstStamp.signature).toMatch(/^fs1-/);
    // Changing the room on the first result must not survive a repeated form replacement.
    // These fixture results have one room; repeated arrival starts room 0 regardless (asserted below).
    await submitSearch(page, 'two', 'Search other'); // different submitter button, same form
    const r2 = await state(page);
    expect(r2.location.url).toContain('q=two');
    expect(r2.depth).toBe(2);
    expect(r2.site.title).toContain('Results for two');
    expect(r2.room.index).toBe(0);
    expect(r2.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
    expect(r2.history[1].location.url).toBe(PURL); // P retained, not first result
    expect(r2.history[2].form).toEqual(firstStamp); // first result's stamp source stays P, enabling later replacement
    expect(r2.history[2].pose).toBeUndefined(); // fresh replacement arrival
    expect(r2.crumbs).toHaveLength(3);
    expect(r2.crumbs[0]).toBe('Valley');
    expect(r2.crumbs[1]).toBe(r1.crumbs[1]);
    expect(r2.crumbs[2]).toMatch(/^Results for two/); // HUD clamp, not identity; history keeps full title
    await submitSearch(page, 'three');
    const r3 = await state(page);
    expect(r3.location.url).toContain('q=three');
    expect(r3.depth).toBe(2);
    expect(r3.site.title).toContain('Results for three');
    expect(r3.history[2].form).toEqual(firstStamp);
    expect(r3.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
    // Real reload: session must carry entries and stamps; next use replaces rather than pushes.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => !!(window as any).__vrb);
    await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 30_000 }).toContain('q=three');
    const reloaded = await state(page);
    expect(reloaded.depth).toBe(2);
    expect(reloaded.history[2].form).toEqual(firstStamp); // stamp survived account/local storage path
    expect(reloaded.history[1].location.url).toBe(PURL);
    await submitSearch(page, 'four');
    const r4 = await state(page);
    expect(r4.location.url).toContain('q=four');
    expect(r4.depth).toBe(2); // still replacement after reload, not a pushed fifth history entry
    expect(r4.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
    expect(r4.history[2].form).toEqual(firstStamp);
    // Back goes to P, not an earlier result; then there is no forward replacement trail.
    await clickHud(page, 'back');
    await waitIdle(page);
    const back = await state(page);
    expect(back.location.url).toBe(PURL);
    expect(back.depth).toBe(1);
    expect(back.crumbs).toEqual(['Valley', back.site.title]);
    expect(back.lastTrailCommit).toBeNull(); // Back is a trail edit, not an arrival
    expect(await page.evaluate(() => (window as any).__vrb.crumbPoint?.(2) ?? null)).toBeNull();
  });

  test('failed/stayed repeated searches leave latest entered tip; later success replaces it, title cleared on problem', async ({ page }) => {
    const PURL = `${FIXTURES}/hist/P`;
    await openApp(page, [{ title: 'History search', url: PURL }], { awaitPreviews: false });
    await openHut(page, 0);
    await submitSearch(page, 'one');
    const first = await state(page);
    const entered = { url: first.location.url, depth: first.depth, title: first.site.title, pose: first.pose, room: first.room.index, history: first.history };
    // no-content results: app outcome rules should stay on the results page with form state, not commit/replace.
    await submitSearch(page, 'no-content');
    const stayed = await state(page);
    expect(stayed.location.url).toBe(entered.url);
    expect(stayed.depth).toBe(entered.depth);
    expect(stayed.site.title).toBe(entered.title);
    expect(stayed.room.index).toBe(entered.room);
    expect(stayed.lastTrailCommit).toEqual(first.lastTrailCommit); // no new commit since first entry
    expect(stayed.history).toEqual(entered.history); // exact trail, including stamp/pose
    expect(stayed.forms.find((form: any) => form.label === 'History search')?.runtime.status).toBe('error');
    // problem results likewise are non-arrivals under the outcome rules.
    await submitSearch(page, 'problem');
    const problem = await state(page);
    expect(problem.location.url).toBe(entered.url);
    expect(problem.depth).toBe(entered.depth);
    expect(problem.history).toEqual(entered.history);
    expect(problem.lastTrailCommit).toEqual(first.lastTrailCommit);
    // A later successful use replaces the *latest entered results tip*, not the failed submissions.
    await submitSearch(page, 'after-failure');
    const after = await state(page);
    expect(after.location.url).toContain('q=after-failure');
    expect(after.depth).toBe(2);
    expect(after.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
    expect(after.history[2].form).toEqual(entered.history[2].form);
    // A successful problem *arrival* (if the app classifies a readable error page as enter) still commits fresh and clears title;
    // not asserted here because fixture problem outcome is covered below at the form seam, without altering this trail.
  });

  test('target already in trail resets from a later non-tip and self-arrival, final redirect counts too', async ({ page }) => {
    await openApp(page, [{ title: 'History A', url: A }], { awaitPreviews: false });
    await openHut(page, 0); // A, depth 1
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/B')); // A -> B, depth 2
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/C')); // A -> B -> C, depth 3
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/B')); // target B already at index 1: reset, drop C
    const reset = await state(page);
    expect(reset.location.url).toBe(B);
    expect(reset.depth).toBe(2); // Valley, A, B; C discarded
    expect(reset.room.index).toBe(0);
    expect(reset.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', A, B]);
    expect(reset.history[2].pose).toBeUndefined();
    expect(reset.lastTrailCommit).toMatchObject({ action: 'reset', index: 2, depth: 2, url: B });
    // Back from the reset B goes to A, not discarded C; then A fresh-ish restore as before.
    await clickHud(page, 'back'); await waitIdle(page);
    const atA = await state(page);
    expect(atA.location.url).toBe(A); expect(atA.depth).toBe(1);
    // Self/final-URL arrival is a reset, not a push, and starts room 0 with no pose. Direct self links are extraction-filtered; a redirect door is the real equivalent.
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/redirect-A')); // 302 -> A while already on A
    const self = await state(page);
    expect(self.location.url).toBe(A); expect(self.depth).toBe(1); expect(self.room.index).toBe(0);
    expect(self.history[1].pose).toBeUndefined(); expect(self.lastTrailCommit).toMatchObject({ action: 'reset', index: 1, depth: 1 });
    // Redirect response is entered at its final page, and that final page is what duplicates/resets.
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/B'));
    expect((await state(page)).depth).toBe(2);
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/redirect-A')); // 302 -> /hist/A#fragment
    const redirected = await state(page);
    expect(redirected.location.url).toBe(A); // fragment not identity
    expect(redirected.depth).toBe(1); expect(redirected.room.index).toBe(0);
    expect(redirected.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', A]);
    expect(redirected.lastTrailCommit).toMatchObject({ action: 'reset', index: 1, depth: 1, url: A });
    // Breadcrumb can still return Valley; no forward suffix from A/B/C/redirect.
    await clickHud(page, 'back'); await waitIdle(page);
    expect((await state(page)).location).toEqual({ kind: 'world' });
    expect((await state(page)).depth).toBe(0);
  });

  test('Add POST: consecutive uses from form-bearing results replace tip, distinct PRG/token/submitter; title Room fresh', async ({ page }) => {
    const ADDSRC = `${FIXTURES}/hist/add-source`;
    await openApp(page, [{ title: 'Add page', url: ADDSRC }], { awaitPreviews: false });
    await openHut(page, 0);
    const p = await state(page); expect(p.depth).toBe(1); expect(p.location.url).toBe(ADDSRC);
    // Use the actual Add form, not a submit shortcut; values/quantity may change, stamp must not.
    const addForm = await findForm(page, 'Add history item');
    await typeInto(page, addForm.id, controlOf(addForm, 'qty').id, '7');
    const addButton = addForm.controls.find((control: any) => control.label === 'Add history item');
    await activateControl(page, addForm.id, addButton.id); await waitIdle(page);
    const r1 = await state(page);
    expect(r1.location.url).toContain('/hist/add-result?'); expect(r1.location.url).toContain('qty=7'); expect(r1.location.url).toMatch(/rid=\d+/);
    expect(r1.depth).toBe(2); expect(r1.room.index).toBe(0); expect(r1.lastTrailCommit).toMatchObject({ action: 'push', depth: 2, index: 2 });
    expect(r1.site.title).toContain('Added history item');
    const firstStamp = r1.history[2].form; expect(firstStamp.sourceKey).toBe(ADDSRC); expect(firstStamp.occurrence).toBe(r1.history[2].form.occurrence);
    // Different quantity, different button, fresh hidden token and landing rid all stay one logical form result.
    const r1Form = await findForm(page, 'Add history item');
    await typeInto(page, r1Form.id, controlOf(r1Form, 'qty').id, '2');
    const express = r1Form.controls.find((control: any) => control.label === 'Express add');
    expect(express).toBeTruthy();
    await activateControl(page, r1Form.id, express.id); await waitIdle(page);
    const r2 = await state(page);
    expect(r2.location.url).toContain('qty=2'); expect(r2.location.url).toMatch(/rid=\d+/); expect(r2.location.url).not.toBe(r1.location.url);
    expect(r2.depth).toBe(2); expect(r2.room.index).toBe(0); expect(r2.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
    expect(r2.site.title).toContain('Added history item'); expect(r2.site.title).not.toBe(r1.site.title); // run differs
    expect(r2.history[1].location.url).toBe(ADDSRC); // source, not first result
    expect(r2.history[2].form).toEqual(firstStamp); // stable, same form at original page/occurrence
    expect(r2.history[2].pose).toBeUndefined();
    // Third use still replaces; later rooms have no pose/runtime from the second.
    const r2Form = await findForm(page, 'Add history item');
    await typeInto(page, r2Form.id, controlOf(r2Form, 'qty').id, '9');
    const addAgain = r2Form.controls.find((control: any) => control.label === 'Add history item');
    await activateControl(page, r2Form.id, addAgain.id); await waitIdle(page);
    const r3 = await state(page);
    expect(r3.depth).toBe(2); expect(r3.location.url).toContain('qty=9'); expect(r3.site.title).toContain('Added history item');
    expect(r3.history[2].form).toEqual(firstStamp); expect(r3.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
    // Back is the original add page, not an intermediate result, and there is no Forward replacement trail.
    await clickHud(page, 'back'); await waitIdle(page);
    const back = await state(page); expect(back.location.url).toBe(ADDSRC); expect(back.depth).toBe(1);
    expect(await page.evaluate(() => (window as any).__vrb.crumbPoint?.(2) ?? null)).toBeNull();
  });

  test('distinct POST used after a GET search result does not collapse even on the same landing page', async ({ page }) => {
    const P2 = `${FIXTURES}/hist/P2`;
    await openApp(page, [{ title: 'Two forms', url: P2 }], { awaitPreviews: false });
    await openHut(page, 0);
    const distinct = await findForm(page, 'Distinct post search');
    await typeInto(page, distinct.id, controlOf(distinct, 'q').id, 'post');
    await activateControl(page, distinct.id, distinct.controls.find((control: any) => control.buttonType === 'submit').id); await waitIdle(page);
    const rPost = await state(page);
    expect(rPost.depth).toBe(2); expect(rPost.location.url).toContain('q=post'); expect(rPost.lastTrailCommit.action).toBe('push');
    // Result carries only the GET Search form; committing it must not reuse the POST form's stamp.
    await submitSearch(page, 'get');
    const rGet = await state(page);
    expect(rGet.depth).toBe(3); // push, not replace, because logical form differs
    expect(rGet.lastTrailCommit).toMatchObject({ action: 'push', depth: 3, index: 3 });
    expect(rGet.history[2].location.url).toBe(rPost.location.url);
    expect(rGet.history[3].form.sourceKey).toBe(rPost.location.url); // new use source is the page just left
    expect(rGet.history[3].form.signature).not.toBe(rPost.history[2].form.signature);
    // A subsequent use of the GET form from the GET results page now is the repeated form and replaces that tip.
    await submitSearch(page, 'get-again');
    const rGet2 = await state(page);
    expect(rGet2.depth).toBe(3); expect(rGet2.lastTrailCommit).toMatchObject({ action: 'replace', depth: 3, index: 3 });
    expect(rGet2.history[2].location.url).toBe(rPost.location.url); expect(rGet2.history[3].form.sourceKey).toBe(rPost.location.url); expect(rGet2.history[3].form.signature).toBe(rGet.history[3].form.signature);
  });

  test('duplicate landing page beats repeated-form replacement and resets the whole trail there', async ({ page }) => {
    const LAND = `${FIXTURES}/hist/landing`; const ADDSRC = `${FIXTURES}/hist/add-source`;
    await openApp(page, [{ title: 'Landing', url: LAND }], { awaitPreviews: false });
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/add-source')); // Valley, Landing, Add source
    const addForm = await findForm(page, 'Add history item');
    await typeInto(page, addForm.id, controlOf(addForm, 'qty').id, '1');
    await activateControl(page, addForm.id, addForm.controls.find((control: any) => control.label === 'Add history item').id); await waitIdle(page);
    const r1 = await state(page); expect(r1.depth).toBe(3); expect(r1.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', LAND, ADDSRC, r1.location.url]);
    // A second use of the very same Add form would ordinarily replace r1, but this time it lands on Landing,
    // already earlier in the trail. Duplicate reset must win and start Landing afresh.
    const add2 = await findForm(page, 'Add history item');
    await typeInto(page, add2.id, controlOf(add2, 'qty').id, '999'); // fixture sentinel: redirect this final landing to the earlier Landing page
    await activateControl(page, add2.id, add2.controls.find((control: any) => control.label === 'Add history item').id); await waitIdle(page);
    const reset = await state(page);
    expect(reset.location.url).toBe(LAND); expect(reset.depth).toBe(1); expect(reset.room.index).toBe(0);
    expect(reset.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', LAND]);
    expect(reset.lastTrailCommit).toMatchObject({ action: 'reset', index: 1, depth: 1, url: LAND });
    expect(reset.history[1].pose).toBeUndefined();
  });

  test('Ajax refresh: first and repeated Add stay on one entry, trail stamp tracks page, actual room/outcome state retained', async ({ page }) => {
    const AJAX = `${FIXTURES}/shop/ajax`;
    await openApp(page, [{ title: 'Ajax add', url: AJAX }], { awaitPreviews: false });
    await openHut(page, 0);
    const form = await findForm(page, 'basket');
    const qty = controlOf(form, 'qty');
    await typeInto(page, form.id, qty.id, '2');
    await activateControl(page, form.id, form.controls.find((control: any) => control.buttonType === 'submit').id); await waitIdle(page);
    const after1 = await state(page);
    expect(after1.depth).toBe(1); expect(after1.location.url).toBe(AJAX); expect(after1.room.index).toBe(0);
    expect(after1.lastTrailCommit).toMatchObject({ action: 'replace', depth: 1, index: 1, url: AJAX });
    expect(after1.history[1].form?.sourceKey).toBe(AJAX);
    expect(after1.forms.find((candidate: any) => candidate.id === form.id)?.runtime.status).toBe('success');
    // Record the actual player pose after the real activation, since the debug ray can reposition the rig.
    const poseAfter1 = after1.pose;
    const form2 = await findForm(page, 'basket');
    await typeInto(page, form2.id, controlOf(form2, 'qty').id, '3');
    await activateControl(page, form2.id, form2.controls.find((control: any) => control.buttonType === 'submit').id); await waitIdle(page);
    const after2 = await state(page);
    expect(after2.depth).toBe(1); expect(after2.location.url).toBe(AJAX); expect(after2.room.index).toBe(0);
    expect(after2.lastTrailCommit).toMatchObject({ action: 'replace', depth: 1, index: 1, url: AJAX });
    expect(after2.history[1].form?.sourceKey).toBe(AJAX); // same page refresh keeps/uses the page as form source
    expect(after2.history[1].form?.signature).toBe(after1.history[1].form?.signature);
    // The room and form outcome were refreshed in place, not freshly rebuilt to room 0 with a placeholder entry.
    expect(after2.forms.find((candidate: any) => candidate.id === form2.id)?.runtime.status).toBe('success');
    expect(after2.forms.find((candidate: any) => candidate.id === form2.id)?.runtime.message).toContain('Added'); // existing fixture message; adjust only if output differs, not to mask app behavior
    expect(after2.pose).toMatchObject(poseAfter1); // refresh did not teleport the player (debug-ray pose included)
  });

  test('Ajax GET whole-page response replaces current tip in place; later landing on earlier A resets instead', async ({ page }) => {
    const SRC = `${FIXTURES}/hist/ajax-page-source`;
    await openApp(page, [{ title: 'History A', url: A }], { awaitPreviews: false });
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/ajax-page-source')); // Valley, A, source: depth 2
    const atSource = await state(page); expect(atSource.depth).toBe(2); expect(atSource.location.url).toBe(SRC);
    const form = await findForm(page, 'Ajax replace page');
    await typeInto(page, form.id, controlOf(form, 'q').id, 'one');
    await activateControl(page, form.id, form.controls.find((control: any) => control.buttonType === 'submit').id); await waitIdle(page);
    const r1 = await state(page);
    expect(r1.depth).toBe(2); // replacement, not a third page
    expect(r1.location.url).toContain('/hist/ajax-page?'); expect(r1.location.url).toContain('q=one');
    expect(r1.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', A, r1.location.url]); // A retained, source replaced
    expect(r1.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
    expect(r1.site.title).toContain('Ajax replaced');
    expect(r1.history[2].form?.sourceKey).toBe(SRC); // first use source page
    // Second use from the represented replacement page: trail stays A,R2; represented page becomes form source.
    const form2 = await findForm(page, 'Ajax replace page');
    await typeInto(page, form2.id, controlOf(form2, 'q').id, 'two');
    await activateControl(page, form2.id, form2.controls.find((control: any) => control.buttonType === 'submit').id); await waitIdle(page);
    const r2 = await state(page);
    expect(r2.depth).toBe(2); expect(r2.location.url).toContain('q=two'); expect(r2.site.title).toContain('Ajax replaced');
    expect(r2.history[2].form?.sourceKey).toBe(r1.location.url); // represented page is now the form source
    expect(r2.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2, url: r2.location.url });
    // Third use fetches a final whole page that is A, already earlier in the trail: reset, not replacement.
    const form3 = await findForm(page, 'Ajax replace page');
    await typeInto(page, form3.id, controlOf(form3, 'q').id, 'A');
    await activateControl(page, form3.id, form3.controls.find((control: any) => control.buttonType === 'submit').id); await waitIdle(page);
    const reset = await state(page);
    expect(reset.location.url).toBe(A); // final URL after Ajax fetch redirect, not intermediate ajax-page URL
    expect(reset.depth).toBe(1); expect(reset.room.index).toBe(0); // fresh arrival at A, later entries discarded
    expect(reset.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', A]);
    expect(reset.lastTrailCommit).toMatchObject({ action: 'reset', index: 1, depth: 1, url: A });
    expect(reset.history[1].pose).toBeUndefined();
    expect(reset.history[1].form?.sourceKey).toBe(r2.location.url); // reset still records this arrival's stamp
  });

  test('intervening ordinary link prevents repeated-form collapse; later form use commits from that link page', async ({ page }) => {
    const PURL = `${FIXTURES}/hist/P`;
    await openApp(page, [{ title: 'History search', url: PURL }], { awaitPreviews: false });
    await openHut(page, 0);
    await submitSearch(page, 'one');
    const r1 = await state(page); expect(r1.depth).toBe(2); expect(r1.lastTrailCommit.action).toBe('push');
    // Ordinary link/door to an unrelated page that happens to carry the same form. This is content navigation, not form continuation.
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/U'));
    const u = await state(page); expect(u.depth).toBe(3); expect(u.lastTrailCommit.action).toBe('push'); expect(u.history[3 - 1].location.url).toBe(r1.location.url); expect(u.history[3].form).toBeUndefined();
    // The same authored Search form used after that link is a use from U, so it cannot replace R1 or U.
    await submitSearch(page, 'one'); // same words, but a new arrival from U, not a repeat of the R1 form tip
    const r2 = await state(page);
    expect(r2.depth).toBe(4); expect(r2.lastTrailCommit).toMatchObject({ action: 'push', depth: 4, index: 4 });
    expect(r2.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', PURL, r1.location.url, `${FIXTURES}/hist/U`, r2.location.url]);
    expect(r2.history[4].form.sourceKey).toBe(`${FIXTURES}/hist/U`); // stamp names the page actually used now
    expect(r2.history[4].form.signature).toBe(r1.history[2].form.signature); // same logical form is not enough across an intervening navigation
    // Back is U, not R1; breadcrumb did not collapse the intervening page.
    await clickHud(page, 'back'); await waitIdle(page);
    expect((await state(page)).location.url).toBe(`${FIXTURES}/hist/U`); expect((await state(page)).depth).toBe(3);
  });

  test('validation failure leaves trail/room/form exact; first success then commits normally, and second repeated Add replaces', async ({ page }) => {
    const ADDSRC = `${FIXTURES}/hist/add-source`;
    await openApp(page, [{ title: 'Add page', url: ADDSRC }], { awaitPreviews: false });
    await openHut(page, 0);
    const form = await findForm(page, 'Add history item');
    const qty = controlOf(form, 'qty');
    await activateControl(page, form.id, qty.id);
    await expect.poll(async () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? '')).toMatch(/form-entry/);
    await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); // required qty now empty
    const before = await state(page);
    const submitter = form.controls.find((control: any) => control.label === 'Add history item');
    await activateControl(page, form.id, submitter.id); // no waitIdle navigation expected; validation fails locally
    await expect.poll(async () => (await state(page)).busy).toBe(false);
    const failed = await state(page);
    expect(failed.location.url).toBe(before.location.url); expect(failed.depth).toBe(before.depth); expect(failed.room.index).toBe(before.room.index);
    expect(failed.history).toEqual(before.history); // exact trail, including no stamp/pose changes
    expect(failed.lastTrailCommit).toEqual(before.lastTrailCommit); // no arrival commit happened
    const failedForm = failed.forms.find((candidate: any) => candidate.id === form.id);
    expect(failedForm.runtime.status).toMatch(/validation|error/); expect(failedForm.runtime.message).toBeTruthy();
    // Fix the field and submit: this is the first successful arrival, so commit a push with the Add stamp.
    await typeInto(page, form.id, qty.id, '4');
    const form2 = await findForm(page, 'Add history item'); const submit2 = form2.controls.find((control: any) => control.label === 'Add history item');
    await activateControl(page, form2.id, submit2.id); await waitIdle(page);
    const after = await state(page); expect(after.depth).toBe(2); expect(after.lastTrailCommit).toMatchObject({ action: 'push', depth: 2, index: 2 }); expect(after.history[2].form.sourceKey).toBe(ADDSRC);
    // A consecutive use from the form-bearing result recognizes this logical Add and replaces, as in the Add suite.
    const rForm = await findForm(page, 'Add history item'); await typeInto(page, rForm.id, controlOf(rForm, 'qty').id, '6');
    await activateControl(page, rForm.id, rForm.controls.find((control: any) => control.label === 'Express add').id); await waitIdle(page);
    const again = await state(page); expect(again.depth).toBe(2); expect(again.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 }); expect(again.history[2].form).toEqual(after.history[2].form);
  });

  test('browser Back guard invokes the same app Back after replacement; no Forward entry appears', async ({ page }) => {
    const PURL = `${FIXTURES}/hist/P`;
    await openApp(page, [{ title: 'History search', url: PURL }], { awaitPreviews: false });
    await openHut(page, 0);
    await submitSearch(page, 'one'); await submitSearch(page, 'two');
    const before = await state(page); expect(before.depth).toBe(2); expect(before.location.url).toContain('q=two'); expect(before.lastTrailCommit.action).toBe('replace');
    await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => undefined); // guard turns browser Back into app Back; Playwright sees no document navigation
    await waitIdle(page); // browser Back is still the room's one navigation; a second press must wait for it
    await expect.poll(async () => (await state(page)).depth, { timeout: 10_000 }).toBe(1);
    const back = await state(page); expect(back.location.url).toBe(PURL); expect(back.lastTrailCommit).toBeNull();
    // Nothing is ahead of a trail; repeated Back reaches Valley and then stays there.
    await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await waitIdle(page);
    await expect.poll(async () => (await state(page)).depth, { timeout: 10_000 }).toBe(0);
    expect((await state(page)).crumbs).toEqual([]);
    await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await waitIdle(page);
    expect((await state(page)).depth).toBe(0);
  });

  test('Search results cabin entry can be reached again through a grouped search-section door, resetting at that earlier entry and dropping later pages', async ({ page }) => {
    const SEARCH = 'https://www.bing.com/search?q=bread';
    const target = `${FIXTURES}/hist/B?return=${encodeURIComponent(SEARCH)}`; // B later links to a results-returning C
    const Ctarget = `${FIXTURES}/hist/C?return=${encodeURIComponent(SEARCH)}`;
    const link = `https://www.bing.com/ck/a?!&&p=abc&u=a1${Buffer.from(target).toString('base64url')}&ntb=1`;
    await page.route((url) => url.pathname === '/api/fetch' && (url.searchParams.get('url') ?? '').startsWith('https://www.bing.com/'), (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', headers: { 'X-Final-URL': SEARCH }, body: `<!doctype html><title>bread - Search</title><ol><li class="b_algo"><h2><a href="${link}">Result one</a></h2><div class="b_caption"><p>The first result's summary.</p></div></li></ol>` }));
    await openApp(page, [{ title: 'Alpha replacement', url: A }], { awaitPreviews: false });
    // Actual Search podium -> cabin -> door-ray entry, not a bookmark/openPage shortcut.
    await page.evaluate(() => (window as any).__vrb.aimAtPodium(0.5, 0.22));
    await page.waitForTimeout(100); await page.evaluate(() => (window as any).__vrb.activate());
    await expect.poll(async () => (await state(page)).search.typing).toBe(true);
    await page.keyboard.type('bread'); await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).search.cabin?.title, { timeout: 15_000 }).toBe('Search: bread');
    const cabin = (await state(page)).search.cabin; await page.waitForTimeout(800);
    await page.evaluate((c) => { const dx = c.x - c.doorstep.x; const dz = c.z - c.doorstep.z; const length = Math.hypot(dx, dz); (window as any).__vrb.aim(c.doorstep.x, c.doorstep.z, [c.doorstep.x + (dx / length) * 1.4, 1.15, c.doorstep.z + (dz / length) * 1.4]); }, cabin);
    await activateAndSettle(page);
    const inside = await state(page); expect(inside.location).toMatchObject({ kind: 'site', url: SEARCH }); expect(inside.depth).toBe(1); expect(inside.room.doors.some((d: any) => d.href === target)).toBeTruthy();
    // Results -> B through the result door; B -> C through B's ordinary door.
    await openRoomDoor(page, (d) => d.href === target); expect((await state(page)).depth).toBe(2);
    await openRoomDoor(page, (d) => d.href === Ctarget);
    const atC = await state(page); expect(atC.depth).toBe(3); expect(atC.location.url).toBe(Ctarget);
    // C puts Results under a real grouped category menu, the exception for genuinely search-section destinations.
    expect(atC.room.doors.some((d: any) => d.href === SEARCH)).toBeTruthy();
    await openRoomDoor(page, (d) => d.href === SEARCH);
    const reset = await state(page);
    expect(reset.depth).toBe(1); expect(reset.location.url).toBe(SEARCH); expect(reset.room.index).toBe(0);
    expect((reset.history as any[]).map((e: any) => e.location.url ?? 'world')).toEqual(['world', SEARCH]); // B and C dropped, not duplicated
    expect(reset.history[1].pose).toBeUndefined(); // fresh room-zero arrival, not the earlier results pose
    expect(reset.lastTrailCommit).toMatchObject({ action: 'reset', depth: 1, index: 1, url: SEARCH });
    await clickHud(page, 'back'); await waitIdle(page); expect((await state(page)).location).toEqual({ kind: 'world' }); expect((await state(page)).depth).toBe(0);
  });

  test('crumb to P after repeated form replacement restores P entry/pose and drops the result; Back is distinct and no forward', async ({ page }) => {
    const PURL = `${FIXTURES}/hist/P`;
    await openApp(page, [{ title: 'History search', url: PURL }], { awaitPreviews: false });
    await openHut(page, 0);
    await recordActivationPose(page);
    await submitSearch(page, 'one'); // recorder also catches form-control activations; use first for entry comparison
    const r1 = await state(page);
    const pEntryPose = r1.history[1].pose; // actual P pose sealed at first form-result arrival
    expect(pEntryPose).toBeDefined();
    await submitSearch(page, 'two');
    const r2 = await state(page);
    expect(r2.depth).toBe(2); expect(r2.lastTrailCommit.action).toBe('replace');
    await clickCrumb(page, 1); // the breadcrumb, not Back/Home
    const back = await state(page);
    expect(back.location.url).toBe(PURL); expect(back.depth).toBe(1); expect(back.room.index).toBe(0);
    expect(back.pose).toMatchObject(pEntryPose); // P entry restored as before replacement, not r2 pose
    expect(back.history[1].pose).toMatchObject(pEntryPose); // crumb restore keeps the entry's stored pose, unlike a fresh arrival
    expect(back.crumbs).toEqual(['Valley', back.site.title]);
    expect(back.lastTrailCommit).toBeNull(); // crumb is a trail edit, not an arrival
    expect(await page.evaluate(() => (window as any).__vrb.crumbPoint?.(2) ?? null)).toBeNull();
    // P can then leave again; that departure pose is new, not r1/r2's replacement pose.
    await recordActivationPose(page);
    await submitSearch(page, 'three');
    const r3 = await state(page); expect(r3.depth).toBe(2); expect(r3.lastTrailCommit.action).toBe('push');
    expect(r3.history[1].pose).toEqual((await recordedPoses(page))[0]);
  });

  test('building failure after successful commit: trail stays committed, room is not half-built, visible flash, Back recovers', async ({ page }) => {
    await openApp(page, [{ title: 'History A', url: A }], { awaitPreviews: false });
    await page.evaluate(() => (window as any).__vrb.failNextBuilding());
    await openHut(page, 0); // door succeeds at network/plan commit, then room build throws by seam
    const failed = await state(page);
    expect(failed.depth).toBe(1); expect(failed.location.url).toBe(A); // navigation remains committed
    expect(failed.lastTrailCommit).toMatchObject({ action: 'push', depth: 1, index: 1, url: A });
    expect(failed.worldVisible).toBe(true); // not a half-built room
    expect(failed.message ?? '').toContain('room couldn’t be built');
    expect(failed.room).toBeNull(); // no partial room/form state survives
    expect(failed.forms).toEqual([]);
    await clickHud(page, 'back'); await waitIdle(page);
    const back = await state(page); expect(back.location).toEqual({ kind: 'world' }); expect(back.depth).toBe(0);
    // Reload after failure: committed entry is restored and this time the room builds normally.
    // (Not needed for behavior here; reload stamp persistence is covered by Search test.)
  });

  test('full-page POST answered as HTTP 500 is still an arrival; repeated tip replaced and crumb title cleared', async ({ page }) => {
    const ADDSRC = `${FIXTURES}/hist/add-source`;
    await openApp(page, [{ title: 'Add page', url: ADDSRC }], { awaitPreviews: false });
    await openHut(page, 0);
    const addForm = await findForm(page, 'Add history item');
    await typeInto(page, addForm.id, controlOf(addForm, 'qty').id, '7');
    await activateControl(page, addForm.id, addForm.controls.find((control: any) => control.label === 'Add history item').id); await waitIdle(page);
    const r1 = await state(page); expect(r1.depth).toBe(2); expect(r1.site.title).toContain('Added history item'); expect(r1.history[2].title).toContain('Added history item');
    const r1Form = await findForm(page, 'Add history item');
    await typeInto(page, r1Form.id, controlOf(r1Form, 'qty').id, '998'); // fixture sentinel: full-page 500 carrying same form
    await activateControl(page, r1Form.id, r1Form.controls.find((control: any) => control.label === 'Add history item').id); await waitIdle(page);
    const r2 = await state(page);
    expect(r2.depth).toBe(2); expect(r2.lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
    expect(r2.site.title).toContain('Problem basket'); // actual page still rendered/entered
    expect(r2.history[2].title).toBeUndefined(); // problem titles are not crumbs; absent clears the old title
    expect(r2.history[2].form).toEqual(r1.history[2].form); // repeated form still collapses even on error landing
  });

  test('multi-room page left from room 1 is reset to room 0 when a repeated form redirects to it', async ({ page }) => {
    const LURL = `${FIXTURES}/hist/long-A`;
    await openApp(page, [{ title: 'Long history', url: LURL }], { awaitPreviews: false });
    await openHut(page, 0);
    expect((await state(page)).rooms).toBeGreaterThan(1); // preconditions: this is actually a multi-room building
    await openRoomDoor(page, (d) => d.kind === 'next');
    const inRoom1 = await state(page);
    expect(inRoom1.room.index).toBe(1);
    expect(inRoom1.history[1].location.room).toBe(1);
    // Search is carried on the podium in every room; use it from room 1. This is a real form activation.
    await submitSearch(page, 'one');
    const r1 = await state(page);
    expect(r1.location.url).toContain('q=one'); expect(r1.depth).toBe(2); expect(r1.room.index).toBe(0);
    expect(r1.history[1].location.room).toBe(1); // trail records the room actually left
    expect(r1.history[1].pose).toBeDefined(); // leaving pose was sealed
    // Another use of the same form, but this time it redirects to the earlier long page itself.
    // Duplicate reset must beat repeated-form replacement: suffix discarded, room 0, fresh pose/title/stamp.
    await submitSearch(page, 'toLong');
    const reset = await state(page);
    expect(reset.location.url).toBe(LURL); // fragment removed from identity
    expect(reset.depth).toBe(1); expect(reset.room.index).toBe(0); // actual room, not only history entry
    expect(reset.history.map((e: any) => e.location.url ?? 'world')).toEqual(['world', LURL]);
    expect(reset.history[1].location.room).toBe(0);
    expect(reset.history[1].pose).toBeUndefined();
    // A form-caused reset records the *new arrival's* stamp, not the target's old first-entry stamp.
    // Its source is the results page used for the second Search; the target itself starts fresh.
    expect(reset.history[1].form).toEqual(reset.lastTrailCommit.form);
    expect(reset.history[1].form.sourceKey).toBe(r1.location.url);
    expect(reset.history[1].form.signature).toBe(r1.history[2].form.signature); // same logical form
    expect(reset.history[1].form.occurrence).toBe(r1.history[2].form.occurrence);
    expect(reset.lastTrailCommit).toMatchObject({ action: 'reset', index: 1, depth: 1, url: LURL });
    expect(reset.pose).not.toMatchObject(r1.history[1].pose); // fresh arrival resolver, not the room-1 leaving pose
  });

  test('after reset, pushing B again: Back to A uses the pose A left at after the reset, not its first entry', async ({ page }) => {
    await openApp(page, [{ title: 'History A', url: A }], { awaitPreviews: false });
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/B'));
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/A')); // reset, fresh A
    await recordActivationPose(page);
    await openRoomDoor(page, (d) => d.href?.endsWith('/hist/B'));
    const atB2 = await state(page);
    const [leavingA2] = await recordedPoses(page);
    expect(atB2.depth).toBe(2);
    expect(atB2.history[1].pose).toMatchObject(leavingA2); // reset A's departure, not an earlier entry's pose
    await clickHud(page, 'back');
    await waitIdle(page);
    const atA2 = await state(page);
    expect(atA2.location.url).toBe(A);
    expect(atA2.room.index).toBe(0);
    expect(atA2.pose).toMatchObject(leavingA2);
  });
});
