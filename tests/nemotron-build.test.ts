import { afterEach, describe, expect, it, vi } from 'vitest';
import { build } from 'vite';
import type { Rollup } from 'vite';

/** Makes the real production build in memory, with only these settings in its environment. */
async function page(enabled?: string, key?: string): Promise<string> {
  vi.stubEnv('NEMOTRON_ENABLED', enabled);
  vi.stubEnv('NVIDIA_API_KEY', key);
  const out = (await build({ logLevel: 'silent', mode: 'production', build: { write: false } })) as Rollup.RollupOutput;
  return out.output.map((f) => (f.type === 'chunk' ? f.code : String(f.source))).join('\n');
}
afterEach(() => vi.unstubAllEnvs());

const OPTION = 'Who picks the moves';
const UNAVAILABLE = 'is not available in this build, so nothing is sent to NVIDIA';
const KEY = 'placeholder-for-tests';

describe('the Nemotron option in a production build', () => {
  it.each([
    ['neither setting', undefined, undefined],
    ['only the switch', 'true', undefined],
    ['only the key', undefined, KEY],
    ['a blank key', 'true', '   '],
    ['the switch set to something else', 'yes', KEY],
  ])('is left out with %s, and the page says so', async (_, enabled, key) => {
    const text = await page(enabled, key);
    expect(text).toContain('Who speaks first'); // The page itself was built.
    expect(text).not.toContain(OPTION);
    expect(text).toContain(UNAVAILABLE);
    expect(text).not.toContain(KEY);
  }, 20_000);

  it('is offered with both settings, without revealing the key', async () => {
    const text = await page('true', KEY);
    expect(text).toContain(OPTION);
    expect(text).not.toContain(UNAVAILABLE);
    expect(text).not.toContain(KEY);
  }, 20_000);
});
