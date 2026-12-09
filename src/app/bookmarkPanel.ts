/** The bookmark editor. A page element, because typing needs real text fields. */
import type { IgnoreRule } from '../site/ignoreRules';
import type { Bookmark } from './bookmarks';
import type { ShareMode } from './social';

export interface BookmarkPanelCallbacks {
  list(): readonly Bookmark[];
  /** These two try a change, returning a message for the person or null on success. */
  add(address: string, name: string): string | null;
  update(url: string, address: string, name: string): string | null;
  remove(url: string): void;
  reorder(url: string, delta: -1 | 1): void;
  /** Takes the person to a cabin. */
  moveTo(url: string): void;
  reset(): void;
  clearCache(): void;
  ignoreRules(): readonly IgnoreRule[];
  /** Tries to add a rule, with a blank site meaning all sites. Returns a message, or null on success. */
  addIgnoreRule(fragment: string, site: string): string | null;
  removeIgnoreRule(rule: IgnoreRule): void;
  closed(): void;
  /** Whether a site turns HyperSpace away, so that it has no cabin. */
  refused?(url: string): boolean;
  /** Marks a bookmark shared with friends or not, through the store so that it's saved with the list. */
  setShared?(url: string, shared: boolean): void;
  /**
   * What friends see: null when signed out (or without friends at all). Each bookmark has a
   * Share pill only while it's 'chosen' and setShared is given. Read each time the list is drawn,
   * so call refresh() when it changes.
   */
  shareMode?(): ShareMode | null;
}

export class BookmarkPanel {
  readonly root: HTMLFormElement;
  private readonly address: HTMLInputElement;
  private readonly name: HTMLInputElement;
  private readonly error: HTMLElement;
  private readonly list: HTMLUListElement;
  private editing: string | null = null;
  /** True during the press that opened it, which reaches the document after opening it. */
  private justOpened = false;
  /** The site being asked about, before it's removed. */
  private confirmingRemoval: string | null = null;
  /** Until asked for, this is just a list of places to go. */
  private managing = false;
  private readonly manageOnly: HTMLElement[];
  private readonly manageButton: HTMLButtonElement;
  private readonly ignoreFragment: HTMLInputElement;
  private readonly ignoreSite: HTMLInputElement;
  private readonly ignoreError: HTMLElement;
  private readonly ignoreList: HTMLUListElement;
  private readonly shareHint: HTMLElement;

  constructor(
    parent: HTMLElement,
    private readonly callbacks: BookmarkPanelCallbacks,
    private readonly doc: Document = document,
  ) {
    this.root = this.el('form');
    this.root.id = 'bookmarks';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Bookmarks');

    this.address = this.input('example.com');
    this.address.id = 'add-site-address';
    this.address.setAttribute('inputmode', 'url');
    this.address.spellcheck = false;
    this.name = this.input('Optional');
    this.name.id = 'add-site-name';

    this.error = this.el('p');
    this.error.className = 'error add-error';
    this.error.setAttribute('role', 'alert');
    this.list = this.el('ul');
    this.list.className = 'sites';

    const addButton = this.el('button', 'Add cabin');
    addButton.type = 'submit';
    addButton.id = 'add-site-submit';
    const fields = this.el('div');
    fields.className = 'add-row';
    fields.append(this.labelled('Address', this.address), this.labelled('Name', this.name), addButton);

    const refresh = this.button('Refresh titles and logos', () => this.callbacks.clearCache(), 'clear-cache');
    const reset = this.button('Reset list', () => this.confirmReset(), 'reset-list');
    this.manageButton = this.button('Manage', () => this.setManaging(!this.managing), 'manage');

    // Stays in view as the list scrolls.
    const head = this.el('div');
    head.className = 'panel-head';
    const actions = this.el('div');
    actions.className = 'actions';
    actions.append(this.manageButton, this.button('Close', () => this.close(), 'close-panel'));
    head.append(this.el('h2', 'Bookmarks'), actions);

    const hint = this.el('p', 'The higher in the list, the nearer the start a cabin stands.');
    hint.className = 'hint';

    // Addresses that shouldn't become doors or links.
    this.ignoreFragment = this.input('Talk:');
    this.ignoreFragment.id = 'ignore-fragment';
    this.ignoreFragment.spellcheck = false;
    this.ignoreSite = this.input('All sites, or wikipedia.org');
    this.ignoreSite.id = 'ignore-site';
    this.ignoreSite.spellcheck = false;
    const addRule = this.button('Ignore', () => this.submitIgnore(), 'add-ignore');
    const ignoreFields = this.el('div');
    ignoreFields.className = 'add-row';
    ignoreFields.append(this.labelled('Address contains', this.ignoreFragment), this.labelled('On', this.ignoreSite), addRule);
    ignoreFields.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        // Otherwise Enter would add a cabin.
        event.preventDefault();
        this.submitIgnore();
      }
    });
    this.ignoreError = this.el('p');
    this.ignoreError.className = 'error';
    this.ignoreError.setAttribute('role', 'alert');
    this.ignoreList = this.el('ul');
    this.ignoreList.className = 'ignore-list';
    const ignoreSection = this.el('section');
    ignoreSection.className = 'ignore';
    ignoreSection.append(this.el('h3', 'Links to ignore'), ignoreFields, this.ignoreError, this.ignoreList);

    const tools = this.el('div');
    tools.className = 'actions';
    tools.append(refresh, reset);
    this.manageOnly = [fields, hint, ignoreSection, tools];

    this.shareHint = this.el('p', 'Mark the bookmarks friends may see with the Share button beside each.');
    this.shareHint.className = 'hint share-list-hint';

    this.root.tabIndex = -1;
    this.root.append(head, fields, this.error, hint, this.shareHint, this.list, ignoreSection, tools);
    this.root.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submit();
    });
    this.root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.close();
    });
    parent.append(this.root);
    // A press anywhere else dismisses it.
    doc.addEventListener('mousedown', (event) => {
      if (this.justOpened || !this.isOpen || this.root.contains(event.target as Node)) return;
      this.close();
    });
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag);
    node.textContent = text;
    return node;
  }

  private input(placeholder: string): HTMLInputElement {
    const input = this.el('input');
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    return input;
  }

  private labelled(text: string, input: HTMLInputElement): HTMLLabelElement {
    const label = this.el('label', text);
    label.append(input);
    return label;
  }

  private button(text: string, action: () => void, className = '', ariaLabel?: string): HTMLButtonElement {
    const button = this.el('button', text);
    button.type = 'button';
    button.className = `quiet ${className}`.trim();
    if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
    button.addEventListener('click', action);
    return button;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Draws the list again, as when something about a site has changed. */
  refresh(): void {
    // A row being edited would be drawn afresh, losing what's been typed into it. Finishing the
    // edit draws the list again anyway.
    if (this.editing === null) this.renderList();
  }

  open(): void {
    this.root.hidden = false;
    this.justOpened = true;
    setTimeout(() => {
      this.justOpened = false;
    });
    this.error.textContent = '';
    this.editing = null;
    this.confirmingRemoval = null;
    this.setManaging(false);
    this.root.focus();
  }

  private setManaging(on: boolean): void {
    this.managing = on;
    this.editing = null;
    this.confirmingRemoval = null;
    this.disarmReset();
    this.manageButton.textContent = on ? 'Done' : 'Manage';
    this.manageOnly.forEach((part) => {
      part.hidden = !on;
    });
    this.renderList();
    this.renderIgnoreRules();
    if (on) this.address.focus();
  }

  private submitIgnore(): void {
    const problem = this.callbacks.addIgnoreRule(this.ignoreFragment.value, this.ignoreSite.value);
    this.ignoreError.textContent = problem ?? '';
    if (problem) return;
    this.ignoreFragment.value = '';
    this.renderIgnoreRules();
    this.ignoreFragment.focus();
  }

  private renderIgnoreRules(): void {
    this.ignoreList.replaceChildren(...this.callbacks.ignoreRules().map((rule) => {
      const item = this.el('li');
      const text = this.el('div');
      text.className = 'site';
      text.append(this.el('strong', rule.fragment), this.el('small', rule.site ?? 'All sites'));
      item.append(text, this.button('Stop ignoring', () => {
        this.callbacks.removeIgnoreRule(rule);
        this.renderIgnoreRules();
      }, 'remove-ignore', `Stop ignoring ${rule.fragment} on ${rule.site ?? 'all sites'}`));
      return item;
    }));
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.callbacks.closed();
  }

  private submit(): void {
    const problem = this.callbacks.add(this.address.value, this.name.value);
    this.error.textContent = problem ?? '';
    if (problem) {
      this.address.focus();
      return;
    }
    this.address.value = '';
    this.name.value = '';
    this.close();
  }

  private confirmReset(): void {
    const button = this.root.querySelector<HTMLButtonElement>('.reset-list');
    // Throwing away every edit is worth a second press.
    if (button && button.dataset.armed !== '1') {
      button.dataset.armed = '1';
      button.textContent = 'Really reset?';
      return;
    }
    this.disarmReset();
    this.callbacks.reset();
    this.editing = null;
    this.renderList();
  }

  /** A first press of Reset that wasn't followed up doesn't stay waiting for a second. */
  private disarmReset(): void {
    const button = this.root.querySelector<HTMLButtonElement>('.reset-list');
    if (!button) return;
    delete button.dataset.armed;
    button.textContent = 'Reset list';
  }

  /** Each bookmark has a share button when only chosen ones are shared. */
  private get choosingShared(): boolean {
    return !!this.callbacks.setShared && this.callbacks.shareMode?.() === 'chosen';
  }

  private renderList(): void {
    this.shareHint.hidden = !this.choosingShared;
    this.list.replaceChildren(...this.callbacks.list().map((bookmark, index, all) => {
      if (bookmark.url === this.editing) return this.editRow(bookmark);
      if (bookmark.url === this.confirmingRemoval) return this.removalRow(bookmark);
      return this.row(bookmark, index, all.length);
    }));
  }

  private row(bookmark: Bookmark, index: number, count: number): HTMLLIElement {
    const item = this.el('li');
    const text = this.el('div');
    text.className = 'site';
    const refused = !!this.callbacks.refused?.(bookmark.url);
    const title = this.el('strong', refused ? `${bookmark.title} *` : bookmark.title);
    const url = this.el('small', bookmark.url);
    text.title = bookmark.url;
    text.append(title, url);
    if (refused) {
      const note = this.el('small', '* This site turns HyperSpace away (403 Forbidden), so it has no cabin. It will be tried again tomorrow.');
      note.className = 'refused-note';
      text.append(note);
    }
    const rerender = (action: () => void) => () => {
      action();
      this.renderList();
    };
    const moveTo = this.button('Move to', () => this.callbacks.moveTo(bookmark.url), 'move-to', `Move to ${bookmark.title}`);
    // There's no cabin to go to.
    moveTo.disabled = refused;
    item.append(text);
    if (this.choosingShared) item.append(this.shareToggle(bookmark));
    item.append(moveTo);
    if (this.managing) {
      const up = this.button('↑', rerender(() => this.callbacks.reorder(bookmark.url, -1)), 'up', `Move ${bookmark.title} up, nearer the start`);
      up.disabled = index === 0;
      const down = this.button('↓', rerender(() => this.callbacks.reorder(bookmark.url, 1)), 'down', `Move ${bookmark.title} down, further from the start`);
      down.disabled = index === count - 1;
      item.append(
        this.button('Edit', rerender(() => {
          this.editing = bookmark.url;
          this.confirmingRemoval = null;
        }), 'edit', `Edit ${bookmark.title}`),
        up,
        down,
        this.button('Remove', rerender(() => {
          this.confirmingRemoval = bookmark.url;
          this.editing = null;
        }), 'remove', `Remove ${bookmark.title}`),
      );
    }
    return item;
  }

  /** A pill that's pressed while the bookmark is shared. */
  private shareToggle(bookmark: Bookmark): HTMLButtonElement {
    const shared = !!bookmark.shared;
    const toggle = this.button(shared ? 'Shared' : 'Share', () => {
      this.callbacks.setShared?.(bookmark.url, !shared);
      this.renderList();
      // The row was drawn afresh, so focus goes to its new button.
      [...this.list.querySelectorAll<HTMLButtonElement>('.share-toggle')].find((button) => button.dataset.url === bookmark.url)?.focus();
    }, 'share-toggle', `Share ${bookmark.title} with friends`);
    toggle.dataset.url = bookmark.url;
    toggle.setAttribute('aria-pressed', String(shared));
    return toggle;
  }

  private removalRow(bookmark: Bookmark): HTMLLIElement {
    const item = this.el('li');
    item.className = 'confirming';
    const question = this.el('div', `Remove ${bookmark.title}?`);
    question.className = 'site';
    const keep = () => {
      this.confirmingRemoval = null;
      this.renderList();
    };
    item.append(
      question,
      this.button('Cancel', keep, 'keep', `Keep ${bookmark.title}`),
      this.button('Yes, remove', () => {
        this.callbacks.remove(bookmark.url);
        keep();
      }, 'confirm-remove', `Yes, remove ${bookmark.title}`),
    );
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        keep();
      }
    });
    return item;
  }

  private editRow(bookmark: Bookmark): HTMLLIElement {
    const item = this.el('li');
    item.className = 'editing';
    const name = this.input(bookmark.title);
    name.className = 'edit-name';
    name.value = bookmark.title;
    const address = this.input('example.com');
    address.className = 'edit-address';
    address.value = bookmark.url;
    address.spellcheck = false;
    const error = this.el('p');
    error.className = 'error';
    error.setAttribute('role', 'alert');
    const stopEditing = () => {
      this.editing = null;
      this.renderList();
    };
    const save = () => {
      const problem = this.callbacks.update(bookmark.url, address.value, name.value);
      error.textContent = problem ?? '';
      if (!problem) stopEditing();
    };
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        // Otherwise Enter would submit the add form around this row.
        event.preventDefault();
        save();
      } else if (event.key === 'Escape') {
        // Escape backs out of the edit, and doesn't also close the panel.
        event.stopPropagation();
        stopEditing();
      }
    });
    const buttons = this.el('div');
    buttons.className = 'actions';
    const saveButton = this.button('Save', save, 'save');
    saveButton.classList.remove('quiet');
    buttons.append(this.button('Cancel', stopEditing, 'cancel'), saveButton);
    item.append(this.labelled('Name', name), this.labelled('Address', address), error, buttons);
    return item;
  }
}
