import { describe, expect, it } from 'vitest';
import { KeyState } from '../../src/app/keyState';

const held = (state: KeyState) => [...state.held].sort();

describe('KeyState', () => {
  it('holds a key from press to release', () => {
    const keys = new KeyState();
    expect(keys.down({ code: 'KeyW' })).toBe(true);
    expect(held(keys)).toEqual(['KeyW']);
    keys.up({ code: 'KeyW' });
    expect(held(keys)).toEqual([]);
  });
  it('accepts repeats of a held key', () => {
    const keys = new KeyState();
    keys.down({ code: 'KeyW' });
    expect(keys.down({ code: 'KeyW', repeat: true })).toBe(true);
    expect(held(keys)).toEqual(['KeyW']);
  });
  it('does not let a repeat bring back a key that was let go of', () => {
    const keys = new KeyState();
    keys.down({ code: 'KeyW' });
    keys.clear();
    expect(keys.down({ code: 'KeyW', repeat: true })).toBe(false);
    expect(held(keys)).toEqual([]);
  });
  it('a fresh press after that still counts', () => {
    const keys = new KeyState();
    keys.down({ code: 'KeyW' });
    keys.clear();
    keys.down({ code: 'KeyW' });
    expect(held(keys)).toEqual(['KeyW']);
  });

  describe('Cmd, whose presence hides other keys coming up on a Mac', () => {
    it.each(['MetaLeft', 'MetaRight', 'OSLeft'])('%s going down lets go of everything', (code) => {
      const keys = new KeyState();
      keys.down({ code: 'KeyW' });
      expect(keys.down({ code })).toBe(false);
      expect(held(keys)).toEqual([]);
    });
    it('a key pressed with it is a shortcut, and is not held', () => {
      const keys = new KeyState();
      expect(keys.down({ code: 'KeyA', metaKey: true })).toBe(false);
      expect(held(keys)).toEqual([]);
    });
    it('it coming up lets go of anything still thought held', () => {
      const keys = new KeyState();
      keys.down({ code: 'KeyW' });
      keys.up({ code: 'MetaLeft' });
      expect(held(keys)).toEqual([]);
    });
  });

  it.each([{ ctrlKey: true }, { altKey: true }])('leaves shortcuts with %o to the browser', (modifier) => {
    const keys = new KeyState();
    expect(keys.down({ code: 'KeyN', ...modifier })).toBe(false);
    expect(held(keys)).toEqual([]);
  });

  describe('Shift', () => {
    it('is held like any other key', () => {
      const keys = new KeyState();
      keys.down({ code: 'ShiftLeft', shiftKey: true });
      expect(held(keys)).toEqual(['ShiftLeft']);
    });
    it('releasing it while another key is down leaves that key', () => {
      const keys = new KeyState();
      keys.down({ code: 'ShiftLeft', shiftKey: true });
      keys.down({ code: 'KeyW', shiftKey: true });
      keys.up({ code: 'ShiftLeft', shiftKey: false });
      expect(held(keys)).toEqual(['KeyW']);
    });
    it('a missed release is corrected by the next key event', () => {
      const keys = new KeyState();
      keys.down({ code: 'ShiftLeft', shiftKey: true });
      keys.down({ code: 'KeyW', shiftKey: false });
      expect(held(keys)).toEqual(['KeyW']);
    });
    it('a missed release is corrected by mouse movement', () => {
      const keys = new KeyState();
      keys.down({ code: 'ShiftRight', shiftKey: true });
      keys.syncShift(false);
      expect(held(keys)).toEqual([]);
    });
    it('one Shift coming up with the other still down keeps it', () => {
      const keys = new KeyState();
      keys.down({ code: 'ShiftLeft', shiftKey: true });
      keys.down({ code: 'ShiftRight', shiftKey: true });
      keys.up({ code: 'ShiftLeft', shiftKey: true });
      expect(held(keys)).toEqual(['ShiftRight']);
    });
  });
});
