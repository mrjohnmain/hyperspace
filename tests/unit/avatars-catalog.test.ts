// @vitest-environment jsdom
/** Catalog must stay readable by a settings UI without a renderer or a network. */
import { describe, expect, test } from 'vitest';
import { AVATAR_CATALOG, AVATAR_IDS, catalogEntry, isAvatarId } from '../../src/scene/avatars/catalog';

describe('avatar catalog', () => {
  test('is exactly the five requested professions in picker order, with labels and descriptions', () => {
    expect(AVATAR_IDS).toEqual(['doctor', 'engineer', 'police', 'farmer', 'chef']);
    expect(AVATAR_CATALOG).toHaveLength(5);
    for (const entry of AVATAR_CATALOG) {
      expect(entry.label.trim()).toBe(entry.label);
      expect(entry.label.length).toBeGreaterThan(2);
      expect(entry.description.length).toBeGreaterThan(30);
      expect(entry.description).not.toMatch(/caduceus|medical[- ]snake|hospital name|sponsor|logo|text/i);
    }
    expect(AVATAR_CATALOG.find((entry) => entry.id === 'police')?.label).toBe('Police officer');
  });

  test('ids are matched exactly, never trimmed or case-folded', () => {
    for (const id of AVATAR_IDS) {
      expect(isAvatarId(id)).toBe(true);
      expect(catalogEntry(id)?.id).toBe(id);
      expect(AVA_ENTRY(id)).toBe(true);
    }
    for (const bad of ['Doctor', ' doctor', 'doctor ', '', 'docto', 'wizard', 'police-officer', 'nurse', 'null', 'undefined', null, undefined, 4, true, {}, []]) {
      expect(isAvatarId(bad)).toBe(false);
      expect(catalogEntry(bad)).toBeUndefined();
    }
    // jsdom import: no Three module or asset was needed, and the host document is usable for future pickers.
    const host = document.createElement('div');
    host.textContent = AVATAR_CATALOG.map((entry) => entry.label).join('|');
    expect(host.textContent).toContain('Doctor|Engineer|Police officer|Farmer|Chef');
  });
});

function AVA_ENTRY(id: string): boolean { return catalogEntry(id) !== undefined; }
