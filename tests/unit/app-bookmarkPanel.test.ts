// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { BookmarkPanel, type BookmarkPanelCallbacks } from '../../src/app/bookmarkPanel';
import type { Bookmark } from '../../src/app/bookmarks';
import type { IgnoreRule } from '../../src/site/ignoreRules';

const site = (name: string): Bookmark => ({ url: `https://${name}.test/`, title: name });

const setup = (overrides: Partial<BookmarkPanelCallbacks> = {}) => {
  document.body.replaceChildren();
  const callbacks = {
    list: vi.fn(() => [site('a'), site('b')] as readonly Bookmark[]),
    add: vi.fn(() => null as string | null),
    update: vi.fn(() => null as string | null),
    remove: vi.fn(),
    reorder: vi.fn(),
    moveTo: vi.fn(),
    ignoreRules: vi.fn(() => [] as readonly IgnoreRule[]),
    addIgnoreRule: vi.fn(() => null as string | null),
    removeIgnoreRule: vi.fn(),
    reset: vi.fn(),
    clearCache: vi.fn(),
    closed: vi.fn(),
    ...overrides,
  };
  const panel = new BookmarkPanel(document.body, callbacks);
  return { panel, callbacks };
};
const click = (panel: BookmarkPanel, selector: string) => (panel.root.querySelector(selector) as HTMLButtonElement).click();

describe('BookmarkPanel, as the list changes underneath it', () => {
  it('keeps what is being typed into an edit when a site is found to refuse us', () => {
    let refused = false;
    const { panel } = setup({ refused: (url) => refused && url === site('b').url });
    panel.open();
    click(panel, '.manage');
    click(panel, 'li .edit');
    const name = panel.root.querySelector('.edit-name') as HTMLInputElement;
    name.value = 'Half typed';
    refused = true;
    panel.refresh();
    expect(panel.root.querySelector('.edit-name')).toBe(name);
    expect(name.value).toBe('Half typed');
    // Once the edit is done, the list catches up.
    click(panel, '.cancel');
    expect(panel.root.querySelector('.refused-note')).not.toBeNull();
  });

  it('shows a refusal straight away when nothing is being edited', () => {
    let refused = false;
    const { panel } = setup({ refused: () => refused });
    panel.open();
    refused = true;
    panel.refresh();
    expect(panel.root.querySelectorAll('.refused-note')).toHaveLength(2);
  });
});

describe('BookmarkPanel reset', () => {
  it('does not stay armed after the panel is closed and opened again', () => {
    const { panel, callbacks } = setup();
    panel.open();
    click(panel, '.manage');
    click(panel, '.reset-list');
    expect(panel.root.querySelector('.reset-list')?.textContent).toBe('Really reset?');
    panel.close();
    panel.open();
    click(panel, '.manage');
    expect(panel.root.querySelector('.reset-list')?.textContent).toBe('Reset list');
    click(panel, '.reset-list');
    expect(callbacks.reset).not.toHaveBeenCalled();
  });

  it('does not stay armed after leaving Manage', () => {
    const { panel, callbacks } = setup();
    panel.open();
    click(panel, '.manage');
    click(panel, '.reset-list');
    click(panel, '.manage');
    click(panel, '.manage');
    click(panel, '.reset-list');
    expect(callbacks.reset).not.toHaveBeenCalled();
  });
});

describe('BookmarkPanel, just bookmarks', () => {
  it('has no tabs, account or settings of its own', () => {
    const { panel } = setup();
    panel.open();
    expect(panel.root.querySelector('[role="tablist"], [role="tab"], [role="tabpanel"]')).toBeNull();
    expect(panel.root.querySelector('.account, .sign-out, .friends-pane, .feeds-pane, .landscape-pane')).toBeNull();
    expect(panel.root.querySelectorAll('.sites li')).toHaveLength(2);
    expect(panel.root.querySelector<HTMLElement>('.manage')!.hidden).toBe(false);
  });

  it('closes on Escape and on a press outside it', async () => {
    const { panel, callbacks } = setup();
    panel.open();
    expect(document.activeElement).toBe(panel.root);
    panel.root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.isOpen).toBe(false);
    expect(callbacks.closed).toHaveBeenCalledTimes(1);
    panel.open();
    await new Promise((resolve) => setTimeout(resolve));
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel.isOpen).toBe(false);
  });
});

describe('BookmarkPanel Shared pills', () => {
  const sharing = (mode: 'all' | 'chosen' | null) => {
    let list: Bookmark[] = [site('a'), { ...site('b'), shared: true }];
    let shareMode = mode;
    const setShared = vi.fn((url: string, shared: boolean) => {
      list = list.map((b) => (b.url === url ? { ...b, shared } : b));
    });
    const { panel } = setup({ list: () => list, setShared, shareMode: () => shareMode });
    const pills = () => [...panel.root.querySelectorAll<HTMLButtonElement>('.share-toggle')];
    return { panel, pills, setShared, setMode: (m: typeof mode) => { shareMode = m; } };
  };

  it('shows one per bookmark only when sharing chosen ones', () => {
    const { panel, pills } = sharing('chosen');
    panel.open();
    expect(pills().map((pill) => [pill.textContent, pill.getAttribute('aria-pressed')])).toEqual([['Share', 'false'], ['Shared', 'true']]);
    expect(panel.root.querySelector<HTMLElement>('.share-list-hint')!.hidden).toBe(false);
    for (const mode of ['all', null] as const) {
      const other = sharing(mode);
      other.panel.open();
      expect(other.pills()).toHaveLength(0);
      expect(other.panel.root.querySelector<HTMLElement>('.share-list-hint')!.hidden).toBe(true);
    }
  });

  it('marks a bookmark shared, keeping focus on its pill', () => {
    const { panel, pills, setShared } = sharing('chosen');
    panel.open();
    pills()[0].click();
    expect(setShared).toHaveBeenCalledWith('https://a.test/', true);
    expect(pills()[0].getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(pills()[0]);
    pills()[1].click();
    expect(setShared).toHaveBeenLastCalledWith('https://b.test/', false);
  });

  it('follows the share mode when refreshed', () => {
    const { panel, pills, setMode } = sharing('chosen');
    panel.open();
    setMode('all');
    panel.refresh();
    expect(pills()).toHaveLength(0);
    setMode('chosen');
    panel.refresh();
    expect(pills()).toHaveLength(2);
  });

  it('has none without setShared', () => {
    const { panel } = setup({ shareMode: () => 'chosen' });
    panel.open();
    expect(panel.root.querySelector('.share-toggle')).toBeNull();
  });
});
