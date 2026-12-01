import { AppSettings, FrontendId, HiveNotificationType } from '../types';
import { FRONTENDS, HIVE_RPC_NODES, HIVE_ENGINE_RPC_NODES } from '../constants';

declare const chrome: any;

export const DEFAULT_SETTINGS: AppSettings = {
  autoRedirect: false,
  preferredFrontendId: FrontendId.PEAKD,
  openInNewTab: false,
  notificationsEnabled: true,
  notificationInterval: 1,
  rcUser: '',
  badgeMetric: 'VP',
  overlayMetric: 'RC',
  ecencyUsername: '',
  ecencyAccessToken: '',
  ecencyChatToken: '',
  ecencyUserId: '',
  ecencyRefreshToken: '',
  overrideBadgeWithUnreadMessages: true,
  chatNotificationsEnabled: true,
  usernameHoverCards: true,
  postAnalyzerEnabled: true,
  hiveNotificationBadgeEnabled: true,
  hiveNotificationFilterTypes: [
    HiveNotificationType.REPLY,
    HiveNotificationType.MENTION,
    HiveNotificationType.FOLLOW,
    HiveNotificationType.TRANSFER,
    HiveNotificationType.DELEGATIONS,
    HiveNotificationType.REBLOG,
  ],
  // Only frontends marked active. Mapping every entry meant an entry added as active:false
  // (a source-detection-only frontend) still showed up as a switch target on fresh installs.
  activeFrontendIds: FRONTENDS.filter(f => f.active).map(f => f.id),
  knownFrontendIds: FRONTENDS.filter(f => f.active).map(f => f.id),
  customFrontends: [],
  hiveRpcNode: HIVE_RPC_NODES[0],
  heRpcNode: HIVE_ENGINE_RPC_NODES[0],
  customHiveRpcNodes: [],
  customHeRpcNodes: [],
  autoSwitchHiveNode: false,
  autoSwitchHeNode: false,
};

const hasStorage = (): boolean =>
  typeof chrome !== 'undefined' && !!chrome.storage && !!chrome.storage.local;

// The built-ins that were OFFERED - shipped active - before knownFrontendIds was tracked.
// Anyone upgrading from an earlier version has seen all of these, so only frontends added
// or switched on AFTER them count as new. Fixed on purpose: it must not grow when a
// frontend is added.
//
// Suseona is deliberately absent. It ships active:false, so nobody was ever offered it; when
// it is promoted to active, existing users must get it switched on like any new frontend.
const FRONTENDS_BEFORE_TRACKING: string[] = [
  FrontendId.PEAKD, FrontendId.ECENCY, FrontendId.HIVEBLOG, FrontendId.INLEO,
  FrontendId.ACTIFIT, FrontendId.WAIVIO, FrontendId.LIKETU, FrontendId.HIVESCAN,
  FrontendId.THREESPEAK, FrontendId.UREKA, FrontendId.SLOTHBUZZ,
];

/**
 * Stored settings over the defaults, plus any NEW built-in frontend switched on.
 *
 * A saved activeFrontendIds replaces the default list wholesale, so a frontend added in an
 * update only ever reached fresh installs: everyone else found it switched off at the bottom
 * of Settings. SlothBuzz and Ureka shipped that way, and Banksia would have too.
 *
 * Only frontends the user has never been offered are added - a frontend they turned off
 * stays off, because it is in knownFrontendIds by then. Appended at the end, so the user's
 * ordering is untouched. Pure, and used by BOTH load paths (the background's readSettings and
 * the popup's hydrate); if only one applied it, popup and background would disagree on which
 * frontends are active. Not written back here: a later save carries the result, and until
 * then every read derives the same answer.
 */
export const mergeStoredSettings = (stored?: Partial<AppSettings> | null): AppSettings => {
  const s: AppSettings = { ...DEFAULT_SETTINGS, ...(stored || {}) };
  if (!stored) return s; // fresh install: the defaults already list every active built-in
  const known = new Set<string>(stored.knownFrontendIds ?? FRONTENDS_BEFORE_TRACKING);
  const added = FRONTENDS
    .filter(f => f.active && !known.has(f.id) && !s.activeFrontendIds.includes(f.id))
    .map(f => f.id);
  return {
    ...s,
    activeFrontendIds: [...s.activeFrontendIds, ...added],
    // Only ACTIVE built-ins count as offered. Recording off-by-default ones too meant a
    // frontend shipped active:false and promoted later would be "known" to everyone already,
    // and reach fresh installs only - the bug this function exists to fix. Found in review.
    knownFrontendIds: FRONTENDS.filter(f => f.active).map(f => f.id),
  };
};

export const readSettings = async (): Promise<AppSettings> => {
  if (!hasStorage()) return { ...DEFAULT_SETTINGS };
  const stored = await chrome.storage.local.get(['settings']);
  return mergeStoredSettings(stored.settings);
};

// Settings live as a single blob under one storage key, written from the popup, the
// sidebar and the background worker. Persisting a whole snapshot taken before an await
// reverts every key another context changed in the meantime — that is how a freshly
// added custom frontend could vanish. Always re-read immediately before writing and
// persist only the keys being changed.
let writeQueue: Promise<AppSettings> = Promise.resolve(DEFAULT_SETTINGS);

// storage.local persists via the structured clone algorithm, which REJECTS function values:
// Firefox throws DataCloneError and the entire write is lost, while Chrome's JSON path
// silently drops them — which is why a custom frontend (whose config used to carry a
// `paths.wallet` function) could never persist on Firefox but appeared fine on Chrome.
// Strip anything non-serializable so one bad value can never take the whole blob down again.
const toStorable = (settings: AppSettings): AppSettings => JSON.parse(JSON.stringify(settings));

export const patchSettings = (patch: Partial<AppSettings>): Promise<AppSettings> => {
  writeQueue = writeQueue
    .catch(() => DEFAULT_SETTINGS)
    .then(async () => {
      const merged = toStorable({ ...(await readSettings()), ...patch });
      if (hasStorage()) await chrome.storage.local.set({ settings: merged });
      return merged;
    })
    .catch(err => {
      // A failed write must never be silent: the UI updates its React state optimistically,
      // so a swallowed error here looks like the setting saved when it did not.
      console.error('[HivePulse] Failed to persist settings', Object.keys(patch), err);
      throw err;
    });
  return writeQueue;
};
