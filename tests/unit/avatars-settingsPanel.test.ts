// @vitest-environment jsdom
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { SettingsPanel } from '../../src/app/settingsPanel';
import { SocialSections, type SocialPanelOptions } from '../../src/app/socialPanel';
import { PanelDom } from '../../src/app/socialPanel';
import { SocialState } from '../../src/app/social';
import { memoryStorage } from './socialFetch';
import { AVATAR_IDS, type AvatarId } from '../../src/scene/avatars/catalog';
import type { AvatarSettingsChangeResult } from '../../src/app/avatarSettings';

function state(signedIn = false) {
  return new SocialState({ account: signedIn ? { authRequired: true, user: { name: 'Ada', email: 'ada@example.com' } } : { authRequired: false, user: null }, storage: memoryStorage() });
}
function options(current: () => AvatarId | null, onAvatar: (choice: AvatarId | null) => AvatarSettingsChangeResult, signedIn = false): SocialPanelOptions {
  return { state: state(signedIn), environments: [], onEnvironment: vi.fn(), currentAvatar: current, onAvatar };
}

beforeEach(() => { document.body.replaceChildren(); });

describe('SocialSections Your avatar integration', () => {
  test('appears in Display with catalog-driven options and XR hint, wired to current/change', () => {
    let current: AvatarId | null = 'farmer'; const change = vi.fn((choice) => { current = choice; return { ok: true, selection: choice, kept: true } as AvatarSettingsChangeResult; });
    const sections = new SocialSections(new PanelDom(document), options(() => current, change)); document.body.append(sections.display);
    const fieldset = sections.display.querySelector('fieldset.avatars')!; expect(fieldset).not.toBeNull();
    expect(sections.landscape.querySelector('fieldset.avatars')).toBeNull();
    expect([...fieldset.querySelectorAll<HTMLInputElement>('input[name="avatar"]')].map((input) => input.value)).toEqual(['', ...AVATAR_IDS]);
    expect(fieldset.querySelector('#avatar-farmer')).toHaveProperty('checked', true);
    // Selection is immediate through the section listener, not deferred to a form submit.
    const police = fieldset.querySelector<HTMLInputElement>('#avatar-police')!; police.click(); expect(change).toHaveBeenCalledWith('police'); expect(current).toBe('police'); expect(police.checked).toBe(true);
    // Native radio group accessible/visible exactly as contract.
    expect(fieldset.querySelector('legend')?.textContent).toBe('Your avatar');
    expect(fieldset.querySelector('#avatar-xr-hint')?.textContent).toContain('desktop/flat viewing');
    expect(fieldset.querySelector('#avatar-xr-hint')?.textContent).toContain('headsets browse in first person');
  });

  test('is absent without App avatar callbacks, so limited sections do not invent a picker', () => {
    const sections = new SocialSections(new PanelDom(document), { state: state(), environments: [], onEnvironment: vi.fn() }); document.body.append(sections.landscape);
    expect(sections.display.querySelector('fieldset.avatars')).toBeNull();
    // currentAvatar alone also does not fabricate a picker without a change callback.
    const onlyCurrent = new SocialSections(new PanelDom(document), { state: state(), environments: [], onEnvironment: vi.fn(), currentAvatar: () => null }); expect(onlyCurrent.display.querySelector('fieldset.avatars')).toBeNull();
    // change alone likewise does not render until it can both read and apply.
    const onlyChange = new SocialSections(new PanelDom(document), { state: state(), environments: [], onEnvironment: vi.fn(), onAvatar: () => ({ ok: true, selection: null }) }); expect(onlyChange.display.querySelector('fieldset.avatars')).toBeNull();
  });

  test('render re-checks from App after external change, without calling onAvatar or stealing focus', () => {
    let current: AvatarId | null = 'doctor'; const change = vi.fn((choice) => ({ ok: true, selection: choice }));
    const sections = new SocialSections(new PanelDom(document), options(() => current, change)); document.body.append(sections.display);
    const doctor = sections.display.querySelector<HTMLInputElement>('#avatar-doctor')!; doctor.focus(); current = 'engineer'; sections.render();
    expect(sections.display.querySelector<HTMLInputElement>('#avatar-engineer')?.checked).toBe(true); expect(doctor.checked).toBe(false); expect(change).not.toHaveBeenCalled(); expect(document.activeElement).toBe(doctor); // render changes checked state but does not focus elsewhere
  });

  test('account vs browser persistence hint comes from panel state', () => {
    const browser = new SocialSections(new PanelDom(document), options(() => null, vi.fn(), false)); expect(browser.display.querySelector('.avatar-persistence-hint')?.textContent).toBe('Kept in this browser.');
    const account = new SocialSections(new PanelDom(document), options(() => null, vi.fn(), true)); expect(account.display.querySelector('.avatar-persistence-hint')?.textContent).toBe('Kept with your account.');
  });

  test('panel error/notice patterns and focus survive failure and recovery through the real section listener', () => {
    let current: AvatarId | null = 'doctor'; let attempt = 0;
    const change = vi.fn((choice: AvatarId | null): AvatarSettingsChangeResult => {
      attempt += 1;
      if (attempt === 1) return { ok: false, selection: current, detail: 'Your avatar couldn’t be changed: built nothing. The Doctor avatar is still in use.' };
      current = choice; return { ok: true, selection: choice, kept: false, detail: 'Your avatar changed for this visit, but your browser or account couldn’t keep it, so it lasts only this visit.' };
    });
    const sections = new SocialSections(new PanelDom(document), options(() => current, change)); document.body.append(sections.display);
    const chef = sections.display.querySelector<HTMLInputElement>('#avatar-chef')!; chef.focus(); chef.click();
    expect(chef.checked).toBe(false); expect(sections.display.querySelector<HTMLInputElement>('#avatar-doctor')?.checked).toBe(true); expect(sections.display.querySelector('.avatar-error')?.textContent).toContain('built nothing'); expect(sections.display.querySelector('.avatar-error')?.getAttribute('role')).toBe('alert'); expect(document.activeElement).toBe(chef);
    chef.click(); // second attempt succeeds but cannot be kept
    expect(chef.checked).toBe(true); expect(sections.display.querySelector('.avatar-error')?.textContent).toBe(''); expect(sections.display.querySelector('.avatar-notice')?.textContent).toContain('lasts only this visit'); expect(sections.display.querySelector('.avatar-notice')?.getAttribute('role')).toBe('status'); expect(document.activeElement).toBe(chef);
    // Enter on a radio is swallowed by the section keyboard guard, not treated as a submission.
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); chef.dispatchEvent(event); expect(event.defaultPrevented).toBe(true);
  });
});

describe('SettingsPanel end-to-end options pass-through', () => {
  test('Display tab contains fieldset and reopening calls render without applying anything', () => {
    let current: AvatarId | null = 'police'; const onAvatar = vi.fn((choice: AvatarId | null): AvatarSettingsChangeResult => { current = choice; return { ok: true, selection: choice, kept: true }; });
    const panel = new SettingsPanel(document.body, { ...options(() => current, onAvatar), closed: vi.fn() });
    panel.open('display'); expect(panel.currentTab).toBe('display'); const root = panel.root;
    expect(root.querySelector('fieldset.avatars')).not.toBeNull(); expect(root.querySelector<HTMLInputElement>('#avatar-police')?.checked).toBe(true);
    current = 'chef'; panel.refresh(); // the same redraw seam used when sharing changes
    expect(root.querySelector<HTMLInputElement>('#avatar-chef')?.checked).toBe(true); expect(onAvatar).not.toHaveBeenCalled();
    panel.close(); current = 'farmer'; panel.open(); expect(root.querySelector<HTMLInputElement>('#avatar-farmer')?.checked).toBe(true); expect(onAvatar).not.toHaveBeenCalled();
    // Selection through the actual panel updates live state and focus stays on that radio.
    const none = root.querySelector<HTMLInputElement>('#avatar-none')!; none.focus(); none.click(); expect(onAvatar).toHaveBeenCalledWith(null); expect(current).toBeNull(); expect(document.activeElement).toBe(none);
  });
});
