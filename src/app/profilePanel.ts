/**
 * The Profile tab of the Settings panel, for whoever is signed in: their picture and email from
 * Google, the name friends see, Sign out, and, set apart, deleting the account.
 */
import { forgetPersonalData } from './accountState';
import { browserStorage } from './bookmarkStore';
import { SocialError, type SocialState } from './social';
import type { PanelDom } from './socialPanel';

export interface ProfileAccount {
  name: string;
  email: string;
  picture?: string;
}

export interface ProfileOptions {
  state: SocialState;
  account: ProfileAccount;
  signOut?(): void;
  /** The name was saved. */
  onNameChanged?(name: string): void;
  /** The account is gone. By default this browser's copies of your things are forgotten, and the app starts again at sign-in. */
  accountDeleted?(): void;
}

export const MAX_NAME_LENGTH = 60;

/** Why a name can't be used, or null if it can. */
export function nameProblem(raw: string): string | null {
  const name = raw.trim();
  if (!name) return 'Enter the name you’d like friends to see.';
  if ([...name].length > MAX_NAME_LENGTH) return `Your name should be at most ${MAX_NAME_LENGTH} characters.`;
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) return 'Your name should be on one line, with no special characters.';
  return null;
}

const messageOf = (err: unknown) => (err instanceof SocialError || err instanceof Error ? err.message : 'Something went wrong. Try again.');

export class ProfileSection {
  readonly root: HTMLElement;
  private readonly nameInput: HTMLInputElement;
  private readonly saveButton: HTMLButtonElement;
  private readonly nameError: HTMLParagraphElement;
  private readonly nameNotice: HTMLParagraphElement;
  private readonly confirmInput: HTMLInputElement;
  private readonly deleteButton: HTMLButtonElement;
  private readonly deleteError: HTMLParagraphElement;
  private readonly deleteNotice: HTMLParagraphElement;
  private saving = false;
  private deleting = false;

  constructor(
    d: PanelDom,
    private readonly options: ProfileOptions,
  ) {
    const { account } = options;
    this.root = d.el('section');
    this.root.className = 'profile-pane';

    const who = d.el('div');
    who.className = 'profile-who';
    if (account.picture) {
      const picture = d.el('img');
      picture.src = account.picture;
      // Their name is beside it.
      picture.alt = '';
      picture.width = 48;
      picture.height = 48;
      picture.referrerPolicy = 'no-referrer';
      picture.className = 'profile-picture';
      who.append(picture);
    }
    const email = d.el('p');
    email.className = 'profile-email';
    email.append(d.el('strong', 'Email: '), d.el('span', account.email));
    who.append(email);
    this.root.append(
      d.el('h3', 'Your profile'),
      who,
      d.hint('This is the Google account you sign in with, so it can’t be changed here.', 'email-note'),
    );

    // The name friends see.
    this.nameInput = d.input('Your name');
    this.nameInput.className = 'profile-name';
    this.nameInput.value = account.name;
    this.nameInput.maxLength = MAX_NAME_LENGTH * 2;
    this.nameInput.autocomplete = 'name';
    this.saveButton = d.button('Save', () => void this.saveName(), 'save-name');
    this.nameError = d.error('name-error');
    this.nameNotice = d.notice('name-notice');
    this.root.append(
      d.enterRow(this.nameInput, 'Your name', () => void this.saveName(), this.saveButton),
      d.hint('Friends see this name, on their friends list, on your village’s sign, and in invitations you send.'),
      this.nameError,
      this.nameNotice,
    );
    this.nameInput.addEventListener('input', () => this.render());

    if (options.signOut) {
      const signOut = options.signOut;
      const row = d.el('p');
      row.className = 'profile-sign-out';
      row.append(d.button('Sign out', () => signOut(), 'sign-out'));
      this.root.append(row);
    }

    // Set apart, as it can't be undone.
    const danger = d.el('section');
    danger.className = 'danger-zone';
    danger.setAttribute('aria-labelledby', 'delete-account-heading');
    const heading = d.el('h3', 'Delete your account');
    heading.id = 'delete-account-heading';
    const what = d.el('p');
    what.className = 'delete-what';
    what.textContent =
      'This deletes everything kept with your account, for good: your bookmarks, your friends and invitations both ways, your feeds, your settings, ' +
      'and where you left off, with your history. Friends will no longer see you. Signing in again with Google starts a fresh, empty account.';
    this.confirmInput = d.input(account.email);
    this.confirmInput.className = 'delete-confirm';
    this.confirmInput.addEventListener('input', () => this.render());
    this.confirmInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (this.confirmed) void this.deleteAccount();
      }
    });
    const confirmLabel = d.labelled(`To confirm, type your email address (${account.email}):`, this.confirmInput);
    this.deleteButton = d.button('Delete my account', () => void this.deleteAccount(), 'danger delete-account');
    this.deleteError = d.error('delete-error');
    this.deleteNotice = d.notice('delete-notice');
    danger.append(heading, what, confirmLabel, this.deleteButton, this.deleteError, this.deleteNotice);
    this.root.append(danger);
    this.render();
  }

  /** The email address, or DELETE, has been typed. */
  private get confirmed(): boolean {
    const typed = this.confirmInput.value.trim();
    return typed === 'DELETE' || typed.toLowerCase() === this.options.account.email.toLowerCase();
  }

  private render(): void {
    this.saveButton.disabled = this.saving || this.nameInput.value.trim() === this.options.account.name;
    this.deleteButton.disabled = this.deleting || !this.confirmed;
  }

  /** Clears messages, as when the panel opens again. */
  opened(): void {
    for (const p of [this.nameError, this.nameNotice, this.deleteError, this.deleteNotice]) p.textContent = '';
    this.nameInput.value = this.options.account.name;
    this.confirmInput.value = '';
    this.render();
  }

  private async saveName(): Promise<void> {
    if (this.saving) return;
    this.nameError.textContent = '';
    this.nameNotice.textContent = '';
    const problem = nameProblem(this.nameInput.value);
    if (problem) {
      this.nameError.textContent = problem;
      return;
    }
    this.saving = true;
    this.render();
    try {
      const user = await this.options.state.updateProfile(this.nameInput.value);
      this.options.account.name = user.name;
      this.nameInput.value = user.name;
      this.nameNotice.textContent = 'Saved. Friends will see your new name.';
      this.options.onNameChanged?.(user.name);
    } catch (err) {
      this.nameError.textContent = messageOf(err);
    } finally {
      this.saving = false;
      this.render();
    }
  }

  private async deleteAccount(): Promise<void> {
    if (this.deleting || !this.confirmed) return;
    this.deleteError.textContent = '';
    this.deleting = true;
    this.render();
    try {
      await this.options.state.deleteAccount(this.confirmInput.value);
    } catch (err) {
      this.deleteError.textContent = `Your account wasn’t deleted: ${messageOf(err)}`;
      this.deleting = false;
      this.render();
      return;
    }
    this.deleteNotice.textContent = 'Your account has been deleted.';
    if (this.options.accountDeleted) this.options.accountDeleted();
    else {
      forgetPersonalData(browserStorage());
      location.assign('/app/');
    }
  }
}
