import { describe, it, expect } from 'vitest';
import { mergeStoredSettings, DEFAULT_SETTINGS } from './settingsStore';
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

  it('records every built-in as known afterwards', () => {
    expect(mergeStoredSettings(legacy).knownFrontendIds).toEqual(FRONTENDS.map(f => f.id));
  });

  it('keeps the rest of the stored settings', () => {
    expect(mergeStoredSettings(legacy).preferredFrontendId).toBe(FrontendId.ECENCY);
  });
});
