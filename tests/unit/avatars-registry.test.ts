import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { AVATAR_CATALOG } from '../../src/scene/avatars/catalog';
import { MAX_AVATAR_HEIGHT, MIN_AVATAR_HEIGHT } from '../../src/scene/avatars/contract';
import {
  AVATAR_ADAPTERS,
  checkAvatarAdapter,
  createAvatarRegistry,
  defaultAvatarRegistry,
  validateAvatarCatalog,
} from '../../src/scene/avatars/registry';
import doctor from '../../src/scene/avatars/styles/doctor';
import engineer from '../../src/scene/avatars/styles/engineer';
import police from '../../src/scene/avatars/styles/police';
import farmer from '../../src/scene/avatars/styles/farmer';
import chef from '../../src/scene/avatars/styles/chef';

const five = [doctor, engineer, police, farmer, chef];
const catalogCopy = () => AVATAR_CATALOG.map((entry) => ({ ...entry }));

describe('catalog validation', () => {
  test('accepts the real catalog and rejects malformed entries descriptively', () => {
    expect(validateAvatarCatalog(catalogCopy(), 'copy')).toHaveLength(5);
    expect(() => validateAvatarCatalog(null as unknown as readonly unknown[], 'null-source')).toThrow(/array/);
    expect(() => validateAvatarCatalog([null], 'null-entry')).toThrow(/entry 0/);
    expect(() => validateAvatarCatalog(['doctor'], 'string-entry')).toThrow(/entry 0/);
    expect(() => validateAvatarCatalog([{ id: 'Doctor', label: 'Doctor', description: 'x' }], 'upper')).toThrow(/lower-case id/);
    expect(() => validateAvatarCatalog([{ id: '9doctor', label: 'Doctor', description: 'x' }], 'digit')).toThrow(/lower-case id/);
    expect(() => validateAvatarCatalog([{ id: '', label: 'Doctor', description: 'x' }], 'blank')).toThrow(/lower-case id/);
    expect(() => validateAvatarCatalog([{ id: 'doctor' }, null], 'missing-fields')).toThrow(/non-empty label/);
    expect(() => validateAvatarCatalog([{ id: 'doctor', label: '  ', description: 'x' }], 'blank-label')).toThrow(/non-empty label/);
    expect(() => validateAvatarCatalog([{ id: 'doctor', label: 'Doctor' }], 'no-description')).toThrow(/non-empty description/);
    expect(() => validateAvatarCatalog([{ id: 'doctor', label: 'Doctor', description: '   ' }], 'blank-desc')).toThrow(/non-empty description/);
    expect(() => validateAvatarCatalog([{ id: 'doctor', label: 'Doctor', description: 'one' }, { id: 'doctor', label: 'Again', description: 'two' }], 'dupes')).toThrow(/more than once.*doctor|doctor.*more than once/);
    // Exact duplicate detection must not accept same-label different-id as a duplicate and must preserve descriptions.
    const entries = validateAvatarCatalog([{ id: 'alpha', label: 'Same', description: 'first' }, { id: 'beta', label: 'Same', description: 'second' }], 'distinct');
    expect(entries.map((e) => e.id)).toEqual(['alpha', 'beta']);
  });

  test('adapter validation requires catalog-quality ids, finite in-range height and a build function', () => {
    expect(checkAvatarAdapter(doctor, 'doctor.ts')).toBe(doctor);
    for (const bad of [null, undefined, 4, 'doctor', []]) {
      expect(() => checkAvatarAdapter(bad, 'bad-source.ts')).toThrow(/bad-source\.ts.*object/);
    }
    for (const bad of [{ ...doctor, id: 'Doctor' }, { ...doctor, id: ' doctor' }, { ...doctor, id: '' }, { ...doctor, id: '4doctor' }]) {
      expect(() => checkAvatarAdapter(bad, 'bad-id.ts')).toThrow(/bad-id\.ts.*lower-case id/);
    }
    for (const height of [Number.NaN, Infinity, -1, 0, MIN_AVATAR_HEIGHT - 0.001, MAX_AVATAR_HEIGHT + 0.001]) {
      expect(() => checkAvatarAdapter({ ...doctor, height }, 'height.ts')).toThrow(/height\.ts.*(height|1\.7|2\.05)/);
    }
    expect(checkAvatarAdapter({ ...doctor, height: MIN_AVATAR_HEIGHT }, 'min.ts').height).toBe(MIN_AVATAR_HEIGHT);
    expect(checkAvatarAdapter({ ...doctor, height: MAX_AVATAR_HEIGHT }, 'max.ts').height).toBe(MAX_AVATAR_HEIGHT);
    expect(() => checkAvatarAdapter({ ...doctor, build: undefined }, 'build.ts')).toThrow(/build\.ts.*build/);
    expect(() => checkAvatarAdapter({ ...doctor, build: 4 }, 'build4.ts')).toThrow(/build4\.ts.*build/);
  });
});

describe('registry discovery and cross-checking', () => {
  test('the real glob registers exactly the five styles, in catalog order, with lookup by exact id', () => {
    expect(AVATAR_ADAPTERS.map((a) => a.id).sort()).toEqual([...AVATAR_CATALOG.map((e) => e.id)].sort());
    expect(defaultAvatarRegistry.adapters.map((a) => a.id)).toEqual(AVATAR_CATALOG.map((e) => e.id));
    for (const entry of AVATAR_CATALOG) expect(defaultAvatarRegistry.byId(entry.id)?.height).toBe(five.find((a) => a.id === entry.id)?.height);
    for (const unknown of ['Doctor', ' nurse', 'nurse', '', null, undefined, 7]) expect(defaultAvatarRegistry.byId(unknown)).toBeUndefined();
  });

  test('registers an explicitly given list in catalog order even when file order differs', () => {
    const registry = createAvatarRegistry([...five].reverse(), 'reverse.ts');
    expect(registry.adapters.map((a) => a.id)).toEqual(AVATAR_CATALOG.map((e) => e.id));
  });

  test('duplicate adapter ids fail naming both files', () => {
    expect(() => createAvatarRegistry([doctor, engineer, { ...doctor }], { source: 'styles', sources: ['styles/doctor.ts', 'styles/engineer.ts', 'styles/copy-doctor.ts'] })).toThrow(/doctor\.ts.*copy-doctor\.ts.*doctor|doctor.*styles\/doctor\.ts.*styles\/copy-doctor\.ts/);
    expect(() => createAvatarRegistry([doctor, doctor], 'duplicates')).toThrow(/Two avatar adapters.*"doctor"/);
  });

  test('adapters not in the catalog fail with their id and source, listing valid ids', () => {
    const wizard = { id: 'wizard', height: 1.8, build: () => undefined };
    expect(() => createAvatarRegistry([...five, wizard], { source: 'styles', sources: ['doctor.ts', 'engineer.ts', 'police.ts', 'farmer.ts', 'chef.ts', 'wizard.ts'] })).toThrow(/wizard\.ts.*not in the avatar catalog.*doctor, engineer, police, farmer, chef/);
  });

  test('every catalog entry must have an adapter, and missing names are listed', () => {
    expect(() => createAvatarRegistry(five.filter((a) => a.id !== 'farmer'), 'only-four.ts')).toThrow(/only-four\.ts.*"farmer"/);
    expect(() => createAvatarRegistry(five.filter((a) => a.id !== 'farmer' && a.id !== 'chef'), 'only-three.ts')).toThrow(/"farmer".*"chef"|"chef".*"farmer"/);
    expect(() => createAvatarRegistry([], 'empty.ts')).toThrow(/needs an adapter for.*"doctor"/);
  });

  test('a custom catalog is respected in both directions, and catalog errors surface through the registry', () => {
    const catalog = [{ id: 'zeta', label: 'Zeta', description: 'A custom profession.' }, { id: 'alpha', label: 'Alpha', description: 'Another custom profession.' }];
    const alpha = { id: 'alpha', height: 1.75, build: () => undefined };
    const zeta = { id: 'zeta', height: 1.75, build: () => undefined };
    const registry = createAvatarRegistry([zeta, alpha], { catalog, source: 'custom.ts' });
    expect(registry.adapters.map((a) => a.id)).toEqual(['zeta', 'alpha']); // catalog order, not adapter order
    expect(() => createAvatarRegistry([zeta], { catalog, source: 'missing-alpha.ts' })).toThrow(/"alpha"/);
    expect(() => createAvatarRegistry([zeta, alpha, { ...zeta }], { catalog, source: 'custom-dupes.ts' })).toThrow(/called "zeta"/);
    expect(() => createAvatarRegistry([zeta, alpha], { catalog: [...catalog, catalog[0]], source: 'custom-dupe-catalog.ts' })).toThrow(/more than once/);
    expect(() => createAvatarRegistry([zeta, alpha], { catalog: [{ id: 'Alpha', label: 'Alpha', description: 'x' }], source: 'bad-custom.ts' })).toThrow(/lower-case id/);
  });

  test('height declarations are checked at registration, naming the style and file', () => {
    const tooTall = { ...doctor, height: MAX_AVATAR_HEIGHT + 0.01 };
    const tooShort = { ...doctor, height: MIN_AVATAR_HEIGHT - 0.01 };
    expect(() => createAvatarRegistry([tooTall, engineer, police, farmer, chef], { source: 'styles', sources: ['doctor-tall.ts', 'engineer.ts', 'police.ts', 'farmer.ts', 'chef.ts'] })).toThrow(/doctor-tall\.ts.*2\.05/);
    expect(() => createAvatarRegistry([tooShort, engineer, police, farmer, chef], 'short-styles')).toThrow(/short-styles.*1\.7/);
  });

  test('build() constructs only the requested avatar, and unknown ids are rejected with valid ids', () => {
    const registry = createAvatarRegistry(five, 'build-test.ts');
    const spy = vi.spyOn(engineer, 'build');
    const doctorGroup = registry.build('doctor');
    expect(spy).not.toHaveBeenCalled();
    expect(doctorGroup.name).toBe('avatar-doctor');
    doctorGroup.dispose();
    spy.mockRestore();
    expect(() => registry.build('nurse')).toThrow(/Cannot build avatar "nurse".*"doctor".*"chef"/);
    expect(() => registry.build(null)).toThrow(/Cannot build avatar null/);
    expect(() => registry.build(4)).toThrow(/Cannot build avatar 4/);
    expect(() => registry.build(undefined)).toThrow(/Cannot build avatar undefined/);
  });

  test('a build failure is isolated to that avatar and decorated with its id', () => {
    const brokenDoctor = { ...doctor, build: () => { throw new Error('kaput'); } };
    const registry = createAvatarRegistry([brokenDoctor, engineer, police, farmer, chef], 'broken.ts');
    expect(() => registry.build('doctor')).toThrow(/doctor.*kaput/);
    // Another avatar still builds after the failure; no global builder state leaks.
    const group = registry.build('engineer');
    expect(group.children.length).toBeGreaterThan(0);
    group.dispose();
  });

  test('options are optional, per-file sources can be shorter than the list, and unknown-catalog failure with an empty catalog names none', () => {
    // No options object at all beyond adapters: default source and catalog, catalog order.
    expect(createAvatarRegistry(five).adapters.map((a) => a.id)).toEqual(AVATAR_CATALOG.map((e) => e.id));
    expect(createAvatarRegistry(five, {}).adapters).toHaveLength(5);
    // A sources array with missing entries falls back to the general source for those adapters.
    expect(() => createAvatarRegistry([{ ...doctor, id: 'wizard' }, ...five.slice(1)], { source: 'fallback.ts', sources: [] })).toThrow(/fallback\.ts.*is not in the avatar catalog/);
    // Empty catalog: every known id is rejected, and the error says there are no catalog ids to expect.
    expect(() => createAvatarRegistry([{ id: 'wizard', height: 1.8, build: () => undefined }], { catalog: [], source: 'empty-catalog.ts' })).toThrow(/empty-catalog\.ts.*Expected one of: \(none\)/);
    expect(() => createAvatarRegistry([{ id: 'wizard', height: 1.8, build: () => undefined }], { catalog: [], source: 'empty-catalog.ts' })).toThrow(/wizard.*\(none\)/);
    // Undef catalog entry source label: custom catalog gets 'the given catalog' in errors, default gets 'the avatar catalog'.
    expect(() => createAvatarRegistry(five, { catalog: [{ id: 'doctor', label: '', description: 'bad label' }], source: 'bad-catalog.ts' })).toThrow(/the given catalog.*non-empty label/);
    // Missing catalog side with some found reports found ids; with none reports none.
    expect(() => createAvatarRegistry(five.filter((a) => a.id !== 'farmer'), 'some-found.ts')).toThrow(/found.*"doctor".*"chef"/);
    // Build lookup stringifies exotic ids: symbol, bigint, object with throwing toString.
    const registry = createAvatarRegistry(five, 'exotic-build.ts');
    for (const bad of [Symbol('nope'), 10n, Object.create(null)]) expect(() => registry.build(bad)).toThrow(/Cannot build avatar/);
  });

  test('registry build returns a disposable group with real meshes, independent across calls', () => {
    const a = defaultAvatarRegistry.build('chef');
    const b = defaultAvatarRegistry.build('chef');
    expect(a).not.toBe(b);
    expect(a.children.map((c) => c.name)).toEqual(b.children.map((c) => c.name));
    expect((a.children[0] as THREE.Mesh).geometry).not.toBe((b.children[0] as THREE.Mesh).geometry);
    a.dispose(); b.dispose();
  });
});
