/**
 * The Settings panel, opened from the cog at the bottom right of the HUD: the landscape, friends
 * and sharing, feeds, and, when signed in, your profile, each on a tab, with who's signed in above.
 */
import { ProfileSection } from './profilePanel';
import { PanelDom, SocialSections, type SocialPanelOptions } from './socialPanel';

export type { EnvironmentChoice, SocialPanelOptions } from './socialPanel';

export type SettingsTab = 'landscape' | 'display' | 'friends' | 'feeds' | 'profile';

export interface SettingsPanelOptions extends SocialPanelOptions {
  /** Who's signed in. With signOut, shows their name, and a Profile tab with Sign out and deleting the account. */
  account?: { name: string; email: string; picture?: string };
  signOut?(): void;
  /** The account has been deleted. By default, this browser's copies are forgotten and the app starts again. */
  accountDeleted?(): void;
  /** The panel has closed, by any means. */
  closed(): void;
}

const TABS: { tab: SettingsTab; label: string }[] = [
  { tab: 'landscape', label: 'Landscape' },
  { tab: 'display', label: 'Display' },
  { tab: 'friends', label: 'Friends' },
  { tab: 'feeds', label: 'Feeds' },
  { tab: 'profile', label: 'Profile' },
];

export class SettingsPanel {
  readonly root: HTMLDivElement;
  private readonly sections: SocialSections;
  private readonly profile: ProfileSection | null = null;
  private readonly tabButtons = new Map<SettingsTab, HTMLButtonElement>();
  private readonly panes = new Map<SettingsTab, HTMLElement>();
  private tab: SettingsTab = 'landscape';
  /** True during the press that opened it, which reaches the document after opening it. */
  private justOpened = false;

  constructor(
    parent: HTMLElement,
    private readonly options: SettingsPanelOptions,
    doc: Document = document,
  ) {
    const d = new PanelDom(doc);
    this.root = d.el('div');
    this.root.id = 'settings';
    this.root.hidden = true;
    this.root.tabIndex = -1;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'settings-title');

    // Stays in view as the panel scrolls.
    const head = d.el('div');
    head.className = 'panel-head';
    const title = d.el('h2', 'Settings');
    title.id = 'settings-title';
    const actions = d.el('div');
    actions.className = 'actions';
    actions.append(d.button('Close', () => this.close(), 'close-panel'));
    head.append(title, actions);
    this.root.append(head);

    const { account, signOut } = options;
    if (account && signOut && options.state.signedIn) {
      const who = d.el('p');
      who.className = 'account';
      const name = d.el('span', `Signed in as ${account.name}`);
      name.title = account.email;
      who.append(name);
      this.root.append(who);
      this.profile = new ProfileSection(d, {
        state: options.state,
        account: { ...account },
        signOut,
        onNameChanged: (changed) => {
          name.textContent = `Signed in as ${changed}`;
        },
        ...(options.accountDeleted ? { accountDeleted: options.accountDeleted } : {}),
      });
    }

    this.sections = new SocialSections(d, options);
    this.panes.set('landscape', this.sections.landscape);
    this.panes.set('display', this.sections.display);
    this.panes.set('friends', this.sections.friends);
    this.panes.set('feeds', this.sections.feeds);
    if (this.profile) this.panes.set('profile', this.profile.root);
    this.root.append(this.tabList(d), ...this.panes.values());
    this.selectTab('landscape', false);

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

  /** The tabs, which arrow keys move between, as for any tab list. */
  private tabList(d: PanelDom): HTMLElement {
    const bar = d.el('div');
    bar.className = 'tabs';
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'Settings sections');
    for (const { tab, label } of this.tabs) {
      const button = d.button(label, () => this.showTab(tab), `tab tab-${tab}`);
      button.id = `settings-tab-${tab}`;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', `settings-pane-${tab}`);
      const pane = this.panes.get(tab)!;
      pane.id = `settings-pane-${tab}`;
      pane.setAttribute('role', 'tabpanel');
      pane.setAttribute('aria-labelledby', button.id);
      this.tabButtons.set(tab, button);
      bar.append(button);
    }
    bar.addEventListener('keydown', (event) => {
      const order = this.tabs.map(({ tab }) => tab);
      const at = order.indexOf(this.tab);
      const next =
        event.key === 'ArrowRight' ? order[(at + 1) % order.length]
        : event.key === 'ArrowLeft' ? order[(at + order.length - 1) % order.length]
        : event.key === 'Home' ? order[0]
        : event.key === 'End' ? order[order.length - 1]
        : null;
      if (!next) return;
      event.preventDefault();
      this.showTab(next);
    });
    return bar;
  }

  /** The tabs there are: Profile only for someone signed in. */
  private get tabs() {
    return TABS.filter(({ tab }) => this.panes.has(tab));
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** The tab on show. */
  get currentTab(): SettingsTab {
    return this.tab;
  }

  /** Shows a tab, moving focus to its button unless asked not to. */
  showTab(tab: SettingsTab, focus = true): void {
    this.selectTab(tab, focus);
    // Someone may have accepted an invitation since.
    if (tab === 'friends') this.sections.poll();
  }

  private selectTab(tab: SettingsTab, focus: boolean): void {
    this.tab = this.panes.has(tab) ? tab : 'landscape';
    tab = this.tab;
    for (const [name, button] of this.tabButtons) {
      const selected = name === tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      this.panes.get(name)!.hidden = !selected;
    }
    if (focus) this.tabButtons.get(tab)?.focus();
  }

  /** Opens on the tab it was last on, or the one asked for, with focus on that tab. */
  open(tab: SettingsTab = this.tab): void {
    this.root.hidden = false;
    this.justOpened = true;
    setTimeout(() => {
      this.justOpened = false;
    });
    // This asks about friends again, too.
    this.sections.opened();
    this.profile?.opened();
    this.selectTab(tab, true);
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.options.closed();
  }

  /** Draws the sections again, as when the bookmarks or their sharing have changed. */
  refresh(): void {
    this.sections.render();
  }
}
