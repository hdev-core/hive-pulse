import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mergeStoredSettings, DEFAULT_SETTINGS, readSettings, patchSettings } from './settingsStore';
import { FRONTENDS } from '../constants';
import { FrontendId } from '../types';

/**
 * A saved activeFrontendIds replaces the default list wholesale, so before this a frontend
 * added in an update reached fresh installs only - everyone else found it switched off at the
 * bottom of Settings. mergeStoredSettings switches a NEW built-in on, once.
 */

// An existing user from before knownFrontendIds existed, with their own order and one
// frontend they had turned off (Waivio).
const legacy = {
  preferredFrontendId: FrontendId.ECENCY,
  activeFrontendIds: [FrontendId.ECENCY, FrontendId.PEAKD, FrontendId.HIVEBLOG],
};

describe('mergeStoredSettings', () => {
  it('gives a fresh install exactly the defaults', () => {
    expect(mergeStoredSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(mergeStoredSettings(undefined).activeFrontendIds).toContain(FrontendId.BANKSIA);
  });

  it('switches Banksia on for an existing user who has never been offered it', () => {
    const s = mergeStoredSettings(legacy);
    expect(s.activeFrontendIds).toContain(FrontendId.BANKSIA);
  });

  it('appends it, leaving the user\'s own order alone', () => {
    const s = mergeStoredSettings(legacy);
    expect(s.activeFrontendIds).toEqual([FrontendId.ECENCY, FrontendId.PEAKD, FrontendId.HIVEBLOG, FrontendId.BANKSIA]);
  });

  it('does not switch back on a frontend the user turned off before tracking began', () => {
    // Waivio, SlothBuzz and Ureka were all offered before; being off is the user's choice.
    const s = mergeStoredSettings(legacy);
    for (const id of [FrontendId.WAIVIO, FrontendId.SLOTHBUZZ, FrontendId.UREKA])
      expect(s.activeFrontendIds).not.toContain(id);
  });

  it('respects turning Banksia off after it was offered', () => {
    const off = { ...mergeStoredSettings(legacy) };
    off.activeFrontendIds = off.activeFrontendIds.filter(id => id !== FrontendId.BANKSIA);
    // round-trip through storage, as a later save would
    const again = mergeStoredSettings(JSON.parse(JSON.stringify(off)));
    expect(again.activeFrontendIds).not.toContain(FrontendId.BANKSIA);
  });

  it('never adds a frontend twice', () => {
    const s = mergeStoredSettings({ ...legacy, activeFrontendIds: [...legacy.activeFrontendIds, FrontendId.BANKSIA] });
    expect(s.activeFrontendIds.filter(id => id === FrontendId.BANKSIA)).toHaveLength(1);
  });

  it('never adds a built-in that is off by default', () => {
    // Suseona is active:false - a source-detection frontend, not a switch target.
    const s = mergeStoredSettings({ ...legacy, knownFrontendIds: [] });
    expect(FRONTENDS.find(f => f.id === FrontendId.SUSEONA)!.active).toBe(false);
    expect(s.activeFrontendIds).not.toContain(FrontendId.SUSEONA);
  });

  it('records every ACTIVE built-in as known afterwards, and only those', () => {
    expect(mergeStoredSettings(legacy).knownFrontendIds)
      .toEqual(FRONTENDS.filter(f => f.active).map(f => f.id));
  });

  it('leaves an off-by-default built-in un-offered, so promoting it later reaches everyone', () => {
    // Found in review. Suseona ships active:false and its own comment plans to promote it.
    // Had it been recorded as known, the promotion would reach fresh installs only.
    expect(mergeStoredSettings(legacy).knownFrontendIds).not.toContain(FrontendId.SUSEONA);
    expect(DEFAULT_SETTINGS.knownFrontendIds).not.toContain(FrontendId.SUSEONA);
  });

  it('keeps the rest of the stored settings', () => {
    expect(mergeStoredSettings(legacy).preferredFrontendId).toBe(FrontendId.ECENCY);
  });
});

describe('the merge is actually wired in', () => {
  // Found in review: the pure function was tested, but removing it from either load path
  // left every test green. A tested helper nothing calls proves nothing.
  const stored: { settings?: unknown } = {};
  beforeEach(() => {
    stored.settings = JSON.parse(JSON.stringify(legacy));
    (globalThis as any).chrome = { storage: { local: {
      get: async () => ({ settings: stored.settings }),
      set: async (v: { settings: unknown }) => { stored.settings = v.settings; },
    } } };
  });
  afterEach(() => { delete (globalThis as any).chrome; });

  it('readSettings switches Banksia on for a stored legacy user', async () => {
    expect((await readSettings()).activeFrontendIds).toContain(FrontendId.BANKSIA);
  });

  it('turning Banksia off before anything else was ever saved keeps it off', async () => {
    // The real path: the popup patches activeFrontendIds, patchSettings re-reads through
    // readSettings (which adds Banksia and marks it known), then the patch removes it.
    const now = await readSettings();
    await patchSettings({ activeFrontendIds: now.activeFrontendIds.filter(id => id !== FrontendId.BANKSIA) });
    expect((await readSettings()).activeFrontendIds).not.toContain(FrontendId.BANKSIA);
  });

  it('the popup hydrates through the same merge as the background', () => {
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8');
    expect(app).toMatch(/const saved = mergeStoredSettings\(result\.settings\)/);
    expect(app).not.toMatch(/\{\s*\.\.\.DEFAULT_SETTINGS,\s*\.\.\.result\.settings\s*\}/);
  });
});
