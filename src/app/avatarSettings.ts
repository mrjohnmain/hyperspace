/**
 * The Landscape tab's “Your avatar” fieldset. This is DOM-only and deliberately takes its choices and
 * state through callbacks: SocialSections owns the Landscape tab, while App owns the live avatar, its storage and
 * persistence notice. The catalog is the single source of profession labels and descriptions; this module adds only the
 * “No avatar” option required to get the original first-person view back.
 *
 * The change is immediate and needs no Apply. With native radios, keyboard arrows, Tab, pointer and the panel's existing
 * Enter shield all behave as they do for the landscape and layout radios. Focus is never moved by re-render: the browser keeps a
 * radio focused on the radio the person is using, even when a failed build puts the previous choice back.
 */
import { AVATAR_CATALOG, HEADSET_AVATAR_NOTICE, isAvatarId, type AvatarId } from '../scene/avatars/catalog';

/** What App says after trying a choice immediately. `selection` is the effective avatar afterwards, not merely the requested one. */
export interface AvatarSettingsChangeResult {
  readonly ok: boolean;
  /** Effective selection: requested on success, or the previous/null avatar when a build fails. */
  readonly selection: AvatarId | null;
  /** False when browser storage/account state refused the write; the live choice still lasts this visit. Omitted means kept/not applicable. */
  readonly kept?: boolean;
  /** A notice for a kept-less success, or the failure to show in the panel. */
  readonly detail?: string;
}

/** The Settings contract App implements. Called synchronously on radio change, before any account save completes. */
export interface AvatarSettingsOptions {
  /** The avatar actually in use now, or null for first person. Re-read whenever the Landscape tab renders/reopens. */
  readonly current: () => AvatarId | null;
  /** Try a choice now: build/swap the avatar and write storage, reporting the effective outcome. May throw only unexpectedly; the panel catches it. */
  readonly change: (choice: AvatarId | null) => AvatarSettingsChangeResult;
  /** Changes where a choice is kept, for the persistence hint. Feeds/friends semantics are not involved. */
  readonly signedIn?: boolean;
  /** A startup build failure already reflected in current() (normally first person), to show in the panel until the user changes choice. */
  readonly startupError?: string | null;
}

/** One mounted fieldset. `render` is the panel's usual redraw seam; it never rebuilds profession options or moves focus. */
export interface AvatarSettingsFieldset {
  readonly root: HTMLFieldSetElement;
  /** Re-checks radios from current(); leaves status text alone, as the panel's other render paths do. */
  render(): void;
  /** Current status, for tests and for the panel if it wants to surface a fallback too. */
  readonly error: HTMLParagraphElement;
  readonly notice: HTMLParagraphElement;
}

interface AvatarOption { readonly value: string; readonly choice: AvatarId | null; readonly label: string; readonly description: string; }

const NONE: AvatarOption = {
  value: '',
  choice: null,
  label: 'No avatar — first person',
  description: 'The original, full first-person view.',
};

/** Builds and mounts the fieldset. Caller appends root to the Landscape section. */
export function buildAvatarSettingsFieldset(doc: Document, options: AvatarSettingsOptions): AvatarSettingsFieldset {
  const root = doc.createElement('fieldset');
  root.className = 'avatars';
  root.setAttribute('aria-describedby', 'avatar-persistence-hint avatar-xr-hint');
  const legend = doc.createElement('legend');
  legend.textContent = 'Your avatar';
  root.append(legend);

  const choices: AvatarOption[] = [NONE, ...AVATAR_CATALOG.map((entry) => ({ value: entry.id, choice: entry.id as AvatarId, label: entry.label, description: entry.description }))];
  const radios: HTMLInputElement[] = [];
  for (const option of choices) {
    const input = doc.createElement('input');
    input.type = 'radio';
    input.name = 'avatar';
    input.value = option.value;
    input.id = `avatar-${option.value || 'none'}`;
    const labelId = `avatar-label-${option.value || 'none'}`;
    const descriptionId = `avatar-description-${option.value || 'none'}`;
    input.setAttribute('aria-labelledby', labelId);
    input.setAttribute('aria-describedby', descriptionId);
    input.addEventListener('change', () => {
      if (!input.checked) return;
      choose(option.choice);
    });
    const label = doc.createElement('label');
    label.className = 'choice avatar-choice';
    label.htmlFor = input.id;
    const copy = doc.createElement('span');
    copy.className = 'avatar-copy';
    const labelSpan = doc.createElement('span');
    labelSpan.className = 'avatar-label';
    labelSpan.id = labelId;
    labelSpan.textContent = option.label;
    const description = doc.createElement('span');
    description.className = 'avatar-description';
    description.id = descriptionId;
    description.textContent = option.description;
    copy.append(labelSpan, description);
    label.append(input, copy);
    root.append(label);
    radios.push(input);
  }

  const persistenceHint = doc.createElement('p');
  persistenceHint.className = 'hint avatar-persistence-hint';
  persistenceHint.id = 'avatar-persistence-hint';
  persistenceHint.textContent = options.signedIn ? 'Kept with your account.' : 'Kept in this browser.';
  const xrHint = doc.createElement('p');
  xrHint.className = 'hint avatar-xr-hint';
  xrHint.id = 'avatar-xr-hint';
  // This is the actual XR behaviour, not a preference: the desktop boom camera cannot follow a headset.
  xrHint.textContent = HEADSET_AVATAR_NOTICE;
  const error = doc.createElement('p');
  error.className = 'error avatar-error';
  error.setAttribute('role', 'alert');
  const notice = doc.createElement('p');
  notice.className = 'notice avatar-notice';
  notice.setAttribute('role', 'status');
  // Inside the fieldset so a virtual screen reader encounters the state beside the group it describes; alert/status still announce on change.
  root.append(persistenceHint, xrHint, error, notice);

  function setChecked(selection: AvatarId | null): void {
    for (const radio of radios) radio.checked = radio.value === (selection ?? '');
  }
  function currentSelection(): AvatarId | null {
    const value = options.current();
    return value === null || isAvatarId(value) ? value : null;
  }
  function clearStatus(): void {
    error.textContent = '';
    notice.textContent = '';
  }
  function choose(choice: AvatarId | null): void {
    clearStatus();
    let result: AvatarSettingsChangeResult;
    try {
      result = options.change(choice);
    } catch (err) {
      // App itself reports storage/build failures rather than throwing, but a broken callback must not strand the picker or move focus.
      setChecked(currentSelection());
      error.textContent = `Your avatar couldn’t be changed: ${errorMessage(err)}`;
      return;
    }
    if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean' || (result.selection !== null && !isAvatarId(result.selection))) {
      setChecked(currentSelection());
      error.textContent = 'Your avatar couldn’t be changed: the app returned an invalid avatar state.';
      return;
    }
    setChecked(result.selection);
    if (!result.ok) {
      // The build or validation failed and the app kept the previous avatar; put the picker back on it and say why.
      error.textContent = result.detail || 'Your avatar couldn’t be changed. The previous view is still in use.';
      return;
    }
    if (result.kept === false) notice.textContent = result.detail || 'Your avatar changed for this visit, but it couldn’t be kept, so it lasts only this visit.';
  }

  setChecked(currentSelection());
  if (options.startupError) error.textContent = options.startupError;
  return {
    root,
    render: () => setChecked(currentSelection()),
    error,
    notice,
  };
}

function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : String(err) || 'unknown error';
}
