import { describe, expect, it } from 'vitest';
import { pageKey, proxied, unproxied } from '../../src/site/proxyUrl';

describe('proxyUrl', () => {
  it('encodes remote URLs and round-trips', () => {
    const url = 'https://a.test/x?y=1&z=2#f';
    expect(proxied(url)).toBe(`/api/fetch?url=${encodeURIComponent(url)}`);
    expect(unproxied(proxied(url))).toBe(url);
  });
  it('passes through data URLs and unproxied URLs', () => {
    expect(proxied('data:image/png;base64,AA')).toBe('data:image/png;base64,AA');
    expect(unproxied('https://a.test/')).toBe('https://a.test/');
  });
  it('unwraps absolute forms from the DOM', () => {
    expect(unproxied(`http://localhost:5173${proxied('https://a.test/i.png')}`)).toBe('https://a.test/i.png');
  });
  it('keys pages without their fragment', () => {
    expect(pageKey('https://a.test/p?q=1#top')).toBe('https://a.test/p?q=1');
    expect(pageKey('not a url')).toBe('not a url');
  });
});
