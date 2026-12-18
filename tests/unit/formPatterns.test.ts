import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('quickjs-emscripten', () => ({ newQuickJSWASMModule: vi.fn() }));
vi.mock('@jitl/quickjs-wasmfile-release-sync', () => ({ default: {} }));

const { newQuickJSWASMModule } = await import('quickjs-emscripten');
const initMock = vi.mocked(newQuickJSWASMModule);

beforeEach(() => {
  vi.resetModules();
  initMock.mockReset();
});

describe('formPatterns ready lifecycle', () => {
  it('shares one in-flight initialisation across concurrent ready calls and caches success', async () => {
    let resolveInit!: (value: unknown) => void;
    const gate = new Promise((resolve) => { resolveInit = resolve; });
    initMock.mockReturnValue(gate as never);
    const patterns = await import('../../src/app/formPatterns.ts');
    const first = patterns.ready();
    const second = patterns.ready();
    expect(initMock).toHaveBeenCalledTimes(1);
    resolveInit({ fake: true });
    await expect(first).resolves.toBeUndefined();
    await expect(second).resolves.toBeUndefined();
    await expect(patterns.ready()).resolves.toBeUndefined();
    expect(initMock).toHaveBeenCalledTimes(1);
  });

  it('clears a failed initialisation so a later ready call can retry transient failures', async () => {
    initMock.mockRejectedValueOnce(new Error('temporary wasm fetch failure'));
    initMock.mockResolvedValueOnce({ fake: true } as never);
    const patterns = await import('../../src/app/formPatterns.ts');
    await expect(patterns.ready()).rejects.toThrow('temporary wasm fetch failure');
    await expect(patterns.ready()).resolves.toBeUndefined();
    expect(initMock).toHaveBeenCalledTimes(2);
  });

  it('shares a rejecting in-flight initialisation, then permits a later retry', async () => {
    let rejectInit!: (error: unknown) => void;
    const gate = new Promise((_resolve, reject) => { rejectInit = reject; });
    initMock.mockReturnValueOnce(gate as never);
    initMock.mockResolvedValueOnce({ fake: true } as never);
    const patterns = await import('../../src/app/formPatterns.ts');
    const first = patterns.ready();
    const second = patterns.ready();
    expect(initMock).toHaveBeenCalledTimes(1);
    rejectInit(new Error('offline'));
    await expect(first).rejects.toThrow('offline');
    await expect(second).rejects.toThrow('offline');
    await expect(patterns.ready()).resolves.toBeUndefined();
    expect(initMock).toHaveBeenCalledTimes(2);
  });
});
