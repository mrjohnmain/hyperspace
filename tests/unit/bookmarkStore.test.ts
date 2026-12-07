// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { BookmarkPanel, type BookmarkPanelCallbacks } from '../../src/app/bookmarkPanel';
import type { Bookmark } from '../../src/app/bookmarks';
import type { IgnoreRule } from '../../src/site/ignoreRules';
import { BookmarkStore, browserStorage, mergeBookmarks, normalizeSiteInput, type KeyValueStore } from '../../src/app/bookmarkStore';

const LIST_KEY = 'vr-browser.bookmark-list';
const LEGACY_KEY = 'vr-browser.bookmarks';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { saved: (key: string) => string | undefined } {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, next) => void values.set(key, next),
    removeItem: (key) => void values.delete(key),
    saved: (key) => values.get(key),
  };
}
const site = (name: string) => ({ url: `https://${name}.test/`, title: name });

describe('normalizeSiteInput', () => {
  it.each([
    ['example.com', 'https://example.com/'],
    ['  example.com/page  ', 'https://example.com/page'],
    ['http://example.com', 'http://example.com/'],
    ['HTTPS://Example.com', 'https://example.com/'],
    ['localhost:3000', 'https://localhost:3000/'],
    ['127.0.0.1:4610/a', 'https://127.0.0.1:4610/a'],
    ['example.com:8080/x', 'https://example.com:8080/x'],
  ])('reads %s as %s', (input, expected) => {
    expect(normalizeSiteInput(input)).toBe(expected);
  });

  it.each(['', '   ', 'not a site', 'word', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'ftp://example.com/', 'https://'])('refuses %s', (input) => {
    expect(normalizeSiteInput(input)).toBeNull();
  });
});

describe('BookmarkStore', () => {
  const FILE = [site('file1'), site('file2')];

  it('starts from the bookmarks file', () => {
    expect(new BookmarkStore(memoryStore(), FILE).list).toEqual(FILE);
  });
  it('writes nothing until something is edited, so the file stays in charge', () => {
    const storage = memoryStore();
    new BookmarkStore(storage, FILE);
    expect(storage.saved(LIST_KEY)).toBeUndefined();
  });
  it('remembers additions across sessions', () => {
    const storage = memoryStore();
    expect(new BookmarkStore(storage, FILE).add(site('a'))).toBe(true);
    expect(new BookmarkStore(storage, FILE).list).toEqual([...FILE, site('a')]);
  });
  it('can remove a site from the file, and it stays removed', () => {
    const storage = memoryStore();
    new BookmarkStore(storage, FILE).remove(site('file1').url);
    expect(new BookmarkStore(storage, FILE).list).toEqual([site('file2')]);
  });
  it('edits a site in place', () => {
    const storage = memoryStore();
    new BookmarkStore(storage, FILE).update(site('file1').url, { url: 'https://new.test/', title: 'New', custom: true });
    expect(new BookmarkStore(storage, FILE).list).toEqual([{ url: 'https://new.test/', title: 'New', custom: true }, site('file2')]);
  });
  it('reorders, doing nothing at either end', () => {
    const storage = memoryStore();
    const store = new BookmarkStore(storage, [site('a'), site('b'), site('c')]);
    expect(store.move(site('a').url, -1)).toBe(false);
    expect(store.move(site('c').url, 1)).toBe(false);
    expect(store.move('https://unknown.test/', 1)).toBe(false);
    store.move(site('a').url, 1);
    expect(new BookmarkStore(storage, []).list.map((b) => b.title)).toEqual(['b', 'a', 'c']);
  });
  it('resets to the file, forgetting edits', () => {
    const storage = memoryStore({ [LEGACY_KEY]: JSON.stringify([site('old')]) });
    const store = new BookmarkStore(storage, FILE);
    store.add(site('a'));
    store.reset();
    expect(store.list).toEqual(FILE);
    expect(new BookmarkStore(storage, FILE).list).toEqual(FILE);
  });
  it('carries over sites added by the previous version', () => {
    const storage = memoryStore({ [LEGACY_KEY]: JSON.stringify([site('old'), site('file1')]) });
    expect(new BookmarkStore(storage, FILE).list).toEqual([...FILE, site('old')]);
  });
  it('a saved empty list stays empty', () => {
    const storage = memoryStore();
    const store = new BookmarkStore(storage, [site('a')]);
    store.remove(site('a').url);
    expect(new BookmarkStore(storage, [site('a')]).list).toEqual([]);
  });
  it('knows which sites it has', () => {
    const store = new BookmarkStore(memoryStore(), FILE);
    expect(store.has(site('file1').url)).toBe(true);
    expect(store.has(site('nope').url)).toBe(false);
  });
  it('keeps a custom name flag through storage', () => {
    const storage = memoryStore();
    new BookmarkStore(storage).add({ url: 'https://a.test/', title: 'Mine', custom: true });
    expect(new BookmarkStore(storage).list[0].custom).toBe(true);
  });
  it('falls back to the file on corrupt storage', () => {
    expect(new BookmarkStore(memoryStore({ [LIST_KEY]: '{not json' }), FILE).list).toEqual(FILE);
    expect(new BookmarkStore(memoryStore({ [LIST_KEY]: '{"not":"a list"}' }), FILE).list).toEqual(FILE);
  });
  it('drops unsafe entries someone has put in storage', () => {
    const store = new BookmarkStore(memoryStore({ [LIST_KEY]: JSON.stringify([{ url: 'javascript:alert(1)' }, site('a')]) }));
    expect(store.list).toEqual([site('a')]);
  });
  it('keeps working for the session when storage fails or is unavailable', () => {
    const failing = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('quota'); } };
    const store = new BookmarkStore(failing);
    expect(store.add(site('a'))).toBe(false);
    expect(store.list).toEqual([site('a')]);
    expect(() => store.reset()).not.toThrow();
    const none = new BookmarkStore(null);
    expect(none.add(site('b'))).toBe(false);
    expect(none.list).toEqual([site('b')]);
  });
  it('survives storage that throws when read', () => {
    expect(new BookmarkStore({ getItem: () => { throw new Error('denied'); }, setItem: () => undefined, removeItem: () => undefined }).list).toEqual([]);
  });
  it('finds the browser\'s storage', () => {
    expect(browserStorage()).toBe(window.localStorage);
  });
});

describe('mergeBookmarks', () => {
  it('follows the file\'s bookmarks with added ones, without repeats', () => {
    expect(mergeBookmarks([site('a')], [site('b'), site('a')])).toEqual([site('a'), site('b')]);
  });
});

describe('BookmarkPanel', () => {
  const setup = (overrides: Partial<BookmarkPanelCallbacks> = {}) => {
    document.body.replaceChildren();
    const callbacks = {
      list: vi.fn(() => [] as readonly Bookmark[]),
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
    const address = document.getElementById('add-site-address') as HTMLInputElement;
    const name = document.getElementById('add-site-name') as HTMLInputElement;
    return { panel, callbacks, address, name };
  };
  const submit = (panel: BookmarkPanel) => panel.root.dispatchEvent(new Event('submit', { cancelable: true }));
  const click = (panel: BookmarkPanel, selector: string) => (panel.root.querySelector(selector) as HTMLButtonElement).click();
  const manage = (panel: BookmarkPanel) => click(panel, '.manage');

  it('starts closed', () => {
    expect(setup().panel.isOpen).toBe(false);
  });

  describe('at first', () => {
    const opened = () => {
      const parts = setup({ list: () => [site('a'), site('b')] });
      parts.panel.open();
      return parts;
    };
    it('offers only somewhere to go', () => {
      const { panel } = opened();
      expect(panel.root.querySelectorAll('li .move-to')).toHaveLength(2);
      for (const name of ['edit', 'remove', 'up', 'down']) expect(panel.root.querySelector(`li .${name}`)).toBeNull();
    });
    it('hides the tools for changing the list', () => {
      const { panel, address } = opened();
      expect((address.closest('.add-row') as HTMLElement).hidden).toBe(true);
      expect((panel.root.querySelector('.reset-list')?.parentElement as HTMLElement).hidden).toBe(true);
      expect((panel.root.querySelector('.clear-cache')?.parentElement as HTMLElement).hidden).toBe(true);
    });
    it('holds the keyboard, ready for Escape', () => {
      const { panel } = opened();
      expect(document.activeElement).toBe(panel.root);
    });
  });

  describe('on pressing Manage', () => {
    const managing = () => {
      const parts = setup({ list: () => [site('a'), site('b')] });
      parts.panel.open();
      manage(parts.panel);
      return parts;
    };
    it('adds editing, ordering and removing, keeping Move to', () => {
      const { panel } = managing();
      for (const name of ['move-to', 'edit', 'remove', 'up', 'down']) expect(panel.root.querySelectorAll(`li .${name}`)).toHaveLength(2);
    });
    it('shows the tools, ready to type an address', () => {
      const { panel, address } = managing();
      expect((address.closest('.add-row') as HTMLElement).hidden).toBe(false);
      expect((panel.root.querySelector('.reset-list')?.parentElement as HTMLElement).hidden).toBe(false);
      expect(document.activeElement).toBe(address);
    });
    it('can be turned off again', () => {
      const { panel } = managing();
      expect(panel.root.querySelector('.manage')?.textContent).toBe('Done');
      manage(panel);
      expect(panel.root.querySelector('.manage')?.textContent).toBe('Manage');
      expect(panel.root.querySelector('li .edit')).toBeNull();
    });
    it('starts over each time the panel opens', () => {
      const { panel } = managing();
      panel.close();
      panel.open();
      expect(panel.root.querySelector('li .edit')).toBeNull();
    });
  });

  describe('removing', () => {
    const asking = () => {
      let items = [site('a'), site('b')];
      const parts = setup({ list: () => items, remove: vi.fn((url: string) => { items = items.filter((i) => i.url !== url); }) });
      parts.panel.open();
      manage(parts.panel);
      click(parts.panel, 'li .remove');
      return parts;
    };
    it('asks first, naming the site', () => {
      const { panel, callbacks } = asking();
      expect(callbacks.remove).not.toHaveBeenCalled();
      expect(panel.root.querySelector('li.confirming')?.textContent).toContain('Remove a?');
    });
    it('removes on confirmation', () => {
      const { panel, callbacks } = asking();
      click(panel, '.confirm-remove');
      expect(callbacks.remove).toHaveBeenCalledWith(site('a').url);
      expect(panel.root.querySelectorAll('li')).toHaveLength(1);
      expect(panel.root.querySelector('li.confirming')).toBeNull();
    });
    it('keeps it on Cancel', () => {
      const { panel, callbacks } = asking();
      click(panel, '.keep');
      expect(callbacks.remove).not.toHaveBeenCalled();
      expect(panel.root.querySelectorAll('li')).toHaveLength(2);
    });
    it('keeps it on Escape, without closing the panel', () => {
      const { panel, callbacks } = asking();
      panel.root.querySelector('li.confirming')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(callbacks.remove).not.toHaveBeenCalled();
      expect(panel.isOpen).toBe(true);
      expect(panel.root.querySelector('li.confirming')).toBeNull();
    });
  });

  it('adds what was typed, then clears and closes', () => {
    const { panel, callbacks, address, name } = setup();
    panel.open();
    manage(panel);
    address.value = 'a.test';
    name.value = 'A';
    submit(panel);
    expect(callbacks.add).toHaveBeenCalledWith('a.test', 'A');
    expect(panel.isOpen).toBe(false);
    expect(address.value).toBe('');
    expect(callbacks.closed).toHaveBeenCalledOnce();
  });
  it('shows a problem and stays open', () => {
    const { panel, address } = setup({ add: () => 'Nope' });
    panel.open();
    manage(panel);
    address.value = 'bad';
    submit(panel);
    expect(panel.isOpen).toBe(true);
    expect(panel.root.querySelector('.error')?.textContent).toBe('Nope');
    expect(address.value).toBe('bad');
  });
  it('clears an old problem on reopening', () => {
    const { panel } = setup({ add: () => 'Nope' });
    panel.open();
    submit(panel);
    panel.close();
    panel.open();
    expect(panel.root.querySelector('.error')?.textContent).toBe('');
  });
  it('closes on Escape, reporting it once', () => {
    const { panel, callbacks } = setup();
    panel.open();
    panel.root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    panel.close();
    expect(panel.isOpen).toBe(false);
    expect(callbacks.closed).toHaveBeenCalledOnce();
  });
  it('offers moving to a site', () => {
    const { panel, callbacks } = setup({ list: () => [site('a')] });
    panel.open();
    click(panel, 'li .move-to');
    expect(callbacks.moveTo).toHaveBeenCalledWith(site('a').url);
  });
  it('has no link to the search podium', () => {
    const { panel } = setup();
    panel.open();
    expect(panel.root.textContent).not.toContain('podium');
  });
  it('has Manage and Close at the top, ahead of the list', () => {
    const { panel } = setup({ list: () => [site('a')] });
    panel.open();
    const head = panel.root.querySelector('.panel-head')!;
    expect(panel.root.firstElementChild).toBe(head);
    expect(head.querySelector('.manage')).not.toBeNull();
    expect(head.querySelector('.close-panel')).not.toBeNull();
  });
  describe('pressing outside', () => {
    const press = (target: EventTarget) => target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    const afterOpening = () => new Promise((resolve) => setTimeout(resolve));

    it('closes it', async () => {
      const { panel, callbacks } = setup();
      panel.open();
      await afterOpening();
      press(document.body);
      expect(panel.isOpen).toBe(false);
      expect(callbacks.closed).toHaveBeenCalledOnce();
    });
    it('but not pressing inside', async () => {
      const { panel } = setup({ list: () => [site('a')] });
      panel.open();
      await afterOpening();
      press(panel.root.querySelector('li') as Element);
      expect(panel.isOpen).toBe(true);
    });
    it('and not the very press that opened it', () => {
      const { panel } = setup();
      panel.open();
      press(document.body);
      expect(panel.isOpen).toBe(true);
    });
  });
  describe('links to ignore', () => {
    const rule = { fragment: 'Talk:', site: 'wikipedia.org' };
    const managing = (overrides: Partial<BookmarkPanelCallbacks> = {}) => {
      const parts = setup({ ignoreRules: () => [rule], ...overrides });
      parts.panel.open();
      manage(parts.panel);
      const fragment = document.getElementById('ignore-fragment') as HTMLInputElement;
      const scope = document.getElementById('ignore-site') as HTMLInputElement;
      return { ...parts, fragment, scope };
    };
    it('are only shown when managing', () => {
      const { panel } = setup();
      panel.open();
      expect((panel.root.querySelector('.ignore') as HTMLElement).hidden).toBe(true);
    });
    it('lists the rules, saying where each applies', () => {
      const { panel } = managing({ ignoreRules: () => [rule, { fragment: 'print=', site: null }] });
      const text = panel.root.querySelector('.ignore-list')?.textContent;
      expect(text).toContain('Talk:');
      expect(text).toContain('wikipedia.org');
      expect(text).toContain('All sites');
    });
    it('adds one, on the button or with Enter, without adding a cabin', () => {
      const { panel, callbacks, fragment, scope } = managing();
      fragment.value = 'File:';
      scope.value = 'wikipedia.org';
      click(panel, '.add-ignore');
      expect(callbacks.addIgnoreRule).toHaveBeenCalledWith('File:', 'wikipedia.org');
      expect(fragment.value).toBe('');
      fragment.value = 'Help:';
      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      fragment.dispatchEvent(enter);
      expect(enter.defaultPrevented).toBe(true);
      expect(callbacks.addIgnoreRule).toHaveBeenCalledTimes(2);
      expect(callbacks.add).not.toHaveBeenCalled();
    });
    it('shows a problem, keeping what was typed', () => {
      const { panel, fragment } = managing({ addIgnoreRule: () => 'Nope' });
      fragment.value = 'x';
      click(panel, '.add-ignore');
      expect(panel.root.querySelector('.ignore .error')?.textContent).toBe('Nope');
      expect(fragment.value).toBe('x');
    });
    it('removes one', () => {
      const { panel, callbacks } = managing();
      click(panel, '.remove-ignore');
      expect(callbacks.removeIgnoreRule).toHaveBeenCalledWith(rule);
    });
  });
  it('reorders, with the ends unable to go further', () => {
    const { panel, callbacks } = setup({ list: () => [site('a'), site('b')] });
    panel.open();
    manage(panel);
    const [first, second] = panel.root.querySelectorAll('li');
    expect((first.querySelector('.up') as HTMLButtonElement).disabled).toBe(true);
    expect((second.querySelector('.down') as HTMLButtonElement).disabled).toBe(true);
    (first.querySelector('.down') as HTMLButtonElement).click();
    expect(callbacks.reorder).toHaveBeenCalledWith(site('a').url, 1);
  });

  describe('editing a row', () => {
    const editing = (overrides: Partial<BookmarkPanelCallbacks> = {}) => {
      const parts = setup({ list: () => [site('a')], ...overrides });
      parts.panel.open();
      manage(parts.panel);
      click(parts.panel, 'li .edit');
      const name = parts.panel.root.querySelector('.edit-name') as HTMLInputElement;
      const address = parts.panel.root.querySelector('.edit-address') as HTMLInputElement;
      return { ...parts, name, address };
    };

    it('starts from the current details', () => {
      const { name, address } = editing();
      expect(name.value).toBe('a');
      expect(address.value).toBe(site('a').url);
    });
    it('saves changes with the button', () => {
      const { panel, callbacks, name, address } = editing();
      name.value = 'New';
      address.value = 'new.test';
      click(panel, '.save');
      expect(callbacks.update).toHaveBeenCalledWith(site('a').url, 'new.test', 'New');
      expect(panel.root.querySelector('.edit-name')).toBeNull();
    });
    it('saves on Enter, without triggering the add form', () => {
      const { callbacks, name } = editing();
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      name.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(callbacks.update).toHaveBeenCalledOnce();
      expect(callbacks.add).not.toHaveBeenCalled();
    });
    it('shows a problem and stays in the row', () => {
      const { panel } = editing({ update: () => 'Nope' });
      click(panel, '.save');
      expect(panel.root.querySelector('li .error')?.textContent).toBe('Nope');
      expect(panel.root.querySelector('.edit-name')).not.toBeNull();
    });
    it('Escape cancels the edit without closing the panel', () => {
      const { panel, callbacks, name } = editing();
      name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(panel.isOpen).toBe(true);
      expect(panel.root.querySelector('.edit-name')).toBeNull();
      expect(callbacks.update).not.toHaveBeenCalled();
    });
    it('Cancel leaves it unchanged', () => {
      const { panel, callbacks } = editing();
      click(panel, '.cancel');
      expect(callbacks.update).not.toHaveBeenCalled();
      expect(panel.root.querySelector('.edit-name')).toBeNull();
    });
  });

  it('asks twice before resetting the list', () => {
    const { panel, callbacks } = setup();
    panel.open();
    manage(panel);
    click(panel, '.reset-list');
    expect(callbacks.reset).not.toHaveBeenCalled();
    expect(panel.root.querySelector('.reset-list')?.textContent).toBe('Really reset?');
    click(panel, '.reset-list');
    expect(callbacks.reset).toHaveBeenCalledOnce();
    expect(panel.root.querySelector('.reset-list')?.textContent).toBe('Reset list');
  });
  it('can clear the cache', () => {
    const { panel, callbacks } = setup();
    panel.open();
    manage(panel);
    click(panel, '.clear-cache');
    expect(callbacks.clearCache).toHaveBeenCalledOnce();
  });
  it('treats a site\'s name as text, never markup', () => {
    const { panel } = setup({ list: () => [{ url: 'https://x.test/', title: '<img src=x onerror=alert(1)>' }] });
    panel.open();
    expect(panel.root.querySelector('li img')).toBeNull();
    expect(panel.root.querySelector('li strong')?.textContent).toContain('<img');
  });
});
