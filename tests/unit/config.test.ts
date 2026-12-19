import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config, DEFAULT_CONFIG, loadConfig, parseConfig, setConfig } from '../../src/config';

afterEach(() => setConfig(DEFAULT_CONFIG));

describe('parseConfig', () => {
  it('matches the shipped config.json to the defaults', () => {
    const shipped = JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8'));
    expect(parseConfig(shipped)).toEqual({ config: DEFAULT_CONFIG, problems: [] });
  });

  it('fills in whatever is left out', () => {
    const { config: read, problems } = parseConfig({ app: { name: 'Cabin Web' }, hud: { buttons: { bookmarks: false } } });
    expect(problems).toEqual([]);
    expect(read.app).toEqual({ ...DEFAULT_CONFIG.app, name: 'Cabin Web' });
    expect(read.hud.buttons.bookmarks).toBe(false);
    expect(read.hud.buttons.back).toBe(true);
    expect(read.world).toEqual(DEFAULT_CONFIG.world);
  });

  it('keeps the default for a value of the wrong type, and says so', () => {
    const { config: read, problems } = parseConfig({ hud: { compass: 'no' }, movement: { walkSpeed: null }, app: { name: '  ' } });
    expect(read.hud.compass).toBe(true);
    expect(read.movement.walkSpeed).toBe(DEFAULT_CONFIG.movement.walkSpeed);
    expect(read.app.name).toBe('HyperSpace');
    expect(problems).toEqual(['app.name should be a string', 'movement.walkSpeed should be a number', 'hud.compass should be a boolean']);
  });

  it('points out settings it does not know', () => {
    expect(parseConfig({ world: { tress: 5 } }).problems).toEqual(['Unknown setting world.tress']);
    expect(parseConfig([]).problems).toEqual(['The settings should be an object']);
  });

  it('ships Development aids on for Alpha review, while the switch still turns them off or on', () => {
    expect(DEFAULT_CONFIG.development.enabled).toBe(true);
    expect(parseConfig({}).config.development.enabled).toBe(true);
    expect(parseConfig({ development: { enabled: false } }).config.development.enabled).toBe(false);
    expect(parseConfig({ development: { enabled: true } }).config.development.enabled).toBe(true);
    // A malformed value falls back to the review default, and is reported.
    const malformed = parseConfig({ development: { enabled: 'no' } });
    expect(malformed.config.development.enabled).toBe(true);
    expect(malformed.problems).toEqual(['development.enabled should be a boolean']);
  });

  it('brings numbers into range', () => {
    const { config: read } = parseConfig({ movement: { defaultSpeed: 10 }, world: { trees: -3, treeSeed: 2.6 } });
    expect(read.movement.defaultSpeed).toBe(4);
    expect(read.world.trees).toBe(0);
    expect(read.world.treeSeed).toBe(3);
    expect(parseConfig({ world: { trees: 1e6 } }).config.world.trees).toBe(400);
  });
});

describe('starting bookmarks for a new account', () => {
  it('are NASA, BBC News, BBC Weather and xkcd unless the settings say otherwise', () => {
    expect(DEFAULT_CONFIG.bookmarks.newAccount.map((b) => b.title)).toEqual(['NASA', 'BBC News', 'BBC Weather', 'xkcd']);
    const { config: read } = parseConfig({ bookmarks: { newAccount: ['https://example.test/', { url: 'https://other.test/', title: 'Other' }] } });
    expect(read.bookmarks.newAccount).toEqual([{ url: 'https://example.test/', title: 'example.test' }, { url: 'https://other.test/', title: 'Other' }]);
    expect(parseConfig({ bookmarks: { newAccount: [] } }).config.bookmarks.newAccount).toEqual([]);
  });
  it('leave out what isn\'t a web address, saying so', () => {
    const { config: read, problems } = parseConfig({ bookmarks: { newAccount: ['https://ok.test/', 'javascript:alert(1)', 'https://ok.test/'] } });
    expect(read.bookmarks.newAccount).toEqual([{ url: 'https://ok.test/', title: 'ok.test' }]);
    expect(problems).toEqual(["2 of the entries in bookmarks.newAccount aren't usable web addresses, or repeat one"]);
    expect(parseConfig({ bookmarks: { newAccount: 'NASA' } }).problems).toEqual(['bookmarks.newAccount should be a list']);
  });
});

describe('loadConfig', () => {
  const respond = (body: unknown, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 404, json: async () => body }) as Response);

  it('puts the file\'s settings in force', async () => {
    await loadConfig('/config.json', respond({ world: { trees: 5 } }));
    expect(config().world.trees).toBe(5);
  });

  it('falls back to the defaults without the file', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setConfig(parseConfig({ world: { trees: 5 } }).config);
    expect(await loadConfig('/config.json', respond(null, false))).toEqual(DEFAULT_CONFIG);
    expect(config()).toBe(DEFAULT_CONFIG);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Using the default settings'));
    warn.mockRestore();
  });
});
