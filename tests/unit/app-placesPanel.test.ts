// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { PlacesPanel, type Place } from '../../src/app/placesPanel';

const PLACES: Place[] = [
  { key: 'home', kind: 'home', title: 'Your cabins', cabins: 4 },
  { key: 'feed:1', kind: 'feed', title: 'Night Sky News', cabins: 12 },
  { key: 'friend:7', kind: 'friend', title: "Alex's links", cabins: 1 },
];

const setup = () => {
  document.body.replaceChildren();
  const callbacks = { places: vi.fn(() => PLACES), go: vi.fn(), closed: vi.fn() };
  const panel = new PlacesPanel(document.body, callbacks);
  return { panel, callbacks };
};

describe('the Places list', () => {
  it('lists your cabins and each other village, saying what each is and how big', () => {
    const { panel } = setup();
    panel.open();
    const rows = [...panel.root.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows).toEqual(['Your cabins4 cabinsGo home', 'Night Sky NewsFeed · 12 cabinsGo there', "Alex's linksShared by a friend · 1 cabinGo there"]);
    expect(panel.root.getAttribute('role')).toBe('dialog');
  });

  it('goes to a place, closing first, and starts with the first button focused', () => {
    const { panel, callbacks } = setup();
    panel.open();
    expect(document.activeElement?.textContent).toBe('Go home');
    (panel.root.querySelector('[aria-label="Go to Night Sky News"]') as HTMLButtonElement).click();
    expect(panel.isOpen).toBe(false);
    expect(callbacks.closed).toHaveBeenCalledTimes(1);
    expect(callbacks.go).toHaveBeenCalledWith('feed:1');
  });

  it('closes with Escape, the Close button, or a press outside, but not the press that opened it', async () => {
    const { panel, callbacks } = setup();
    panel.open();
    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel.isOpen).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel.isOpen).toBe(false);
    panel.open();
    panel.root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.isOpen).toBe(false);
    panel.open();
    [...panel.root.querySelectorAll('button')].find((b) => b.textContent === 'Close')!.click();
    expect(panel.isOpen).toBe(false);
    expect(callbacks.closed).toHaveBeenCalledTimes(3);
    expect(callbacks.go).not.toHaveBeenCalled();
  });

  it('shows the places as they are each time it opens', () => {
    const { panel, callbacks } = setup();
    panel.open();
    panel.close();
    callbacks.places.mockReturnValue(PLACES.slice(0, 2));
    panel.open();
    expect(panel.root.querySelectorAll('li')).toHaveLength(2);
  });
});
