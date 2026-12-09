// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { LAYOUT_KEY, LAYOUT_LABELS, saveLayoutChoice, startingLayout } from '../../src/app/layoutChoice';
import { SettingsPanel, type SettingsPanelOptions } from '../../src/app/settingsPanel';
import { SocialClient, SocialState } from '../../src/app/social';
import { parseConfig } from '../../src/config';
import { ENVIRONMENTS } from '../../src/scene/environments/catalog';
import { memoryStorage, mockFetch } from './socialFetch';

describe('how the cabins stand', () => {
  it('starts as someone last chose, or as the settings say, or scattered', () => {
    const storage = memoryStorage();
    expect(startingLayout(storage, 'scattered')).toBe('scattered');
    expect(startingLayout(storage, 'wheel')).toBe('wheel');
    expect(startingLayout(storage, 'spiral')).toBe('scattered');
    expect(saveLayoutChoice(storage, 'wheel')).toBe(true);
    expect(storage.getItem(LAYOUT_KEY)).toBe('wheel');
    expect(startingLayout(storage, 'scattered')).toBe('wheel');
    storage.setItem(LAYOUT_KEY, 'nonsense');
    expect(startingLayout(storage, 'scattered')).toBe('scattered');
  });

  it('copes with storage that throws or isn\'t there', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
    expect(startingLayout(broken as never, 'wheel')).toBe('wheel');
    expect(saveLayoutChoice(broken as never, 'wheel')).toBe(false);
    expect(saveLayoutChoice(null, 'wheel')).toBe(false);
  });

  it('is a setting, checked like the others', () => {
    expect(parseConfig({ world: { layout: 'wheel' } }).config.world.layout).toBe('wheel');
    const { config, problems } = parseConfig({ world: { layout: 'spiral' } });
    expect(config.world.layout).toBe('scattered');
    expect(problems.join(' ')).toMatch(/world\.layout should be one of scattered, wheel/);
  });

  it('is chosen in the Landscape tab, beside small pictures of each landscape', () => {
    document.body.replaceChildren();
    const mock = mockFetch({});
    const state = new SocialState({ account: { authRequired: false, user: null }, client: new SocialClient(mock.fetch), storage: memoryStorage() });
    let layout = 'scattered';
    const onLayout = vi.fn((name: string) => {
      layout = name;
    });
    const options = {
      state,
      environments: ENVIRONMENTS.map(({ name, label }) => ({ name, label, thumbnail: `/environments/${name}.jpg` })),
      onEnvironment: vi.fn(),
      layouts: (['scattered', 'wheel'] as const).map((name) => ({ name, label: LAYOUT_LABELS[name] })),
      currentLayout: () => layout,
      onLayout,
      closed: vi.fn(),
    } satisfies SettingsPanelOptions;
    const panel = new SettingsPanel(document.body, options);
    panel.open('landscape');
    const pictures = [...panel.root.querySelectorAll<HTMLImageElement>('.environments img.thumbnail')];
    expect(pictures.map((img) => img.getAttribute('src'))).toEqual(ENVIRONMENTS.map(({ name }) => `/environments/${name}.jpg`));
    // Each picture is in the label with its words, which say what it is.
    for (const img of pictures) expect(img.closest('label')?.textContent?.trim()).toBeTruthy();
    const scattered = panel.root.querySelector<HTMLInputElement>('#layout-scattered')!;
    const wheel = panel.root.querySelector<HTMLInputElement>('#layout-wheel')!;
    expect(scattered.checked).toBe(true);
    wheel.checked = true;
    wheel.dispatchEvent(new Event('change'));
    expect(onLayout).toHaveBeenCalledWith('wheel');
    panel.close();
    panel.open('landscape');
    expect(panel.root.querySelector<HTMLInputElement>('#layout-wheel')!.checked).toBe(true);
  });
});

describe('the keyboard help along the bottom', () => {
  it('can be turned off in the Landscape tab, and shows as it is now each time', () => {
    document.body.replaceChildren();
    const state = new SocialState({ account: { authRequired: false, user: null }, client: new SocialClient(mockFetch({}).fetch), storage: memoryStorage() });
    let shown = true;
    const onShowHelp = vi.fn((on: boolean) => {
      shown = on;
    });
    const panel = new SettingsPanel(document.body, { state, environments: [], onEnvironment: vi.fn(), showHelp: () => shown, onShowHelp, closed: vi.fn() });
    panel.open('landscape');
    const toggle = panel.root.querySelector<HTMLInputElement>('#show-help')!;
    expect(toggle.checked).toBe(true);
    expect(toggle.closest('label')?.textContent).toMatch(/keyboard help/);
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));
    expect(onShowHelp).toHaveBeenCalledWith(false);
    panel.close();
    panel.open('landscape');
    expect(panel.root.querySelector<HTMLInputElement>('#show-help')!.checked).toBe(false);
  });

  it('is left out where the server has turned the help off for everyone', () => {
    document.body.replaceChildren();
    const state = new SocialState({ account: { authRequired: false, user: null }, client: new SocialClient(mockFetch({}).fetch), storage: memoryStorage() });
    const panel = new SettingsPanel(document.body, { state, environments: [], onEnvironment: vi.fn(), closed: vi.fn() });
    panel.open('landscape');
    expect(panel.root.querySelector('#show-help')).toBeNull();
  });
});
