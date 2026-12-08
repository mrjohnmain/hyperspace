/** What someone sees before signing in, on a server that requires it. */
import { config } from '../config';

const REASONS: Record<string, string> = {
  failed: 'Signing in didn’t work. Please try again.',
  denied: 'That Google account isn’t allowed to sign in here.',
  cancelled: 'Signing in was cancelled.',
  busy: 'Too many attempts to sign in from here. Please wait a few minutes and try again.',
};

/** Why the last attempt came back, from the address, which is then tidied away. */
export function signInProblem(location: Location, history: History): string | null {
  const params = new URLSearchParams(location.search);
  const reason = params.get('signin');
  if (!reason) return null;
  // Only that part goes, and the rest stays exactly as written.
  const query = location.search.slice(1).split('&').filter((part) => part && !part.startsWith('signin=')).join('&');
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
  return REASONS[reason] ?? REASONS.failed;
}

export function showSignIn(container: HTMLElement, problem: string | null): HTMLElement {
  const { name, logo } = config().app;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const screen = el('div');
  screen.id = 'signin';
  const dialog = el('div');
  dialog.className = 'signin-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-labelledby', 'signin-title');
  const mark = el('img');
  mark.src = logo;
  mark.alt = '';
  mark.width = 56;
  mark.height = 56;
  const title = el('h2', name);
  title.id = 'signin-title';
  const purpose = el('p', 'A web browser you walk through: your bookmarks are cabins in a moonlit valley, and every site is a building you can explore, on a screen or in a headset.');
  const why = el('p', 'Sign in to keep your bookmarks with your account, wherever you use it.');
  why.className = 'signin-note';
  const button = el('a', 'Sign in with Google');
  button.className = 'signin-button';
  button.href = '/auth/login';
  dialog.append(mark, title, purpose);
  if (problem) {
    const message = el('p', problem);
    message.className = 'signin-problem';
    message.setAttribute('role', 'alert');
    dialog.append(message);
  }
  dialog.append(button, why);
  screen.append(dialog);
  container.append(screen);
  button.focus();
  return screen;
}
