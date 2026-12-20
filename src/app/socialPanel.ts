/** The Friends, Feeds and Landscape sections of the Settings panel, built so they can be mounted in any panel. */
import type { Bookmark } from './bookmarks';
import { DEFAULT_TREE_DENSITY, isTreeDensity, SocialError, TREE_DENSITY_LABELS, type ShareMode, type SocialChange, type SocialState } from './social';
import { buildAvatarSettingsFieldset, type AvatarSettingsChangeResult, type AvatarSettingsFieldset } from './avatarSettings';
import type { AvatarId } from '../scene/avatars/catalog';

export interface EnvironmentChoice {
  name: string;
  label: string;
  /** A small picture of it, to choose by. */
  thumbnail?: string;
}

/** A way of standing a village's cabins. */
export interface LayoutChoice {
  name: string;
  label: string;
}

export interface SocialPanelOptions {
  state: SocialState;
  /** The landscapes to choose from, in order. */
  environments: readonly EnvironmentChoice[];
  /** The landscape the world stands in now, if the state doesn't know (as before any choice). */
  currentEnvironment?(): string;
  /** A landscape was chosen: called straight away, before it's saved. */
  onEnvironment(name: string): void;
  /** Feeds were added or removed. */
  onFeedsChanged?(): void;
  /** Someone became, or stopped being, a friend; including someone accepting while the panel was shut. */
  onFriendsChanged?(): void;
  /** The share mode changed, or a bookmark was shared or unshared. */
  onShareChanged?(): void;
  /** Where to sign in. Defaults to /auth/login. */
  signInUrl?: string;
  /** The bookmarks, to say how many of them are shared. */
  bookmarks?(): readonly Bookmark[];
  /** How the cabins can stand, and how they stand now. A choice is the app's to keep. */
  layouts?: readonly LayoutChoice[];
  currentLayout?(): string;
  onLayout?(name: string): void;
  /** Whether the line of keyboard help along the bottom of the view is shown, and showing or hiding it. */
  showHelp?(): boolean;
  onShowHelp?(shown: boolean): void;
  /**
   * The avatar actually in use, or null for first person. With onAvatar, the Display tab has a “Your avatar” fieldset.
   * Choices are incurred synchronously when a radio changes; the app builds the avatar, saves it and reports where it was kept.
   */
  currentAvatar?(): AvatarId | null;
  /** A startup avatar build failure to show in the fieldset until the next selection; normally pairs with currentAvatar() === null. */
  avatarStartupError?(): string | null;
  /** Applies a choice immediately and returns the effective selection, storage outcome, and any panel detail. */
  onAvatar?(choice: AvatarId | null): AvatarSettingsChangeResult;
  /**
   * How many trees, 0 (none) to 4 (dense), and a choice of it, once the slider settles. With
   * onTreeDensity, the Landscape tab has a slider for it; the choice is saved here, through the state.
   */
  currentTreeDensity?(): number;
  onTreeDensity?(level: number): void;
  currentDevelopmentEnabled?(): boolean;
  onDevelopmentEnabled?(enabled: boolean): void;
  currentAvatarViewOffset?(): { right: number; up: number; back: number };
  onAvatarViewOffset?(axis: 'right' | 'up' | 'back', value: number): void;
  currentAvatarScale?(): number;
  onAvatarScale?(value: number): void;
}

/** A slider settles this long after the last move before it's applied and saved. */
export const TREE_SETTLE_MS = 400;

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

const messageOf = (err: unknown) => (err instanceof SocialError || err instanceof Error ? err.message : 'Something went wrong. Try again.');

/** Builds elements for one document. */
export class PanelDom {
  constructor(readonly doc: Document) {}

  el<K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag);
    node.textContent = text;
    return node;
  }

  input(placeholder: string): HTMLInputElement {
    const input = this.el('input');
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    return input;
  }

  labelled(text: string, input: HTMLInputElement): HTMLLabelElement {
    const label = this.el('label', text);
    label.append(input);
    return label;
  }

  button(text: string, action: () => void, className = '', ariaLabel?: string): HTMLButtonElement {
    const button = this.el('button', text);
    button.type = 'button';
    button.className = `quiet ${className}`.trim();
    if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
    button.addEventListener('click', action);
    return button;
  }

  /** An error, read out as it appears. */
  error(className: string): HTMLParagraphElement {
    const p = this.el('p');
    p.className = `error ${className}`;
    p.setAttribute('role', 'alert');
    return p;
  }

  /** News that something worked, read out politely. */
  notice(className: string): HTMLParagraphElement {
    const p = this.el('p');
    p.className = `notice ${className}`;
    p.setAttribute('role', 'status');
    return p;
  }

  hint(text: string, className = ''): HTMLParagraphElement {
    const p = this.el('p', text);
    p.className = `hint ${className}`.trim();
    return p;
  }

  heading(text: string, className: string): HTMLHeadingElement {
    const h = this.el('h3', text);
    h.className = className;
    // So that focus has somewhere to go when the row it was on goes.
    h.tabIndex = -1;
    return h;
  }

  /** A row of text and a button, where Enter does the button's job rather than submit the form. */
  enterRow(input: HTMLInputElement, label: string, action: () => void, button: HTMLButtonElement): HTMLDivElement {
    const row = this.el('div');
    row.className = 'add-row';
    row.append(this.labelled(label, input), button);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        action();
      }
    });
    return row;
  }
}

/** Keeps Enter in any other field of a section (a radio, say) from adding a cabin. */
function swallowEnter(section: HTMLElement): void {
  section.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') event.preventDefault();
  });
}

function shortDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export class SocialSections {
  readonly friends: HTMLElement;
  readonly feeds: HTMLElement;
  readonly landscape: HTMLElement;
  readonly display: HTMLElement;
  private readonly state: SocialState;
  /** Actions waiting on the server, by key, whose buttons are disabled meanwhile. */
  private readonly busy = new Set<string>();
  private confirmingUnfriend: number | null = null;

  // Friends.
  private readonly inviteEmail: HTMLInputElement;
  private readonly inviteButton: HTMLButtonElement;
  private readonly inviteError: HTMLParagraphElement;
  private readonly inviteNotice: HTMLParagraphElement;
  private readonly friendsError: HTMLParagraphElement;
  private readonly friendsNotice: HTMLParagraphElement;
  private readonly receivedPart: HTMLElement;
  private readonly receivedList: HTMLUListElement;
  private readonly friendsHeading: HTMLHeadingElement;
  private readonly friendList: HTMLUListElement;
  private readonly sentPart: HTMLElement;
  private readonly sentList: HTMLUListElement;
  private readonly shareRadios: Record<ShareMode, HTMLInputElement>;
  private readonly shareHint: HTMLParagraphElement;
  private readonly shareError: HTMLParagraphElement;

  // Feeds.
  private readonly feedUrl: HTMLInputElement;
  private readonly feedButton: HTMLButtonElement;
  private readonly feedError: HTMLParagraphElement;
  private readonly feedNotice: HTMLParagraphElement;
  private readonly feedsHeading: HTMLHeadingElement;
  private readonly feedList: HTMLUListElement;

  // Landscape.
  private readonly environmentRadios: HTMLInputElement[] = [];
  private treeRange: HTMLInputElement | null = null;
  private treeValue: HTMLElement | null = null;
  private treeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly layoutRadios: HTMLInputElement[] = [];
  private helpToggle: HTMLInputElement | null = null;
  private readonly environmentError: HTMLParagraphElement;
  private readonly environmentNotice: HTMLParagraphElement;
  private avatarFieldset: AvatarSettingsFieldset | null = null;

  constructor(
    private readonly dom: PanelDom,
    private readonly options: SocialPanelOptions,
  ) {
    this.state = options.state;
    const d = dom;

    // Friends and sharing.
    this.friends = d.el('section');
    this.friends.className = 'friends-pane';
    this.inviteEmail = d.input('friend@example.com');
    this.inviteEmail.id = 'invite-email';
    this.inviteEmail.type = 'email';
    this.inviteEmail.spellcheck = false;
    this.inviteButton = d.button('Send invitation', () => void this.sendInvite(), 'send-invite');
    this.inviteButton.classList.remove('quiet');
    this.inviteError = d.error('invite-error');
    this.inviteNotice = d.notice('invite-notice');
    this.friendsError = d.error('friends-error');
    this.friendsNotice = d.notice('friends-notice');
    this.receivedList = d.el('ul');
    this.receivedList.className = 'received';
    this.receivedPart = d.el('div');
    this.receivedPart.append(d.heading('Invitations for you', 'received-heading'), this.receivedList);
    this.friendsHeading = d.heading('Friends', 'friends-heading');
    this.friendList = d.el('ul');
    this.friendList.className = 'friend-list';
    this.sentList = d.el('ul');
    this.sentList.className = 'sent';
    this.sentPart = d.el('div');
    this.sentPart.append(d.heading('Invitations you’ve sent', 'sent-heading'), this.sentList);

    const shareSet = d.el('fieldset');
    shareSet.className = 'share-mode';
    const legend = d.el('legend', 'What friends see');
    const radio = (mode: ShareMode, text: string): HTMLInputElement => {
      const input = d.el('input');
      input.type = 'radio';
      input.name = 'share-mode';
      input.value = mode;
      input.id = `share-${mode}`;
      input.addEventListener('change', () => {
        if (input.checked) void this.chooseShareMode(mode);
      });
      const label = d.el('label');
      label.className = 'choice';
      label.append(input, d.doc.createTextNode(text));
      shareSet.append(label);
      return input;
    };
    shareSet.append(legend);
    this.shareRadios = { all: radio('all', 'Share all my bookmarks'), chosen: radio('chosen', 'Share only the ones I choose') };
    this.shareHint = d.hint('', 'share-hint');
    this.shareError = d.error('share-error');

    if (this.state.signedIn) {
      this.friends.append(
        d.el('h3', 'Invite a friend'),
        d.enterRow(this.inviteEmail, 'Their email address', () => void this.sendInvite(), this.inviteButton),
        d.hint('They’ll get an email with a link. You’re friends once they open it, signed in with that address; it lasts 7 days.'),
        this.inviteError,
        this.inviteNotice,
        this.friendsError,
        this.friendsNotice,
        this.receivedPart,
        this.friendsHeading,
        this.friendList,
        this.sentPart,
        d.heading('Sharing', 'sharing-heading'),
        shareSet,
        this.shareHint,
        this.shareError,
      );
    } else {
      this.friends.append(...this.signedOutFriends());
    }
    swallowEnter(this.friends);

    // Feeds.
    this.feeds = d.el('section');
    this.feeds.className = 'feeds-pane';
    this.feedUrl = d.input('example.com/feed.xml');
    this.feedUrl.id = 'feed-url';
    this.feedUrl.setAttribute('inputmode', 'url');
    this.feedUrl.spellcheck = false;
    this.feedButton = d.button('Add feed', () => void this.addFeed(), 'add-feed');
    this.feedButton.classList.remove('quiet');
    this.feedError = d.error('feed-error');
    this.feedNotice = d.notice('feed-notice');
    this.feedsHeading = d.heading('Your feeds', 'feeds-heading');
    this.feedList = d.el('ul');
    this.feedList.className = 'feed-list';
    const where = this.state.signedIn
      ? 'Each feed’s latest posts stand as a cluster of cabins. Your feeds are kept with your account.'
      : `Each feed’s latest posts stand as a cluster of cabins. Your feeds are kept in this browser${this.state.accountsAvailable ? '; sign in to keep them with your account' : ''}.`;
    this.feeds.append(
      d.el('h3', 'Add a feed'),
      d.enterRow(this.feedUrl, 'RSS or Atom address', () => void this.addFeed(), this.feedButton),
      d.hint(where),
      this.feedError,
      this.feedNotice,
      this.feedsHeading,
      this.feedList,
    );
    swallowEnter(this.feeds);

    // Landscape.
    this.landscape = d.el('section');
    this.landscape.className = 'landscape-pane';
    this.display = d.el('section');
    this.display.className = 'display-pane';
    this.environmentError = d.error('environment-error');
    this.environmentNotice = d.notice('environment-notice');
    const envSet = d.el('fieldset');
    envSet.className = 'environments';
    envSet.append(d.el('legend', 'Where your cabins stand'));
    for (const environment of options.environments) {
      const input = d.el('input');
      input.type = 'radio';
      input.name = 'environment';
      input.value = environment.name;
      input.id = `environment-${environment.name}`;
      input.addEventListener('change', () => {
        if (input.checked) void this.chooseEnvironment(environment.name);
      });
      const label = d.el('label');
      label.className = environment.thumbnail ? 'choice with-thumbnail' : 'choice';
      if (environment.thumbnail) {
        const picture = d.el('img');
        picture.src = environment.thumbnail;
        // The words beside it say what it is.
        picture.alt = '';
        picture.width = 120;
        picture.height = 68;
        picture.className = 'thumbnail';
        label.append(input, picture, d.doc.createTextNode(environment.label));
      } else label.append(input, d.doc.createTextNode(environment.label));
      envSet.append(label);
      this.environmentRadios.push(input);
    }
    if (options.environments.length) this.landscape.append(envSet);
    else this.landscape.append(d.hint('There’s only the one landscape for now.', 'empty'));
    if (options.layouts?.length) {
      const layoutSet = d.el('fieldset');
      layoutSet.className = 'layouts';
      layoutSet.append(d.el('legend', 'How your cabins stand'));
      for (const layout of options.layouts) {
        const input = d.el('input');
        input.type = 'radio';
        input.name = 'layout';
        input.value = layout.name;
        input.id = `layout-${layout.name}`;
        input.addEventListener('change', () => {
          if (input.checked) options.onLayout?.(layout.name);
        });
        const label = d.el('label');
        label.className = 'choice';
        label.append(input, d.doc.createTextNode(layout.label));
        layoutSet.append(label);
        this.layoutRadios.push(input);
      }
      this.landscape.append(layoutSet);
    }
    if (options.onTreeDensity) this.landscape.append(this.treeControl(d));
    if (options.onDevelopmentEnabled) {
      const devSet = d.el('fieldset'); devSet.className = 'development-tools-setting'; devSet.append(d.el('legend', 'Development tools'));
      const label = d.el('label', 'Show original page and rendering decisions');
      const toggle = d.el('input'); toggle.type = 'checkbox'; toggle.checked = options.currentDevelopmentEnabled?.() ?? false;
      toggle.addEventListener('change', () => options.onDevelopmentEnabled?.(toggle.checked));
      label.prepend(toggle); devSet.append(label, d.hint('Adds the source and rendering-decision tools to the HUD.'));
      this.display.append(devSet);
    }
    if (options.onAvatarViewOffset) {
      const offsetSet = d.el('fieldset'); offsetSet.className = 'avatar-view-offset'; offsetSet.append(d.el('legend', 'Avatar position relative to the view'));
      const initial = options.currentAvatarViewOffset?.() ?? { right: 0, up: 1.9, back: 1.2 };
      const specs = [
        { axis: 'right' as const, label: 'Side offset', min: -1.5, max: 1.5, step: 0.05 },
        { axis: 'up' as const, label: 'Height', min: 1.2, max: 3, step: 0.05 },
        { axis: 'back' as const, label: 'Distance behind', min: 0.5, max: 5, step: 0.1 },
      ];
      for (const spec of specs) {
        const row = d.el('label', spec.label); row.className = 'avatar-view-offset-row';
        const range = d.el('input'); range.type = 'range'; range.min = String(spec.min); range.max = String(spec.max); range.step = String(spec.step); range.value = String(initial[spec.axis]);
        const output = d.el('output', `${Number(range.value).toFixed(2)} m`); output.htmlFor = range.id = `avatar-view-${spec.axis}`;
        range.addEventListener('input', () => { output.textContent = `${Number(range.value).toFixed(2)} m`; options.onAvatarViewOffset?.(spec.axis, Number(range.value)); });
        row.append(range, output); offsetSet.append(row);
      }
      this.display.append(offsetSet);
    }
    if (options.onAvatar && options.currentAvatar) {
      // Drive options and descriptions from the avatar catalog; SocialSections only supplies live state and the outcome.
      this.avatarFieldset = buildAvatarSettingsFieldset(d.doc, { current: () => options.currentAvatar!(), change: (choice) => options.onAvatar!(choice), signedIn: this.state.signedIn, startupError: options.avatarStartupError?.() ?? null });
      this.display.append(this.avatarFieldset.root);
    }
    if (options.onShowHelp) {
      const input = d.el('input');
      input.type = 'checkbox';
      input.id = 'show-help';
      input.addEventListener('change', () => options.onShowHelp?.(input.checked));
      const label = d.el('label');
      label.className = 'choice help-choice';
      label.append(input, d.doc.createTextNode('Show the keyboard help along the bottom'));
      this.helpToggle = input;
      this.display.append(label);
    }
    if (options.onAvatarScale) {
      const sizeSet = d.el('fieldset'); sizeSet.className = 'avatar-size-setting'; sizeSet.append(d.el('legend', 'Avatar size'));
      const row = d.el('label', 'Size'); row.className = 'avatar-size-row';
      const range = d.el('input'); range.type = 'range'; range.min = '0.3'; range.max = '1.6'; range.step = '0.05'; range.value = String(options.currentAvatarScale?.() ?? 0.75);
      const output = d.el('output', `${Math.round(Number(range.value) * 100)}%`);
      range.addEventListener('input', () => { output.textContent = `${Math.round(Number(range.value) * 100)}%`; options.onAvatarScale?.(Number(range.value)); });
      row.append(range, output); sizeSet.append(row); this.display.append(sizeSet);
    }
    this.landscape.append(
      d.hint(this.state.signedIn ? 'Your choice is kept with your account.' : 'Your choice is kept in this browser.'),
      this.environmentError,
      this.environmentNotice,
    );
    swallowEnter(this.landscape);
    swallowEnter(this.display);

    this.state.onChange((change) => this.changed(change));
    this.render();
  }

  private signedOutFriends(): HTMLElement[] {
    const d = this.dom;
    const parts: HTMLElement[] = [d.el('h3', 'Friends and sharing')];
    if (this.state.accountsAvailable) {
      parts.push(d.hint('Sign in to add friends by email and see each other’s bookmarks. Feeds and the landscape work without signing in.', 'signed-out'));
      const link = d.el('a', 'Sign in with Google');
      link.className = 'signin-link';
      link.href = this.options.signInUrl ?? '/auth/login';
      parts.push(link);
    } else {
      parts.push(d.hint('Friends and sharing need accounts, which this server doesn’t have set up. Feeds and the landscape still work.', 'signed-out'));
    }
    return parts;
  }

  /** The panel has opened: someone may have accepted an invitation meanwhile. */
  opened(): void {
    for (const p of [this.inviteError, this.inviteNotice, this.friendsError, this.friendsNotice, this.shareError, this.feedError, this.feedNotice, this.environmentError, this.environmentNotice]) {
      p.textContent = '';
    }
    this.confirmingUnfriend = null;
    this.render();
    this.poll();
  }

  /** Asks the server about friends again, quietly. */
  poll(): void {
    if (this.state.signedIn) void this.state.refreshFriends().catch(() => {});
  }

  private changed(change: SocialChange): void {
    if (change === 'feeds') this.options.onFeedsChanged?.();
    if (change === 'friends') this.options.onFriendsChanged?.();
    if (change === 'shareMode') this.options.onShareChanged?.();
    this.render();
  }

  render(): void {
    if (this.state.signedIn) this.renderFriends();
    this.renderFeeds();
    this.renderEnvironment();
  }

  /** Runs an action with its buttons disabled meanwhile. */
  private async run<T>(key: string, action: () => Promise<T>): Promise<T> {
    this.busy.add(key);
    this.render();
    try {
      return await action();
    } finally {
      this.busy.delete(key);
      this.render();
    }
  }

  private actionButton(key: string, text: string, action: () => void, className: string, ariaLabel: string): HTMLButtonElement {
    const button = this.dom.button(text, action, className, ariaLabel);
    button.disabled = this.busy.has(key);
    return button;
  }

  // Friends.

  private async sendInvite(): Promise<void> {
    if (this.busy.has('invite')) return;
    const email = this.inviteEmail.value.trim();
    this.inviteError.textContent = '';
    this.inviteNotice.textContent = '';
    if (!EMAIL.test(email)) {
      this.inviteError.textContent = email ? 'That doesn’t look like an email address.' : 'Enter your friend’s email address.';
      this.inviteEmail.focus();
      return;
    }
    await this.invite(email, 'invite', this.inviteError, this.inviteNotice, () => {
      this.inviteEmail.value = '';
    });
    this.inviteEmail.focus();
  }

  private async invite(email: string, key: string, error: HTMLElement, notice: HTMLElement, done = () => {}): Promise<void> {
    try {
      const { resent } = await this.run(key, () => this.state.invite(email));
      done();
      notice.textContent = resent
        ? `Sent ${email} a new link; the old one no longer works.`
        : `Invitation sent to ${email}. You’ll be friends once they confirm it from the email.`;
    } catch (err) {
      error.textContent = messageOf(err);
    }
  }

  private renderFriends(): void {
    const d = this.dom;
    const { friends, sent, received } = this.state;
    const inviting = this.busy.has('invite');
    this.inviteButton.disabled = inviting;
    this.inviteButton.textContent = inviting ? 'Sending…' : 'Send invitation';
    this.inviteEmail.disabled = inviting;

    this.receivedPart.hidden = !received.length;
    this.receivedList.replaceChildren(
      ...received.map((invite) => {
        const item = d.el('li');
        const text = d.el('div');
        text.className = 'site';
        text.append(d.el('strong', invite.fromName), d.el('small', `${invite.fromEmail} would like to be friends`));
        const key = `received:${invite.id}`;
        const accept = this.actionButton(key, 'Accept', () => void this.answer(invite.id, true, invite.fromName), 'accept-invite', `Accept ${invite.fromName}’s invitation`);
        accept.classList.remove('quiet');
        item.append(text, accept, this.actionButton(key, 'Decline', () => void this.answer(invite.id, false, invite.fromName), 'decline-invite', `Decline ${invite.fromName}’s invitation`));
        return item;
      }),
    );

    if (!friends.length) {
      const empty = d.el('li', 'No friends yet. Invite someone by email above, and once they confirm, their shared bookmarks stand in your landscape.');
      empty.className = 'empty';
      this.friendList.replaceChildren(empty);
    } else {
      this.friendList.replaceChildren(
        ...friends.map((friend) => {
          const item = d.el('li');
          const key = `friend:${friend.id}`;
          if (this.confirmingUnfriend === friend.id) {
            item.className = 'confirming';
            const question = d.el('div', `Stop being friends with ${friend.name}?`);
            question.className = 'site';
            const keep = () => {
              this.confirmingUnfriend = null;
              this.render();
              this.friendList.querySelector<HTMLButtonElement>(`[data-friend="${friend.id}"]`)?.focus();
            };
            const cancel = d.button('Cancel', keep, 'keep-friend', `Stay friends with ${friend.name}`);
            item.append(question, cancel, this.actionButton(key, 'Yes, remove', () => void this.unfriend(friend.id, friend.name), 'confirm-unfriend', `Yes, stop being friends with ${friend.name}`));
            item.addEventListener('keydown', (event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                keep();
              }
            });
            return item;
          }
          const text = d.el('div');
          text.className = 'site';
          text.append(d.el('strong', friend.name), d.el('small', friend.email));
          const remove = d.button('Remove', () => {
            this.confirmingUnfriend = friend.id;
            this.render();
            this.friendList.querySelector<HTMLButtonElement>('.keep-friend')?.focus();
          }, 'unfriend', `Stop being friends with ${friend.name}`);
          remove.dataset.friend = String(friend.id);
          item.append(text, remove);
          return item;
        }),
      );
    }

    this.sentPart.hidden = !sent.length;
    this.sentList.replaceChildren(
      ...sent.map((invite) => {
        const item = d.el('li');
        const text = d.el('div');
        text.className = 'site';
        const when = shortDate(invite.createdAt);
        text.append(d.el('strong', invite.email), d.el('small', when ? `Waiting for them to confirm · sent ${when}` : 'Waiting for them to confirm'));
        const key = `sent:${invite.id}`;
        item.append(
          text,
          this.actionButton(key, 'Send again', () => void this.invite(invite.email, key, this.friendsError, this.friendsNotice), 'resend-invite', `Send ${invite.email} the invitation again`),
          this.actionButton(key, 'Cancel', () => void this.cancel(invite.id, invite.email), 'cancel-invite', `Cancel the invitation to ${invite.email}`),
        );
        return item;
      }),
    );

    const mode = this.state.settings.shareMode;
    this.shareRadios.all.checked = mode === 'all';
    this.shareRadios.chosen.checked = mode === 'chosen';
    this.shareRadios.all.disabled = this.shareRadios.chosen.disabled = this.busy.has('share');
    const all = this.options.bookmarks?.() ?? [];
    const shared = all.filter((bookmark) => bookmark.shared).length;
    this.shareHint.textContent =
      mode === 'all'
        ? 'Friends see every bookmark, including ones you add later.'
        : `Friends see only the bookmarks you mark Shared in the Bookmarks panel: ${shared} of ${all.length} so far.`;
  }

  private clearFriendMessages(): void {
    this.friendsError.textContent = '';
    this.friendsNotice.textContent = '';
  }

  private async answer(id: number, accept: boolean, name: string): Promise<void> {
    this.clearFriendMessages();
    try {
      if (accept) {
        await this.run(`received:${id}`, () => this.state.acceptInvite(id));
        this.friendsNotice.textContent = `You and ${name} are now friends.`;
      } else {
        await this.run(`received:${id}`, () => this.state.declineInvite(id));
        this.friendsNotice.textContent = `Declined ${name}’s invitation.`;
      }
      this.friendsHeading.focus();
    } catch (err) {
      this.friendsError.textContent = messageOf(err);
    }
  }

  private async cancel(id: number, email: string): Promise<void> {
    this.clearFriendMessages();
    try {
      await this.run(`sent:${id}`, () => this.state.cancelInvite(id));
      this.friendsNotice.textContent = `Cancelled the invitation to ${email}.`;
      this.friendsHeading.focus();
    } catch (err) {
      this.friendsError.textContent = messageOf(err);
    }
  }

  private async unfriend(id: number, name: string): Promise<void> {
    this.clearFriendMessages();
    try {
      await this.run(`friend:${id}`, () => this.state.unfriend(id));
      this.confirmingUnfriend = null;
      this.render();
      this.friendsNotice.textContent = `You and ${name} are no longer friends.`;
      this.friendsHeading.focus();
    } catch (err) {
      this.friendsError.textContent = messageOf(err);
    }
  }

  private async chooseShareMode(mode: ShareMode): Promise<void> {
    this.shareError.textContent = '';
    try {
      await this.run('share', () => this.state.setShareMode(mode));
    } catch (err) {
      this.shareError.textContent = `That couldn’t be saved: ${messageOf(err)}`;
    }
  }

  // Feeds.

  private async addFeed(): Promise<void> {
    if (this.busy.has('feed')) return;
    this.feedError.textContent = '';
    this.feedNotice.textContent = '';
    if (!this.feedUrl.value.trim()) {
      this.feedError.textContent = 'Enter the address of an RSS or Atom feed.';
      this.feedUrl.focus();
      return;
    }
    try {
      const feed = await this.run('feed', () => this.state.addFeed(this.feedUrl.value));
      this.feedUrl.value = '';
      this.feedNotice.textContent = `Added ${feed.title}.`;
    } catch (err) {
      this.feedError.textContent = messageOf(err);
    }
    this.feedUrl.focus();
  }

  private renderFeeds(): void {
    const d = this.dom;
    const adding = this.busy.has('feed');
    this.feedButton.disabled = adding;
    this.feedButton.textContent = adding ? 'Adding…' : 'Add feed';
    this.feedUrl.disabled = adding;
    const { feeds } = this.state;
    if (!feeds.length) {
      const empty = d.el('li', 'No feeds yet. Add a blog’s or news site’s RSS or Atom address, and its latest posts appear as cabins.');
      empty.className = 'empty';
      this.feedList.replaceChildren(empty);
      return;
    }
    this.feedList.replaceChildren(
      ...feeds.map((feed) => {
        const item = d.el('li');
        const text = d.el('div');
        text.className = 'site';
        text.title = feed.url;
        text.append(d.el('strong', feed.title), d.el('small', feed.url));
        item.append(text, this.actionButton(`feed:${feed.id}`, 'Remove', () => void this.removeFeed(feed.id, feed.title), 'remove-feed', `Remove the feed ${feed.title}`));
        return item;
      }),
    );
  }

  private async removeFeed(id: string, title: string): Promise<void> {
    this.feedError.textContent = '';
    this.feedNotice.textContent = '';
    try {
      await this.run(`feed:${id}`, () => this.state.removeFeed(id));
      this.feedNotice.textContent = `Removed ${title}.`;
      this.feedsHeading.focus();
    } catch (err) {
      this.feedError.textContent = messageOf(err);
    }
  }

  // Landscape.

  private renderEnvironment(): void {
    const current = this.state.settings.environment ?? this.options.currentEnvironment?.() ?? this.options.environments[0]?.name;
    for (const radio of this.environmentRadios) radio.checked = radio.value === current;
    const layout = this.options.currentLayout?.();
    for (const radio of this.layoutRadios) radio.checked = radio.value === layout;
    if (this.helpToggle) this.helpToggle.checked = this.options.showHelp?.() ?? true;
    this.avatarFieldset?.render();
    // Not while a drag is settling, or it would jump back under the pointer.
    if (this.treeRange && !this.treeTimer) {
      const level = this.state.settings.treeDensity ?? this.options.currentTreeDensity?.();
      this.showTrees(isTreeDensity(level) ? level : DEFAULT_TREE_DENSITY);
    }
  }

  /** A slider from no trees to dense, saying the level in words. */
  private treeControl(d: PanelDom): HTMLElement {
    const wrap = d.el('div');
    wrap.className = 'trees';
    const range = d.el('input');
    range.type = 'range';
    range.id = 'tree-density';
    range.min = '0';
    range.max = String(TREE_DENSITY_LABELS.length - 1);
    range.step = '1';
    const label = d.el('label', 'Trees');
    label.htmlFor = range.id;
    const value = d.el('output');
    value.className = 'tree-density-value';
    value.htmlFor.add(range.id);
    range.addEventListener('input', () => {
      this.showTrees(Number(range.value));
      // Applied and saved once it settles, not at every step of a drag.
      if (this.treeTimer) clearTimeout(this.treeTimer);
      this.treeTimer = setTimeout(() => void this.chooseTrees(), TREE_SETTLE_MS);
    });
    // Let go of: no need to wait.
    range.addEventListener('change', () => {
      if (this.treeTimer) void this.chooseTrees();
    });
    wrap.append(label, range, value);
    this.treeRange = range;
    this.treeValue = value;
    return wrap;
  }

  private showTrees(level: number): void {
    if (!this.treeRange || !this.treeValue) return;
    const text = TREE_DENSITY_LABELS[level] ?? TREE_DENSITY_LABELS[DEFAULT_TREE_DENSITY];
    this.treeRange.value = String(level);
    this.treeRange.setAttribute('aria-valuetext', text);
    this.treeValue.textContent = text;
  }

  private async chooseTrees(): Promise<void> {
    if (this.treeTimer) clearTimeout(this.treeTimer);
    this.treeTimer = null;
    if (!this.treeRange) return;
    const level = Number(this.treeRange.value);
    if (!isTreeDensity(level)) return;
    this.environmentError.textContent = '';
    this.environmentNotice.textContent = '';
    this.options.onTreeDensity?.(level);
    try {
      const kept = await this.state.setTreeDensity(level);
      if (!kept) this.environmentNotice.textContent = 'This browser won’t keep it, so it lasts only this visit.';
    } catch (err) {
      this.environmentError.textContent = `Your trees changed, but couldn’t be saved: ${messageOf(err)}`;
    }
  }

  private async chooseEnvironment(name: string): Promise<void> {
    this.environmentError.textContent = '';
    this.environmentNotice.textContent = '';
    this.options.onEnvironment(name);
    try {
      const kept = await this.state.setEnvironment(name);
      if (!kept) this.environmentNotice.textContent = 'This browser won’t keep it, so it lasts only this visit.';
    } catch (err) {
      this.environmentError.textContent = `Your landscape changed, but couldn’t be saved: ${messageOf(err)}`;
    }
  }
}
