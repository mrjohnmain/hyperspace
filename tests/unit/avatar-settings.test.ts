// @vitest-environment jsdom
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { AVATAR_CATALOG, AVATAR_IDS, catalogEntry, type AvatarId } from '../../src/scene/avatars/catalog';
import { buildAvatarSettingsFieldset, type AvatarSettingsChangeResult, type AvatarSettingsOptions } from '../../src/app/avatarSettings';

function mount(current: AvatarId | null = null, change: AvatarSettingsOptions['change'] = vi.fn((choice) => ({ ok: true, selection: choice, kept: true })), signedIn = false) {
  document.body.replaceChildren();
  const fieldset = buildAvatarSettingsFieldset(document, { current: () => current, change, signedIn });
  document.body.append(fieldset.root);
  return fieldset;
}
const radio = (root: HTMLElement, value: string) => root.querySelector<HTMLInputElement>(`input[name="avatar"][value="${value}"]`)!;

describe('Your avatar fieldset', () => {
  beforeEach(() => { document.body.replaceChildren(); });

  test('contains exactly No avatar plus the five catalog entries, in order, with labels and visible descriptions', () => {
    const fieldset = mount(); const root = fieldset.root;
    expect(root.tagName).toBe('FIELDSET'); expect(root.querySelector('legend')?.textContent).toBe('Your avatar');
    const radios = [...root.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((input) => input.value)).toEqual(['', ...AVATAR_IDS]);
    expect(radios.map((input) => input.name)).toEqual(Array(6).fill('avatar'));
    expect(radios.map((input) => input.id)).toEqual(['avatar-none', ...AVATAR_IDS.map((id) => `avatar-${id}`)]);
    // None is the default checked when App reports no avatar.
    expect(radio(root, '').checked).toBe(true); expect(radios.slice(1).every((input) => !input.checked)).toBe(true);
    // Labels are exact visible text, descriptions come from catalog verbatim, no duplicated profession copy.
    const [none, ...pros] = [...root.querySelectorAll<HTMLLabelElement>('label.avatar-choice')];
    expect(none.querySelector('.avatar-label')?.textContent).toBe('No avatar — first person');
    expect(none.querySelector('.avatar-description')?.textContent).toBe('The original, full first-person view.');
    expect(pros.map((label) => label.querySelector('.avatar-label')?.textContent)).toEqual(AVATAR_CATALOG.map((entry) => entry.label));
    expect(pros.map((label) => label.querySelector('.avatar-description')?.textContent)).toEqual(AVATAR_CATALOG.map((entry) => entry.description));
    // Each radio is accessible by its exact label and described by its visible description.
    for (const input of radios) {
      const labelId = input.getAttribute('aria-labelledby')!; const descriptionId = input.getAttribute('aria-describedby')!;
      expect(root.querySelector(`#${labelId}`)?.textContent).toBe(input.value === '' ? 'No avatar — first person' : catalogEntry(input.value)?.label);
      expect(root.querySelector(`#${descriptionId}`)?.textContent).toBe(input.value === '' ? 'The original, full first-person view.' : catalogEntry(input.value)?.description);
      expect(input.labels).toHaveLength(1); // native label wraps the radio
    }
    // Group is described by persistence and headset behaviour; headset contract is unmistakable and visible.
    expect(root.getAttribute('aria-describedby')).toBe('avatar-persistence-hint avatar-xr-hint');
    expect(root.querySelector('#avatar-persistence-hint')?.textContent).toBe('Kept in this browser.');
    expect(root.querySelector('#avatar-xr-hint')?.textContent).toBe('Avatars are shown from a third-person camera in desktop/flat viewing; headsets browse in first person in this Alpha.');
    // Status live regions, initially empty/hidden by panel CSS.
    expect(fieldset.error.getAttribute('role')).toBe('alert'); expect(fieldset.notice.getAttribute('role')).toBe('status'); expect(fieldset.error.textContent).toBe(''); expect(fieldset.notice.textContent).toBe('');
  });

  test('every profession and none can be the current selection on mount and on render', () => {
    for (const choice of [null, ...AVATAR_IDS] as const) {
      const fieldset = mount(choice); const root = fieldset.root;
      expect(radio(root, choice ?? '').checked).toBe(true);
      expect([...root.querySelectorAll<HTMLInputElement>('input[name="avatar"]')].filter((input) => input.checked)).toHaveLength(1);
    }
    // Render re-reads live App state, e.g. after a reset/resume; it does not rebuild or send changes.
    let current: AvatarId | null = 'doctor'; const change = vi.fn(); const fieldset = buildAvatarSettingsFieldset(document, { current: () => current, change });
    document.body.append(fieldset.root); expect(radio(fieldset.root, 'doctor').checked).toBe(true);
    current = 'chef'; fieldset.render(); expect(radio(fieldset.root, 'chef').checked).toBe(true); expect(radio(fieldset.root, 'doctor').checked).toBe(false); expect(change).not.toHaveBeenCalled();
    current = null; fieldset.render(); expect(radio(fieldset.root, '').checked).toBe(true);
  });

  test('persistence hint reflects account vs browser, without touching profession data', () => {
    expect(mount(null, undefined, true).root.querySelector('#avatar-persistence-hint')?.textContent).toBe('Kept with your account.');
    expect(mount(null, undefined, false).root.querySelector('#avatar-persistence-hint')?.textContent).toBe('Kept in this browser.');
  });

  test('change is synchronous, immediate, and notifies selected radio; focus stays on it', () => {
    const calls: Array<AvatarId | null> = [];
    const change = vi.fn((choice: AvatarId | null): AvatarSettingsChangeResult => { calls.push(choice); return { ok: true, selection: choice, kept: true }; });
    const fieldset = mount(null, change); document.body.append(fieldset.root);
    const doctor = radio(fieldset.root, 'doctor'); doctor.focus(); doctor.click();
    expect(calls).toEqual(['doctor']); expect(change).toHaveBeenCalledTimes(1); expect(doctor.checked).toBe(true); expect(document.activeElement).toBe(doctor); expect(fieldset.error.textContent).toBe(''); expect(fieldset.notice.textContent).toBe('');
    const farmer = radio(fieldset.root, 'farmer'); farmer.focus(); farmer.click(); expect(calls).toEqual(['doctor', 'farmer']); expect(farmer.checked).toBe(true); expect(document.activeElement).toBe(farmer);
    const none = radio(fieldset.root, ''); none.focus(); none.click(); expect(calls).toEqual(['doctor', 'farmer', null]); expect(none.checked).toBe(true); expect(document.activeElement).toBe(none);
  });

  test('successful selection that storage could not keep shows a polite visit-only notice, radio stays selected', () => {
    const detail = 'Your avatar changed for this visit, but your browser or account couldn’t keep it, so it lasts only this visit.';
    const change = vi.fn((choice: AvatarId | null): AvatarSettingsChangeResult => ({ ok: true, selection: choice, kept: false, detail }));
    const fieldset = mount(null, change); const police = radio(fieldset.root, 'police'); police.focus(); police.click();
    expect(police.checked).toBe(true); expect(fieldset.notice.textContent).toBe(detail); expect(fieldset.error.textContent).toBe(''); expect(document.activeElement).toBe(police);
    // A later kept selection clears the earlier notice.
    const fieldset2 = mount(null, (choice) => ({ ok: true, selection: choice, kept: true }));
    const chef = radio(fieldset2.root, 'chef'); chef.click(); expect(fieldset2.notice.textContent).toBe('');
    // kept false without detail gets the required visit-only text.
    const fieldset3 = mount(null, (choice) => ({ ok: true, selection: choice, kept: false })); const eng = radio(fieldset3.root, 'engineer'); eng.click(); expect(fieldset3.notice.textContent).toContain('lasts only this visit');
  });

  test('build/validation failure reverts to effective selection and shows role=alert error, focus stays on changed radio', () => {
    const change = vi.fn((): AvatarSettingsChangeResult => ({ ok: false, selection: 'doctor', detail: 'Your avatar couldn’t be changed: missing robe. The Doctor avatar is still in use.' }));
    const fieldset = mount('doctor', change); document.body.append(fieldset.root);
    const chef = radio(fieldset.root, 'chef'); chef.focus(); chef.click();
    expect(chef.checked).toBe(false); expect(radio(fieldset.root, 'doctor').checked).toBe(true); expect(fieldset.error.textContent).toContain('missing robe'); expect(fieldset.notice.textContent).toBe(''); expect(document.activeElement).toBe(chef); // focus stays where user was, even though selection reverts
    // First-time build failure leaves first person and the None radio checked.
    const first = mount(null, () => ({ ok: false, selection: null, detail: 'couldn’t build' })); const pol = radio(first.root, 'police'); pol.click(); expect(radio(first.root, '').checked).toBe(true); expect(radio(first.root, 'police').checked).toBe(false); expect(first.error.textContent).toBe('couldn’t build');
    // Failure without detail gets generic text preserving previous avatar.
    const generic = mount('farmer', () => ({ ok: false, selection: 'farmer' })); const doc = radio(generic.root, 'doctor'); doc.click(); expect(generic.error.textContent).toMatch(/previous view|couldn’t/i); expect(radio(generic.root, 'farmer').checked).toBe(true);
  });

  test('a throwing or malformed callback cannot break the panel: radios re-render from live state, alert shown, focus stays', () => {
    let current: AvatarId | null = 'engineer';
    for (const bad of [() => { throw new Error('boom'); }, () => { throw 'plain'; }, () => ({} as AvatarSettingsChangeResult), () => ({ ok: true, selection: 'wizard' as AvatarId }), () => null as unknown as AvatarSettingsChangeResult]) {
      current = 'engineer'; const fieldset = buildAvatarSettingsFieldset(document, { current: () => current, change: bad as AvatarSettingsOptions['change'] }); document.body.append(fieldset.root);
      const farmer = radio(fieldset.root, 'farmer'); farmer.focus(); farmer.click();
      expect(radio(fieldset.root, 'engineer').checked).toBe(true); expect(farmer.checked).toBe(false); expect(document.activeElement).toBe(farmer); expect(fieldset.error.textContent).not.toBe('');
      fieldset.root.remove();
    }
  });

  test('success with null/false kept detail on deselection shows exact visit-only consequence', () => {
    const fieldset = mount('chef', () => ({ ok: true, selection: null, kept: false, detail: 'Your avatar was removed for this visit, but your browser or account couldn’t keep it, so it lasts only this visit.' }));
    const none = radio(fieldset.root, ''); none.click(); expect(none.checked).toBe(true); expect(fieldset.notice.textContent).toContain('removed for this visit'); expect(fieldset.notice.textContent).toContain('lasts only this visit');
  });

  test('change after an error clears it and permits recovery; invalid stored state exposed as null checks None on render', () => {
    let current: AvatarId | null = 'doctor'; let calls = 0;
    const change = vi.fn((choice: AvatarId | null): AvatarSettingsChangeResult => { calls += 1; if (calls === 1) return { ok: false, selection: 'doctor', detail: 'build failed' }; current = choice; return { ok: true, selection: choice, kept: true }; });
    const fieldset = buildAvatarSettingsFieldset(document, { current: () => current, change }); document.body.append(fieldset.root);
    const chef = radio(fieldset.root, 'chef'); chef.click(); expect(fieldset.error.textContent).toBe('build failed'); expect(radio(fieldset.root, 'doctor').checked).toBe(true);
    const engineer = radio(fieldset.root, 'engineer'); engineer.click(); expect(engineer.checked).toBe(true); expect(fieldset.error.textContent).toBe(''); expect(fieldset.notice.textContent).toBe(''); expect(current).toBe('engineer');
    // If App state is somehow invalid (should not happen after startingAvatar, but defensive), no profession radio appears checked; None is the only safe view.
    current = 'wizard' as AvatarId; fieldset.render(); expect(radio(fieldset.root, '').checked).toBe(true); expect([...fieldset.root.querySelectorAll<HTMLInputElement>('input[name="avatar"]')].filter((input) => input.checked)).toHaveLength(1); // invalid App state collapses to first person, never a fake profession selection
  });
});

describe('fieldset edge branches', () => {
  test('a change event on an unchecked radio does not call App or clear status', () => {
    const change = vi.fn(() => ({ ok: true, selection: 'doctor' as AvatarId })); const fieldset = mount('doctor', change); document.body.append(fieldset.root); const farmer = radio(fieldset.root, 'farmer'); farmer.checked = false; fieldset.notice.textContent = 'keep me'; farmer.dispatchEvent(new Event('change')); expect(change).not.toHaveBeenCalled(); expect(fieldset.notice.textContent).toBe('keep me');
  });
  test('startup failure is shown verbatim until the next successful change clears it', () => {
    const change = vi.fn((choice: AvatarId | null) => ({ ok: true, selection: choice, kept: true })); const fieldset = buildAvatarSettingsFieldset(document, { current: () => null, change, startupError: 'Your saved avatar couldn’t be built: boom. Showing first person.' }); document.body.append(fieldset.root);
    expect(fieldset.error.textContent).toBe('Your saved avatar couldn’t be built: boom. Showing first person.'); expect(radio(fieldset.root, '').checked).toBe(true);
    const doctor = radio(fieldset.root, 'doctor'); doctor.click(); expect(fieldset.error.textContent).toBe(''); expect(change).toHaveBeenCalledWith('doctor');
  });
  test('startup failure can remain for a still-selected previous avatar state, not only null', () => {
    const fieldset = buildAvatarSettingsFieldset(document, { current: () => 'engineer', change: vi.fn(), startupError: 'couldn’t rebuild; keeping Engineer' }); document.body.append(fieldset.root); expect(radio(fieldset.root, 'engineer').checked).toBe(true); expect(fieldset.error.textContent).toBe('couldn’t rebuild; keeping Engineer');
  });
  test('plain non-Error callback failures and empty Error messages are safely reported', () => {
    for (const [thrown, expected] of [[undefined, 'undefined'], [new Error(''), 'Error']] as const) {
      const fieldset = buildAvatarSettingsFieldset(document, { current: () => 'doctor', change: () => { throw thrown; } }); document.body.append(fieldset.root); const chef = radio(fieldset.root, 'chef'); chef.click(); expect(fieldset.error.textContent).toContain(expected); expect(radio(fieldset.root, 'doctor').checked).toBe(true); fieldset.root.remove();
    }
  });
});

describe('callback failure text fallback', () => {
  test('an object with an empty string form is reported as unknown, not blank', () => {
    const fieldset = buildAvatarSettingsFieldset(document, { current: () => 'doctor', change: () => { throw new String(''); } }); document.body.append(fieldset.root); const chef = radio(fieldset.root, 'chef'); chef.click(); expect(fieldset.error.textContent).toContain('unknown error'); // String(new String('')) === ''
  });
});
