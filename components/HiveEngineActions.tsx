import React, { useState, useEffect, useCallback } from 'react';
import { Send, ArrowUpCircle, ArrowDownCircle, Loader, Gamepad2, Share2 } from 'lucide-react';
import { AppSettings } from '../types';
import { validateHiveAccount, fetchSentTransfers, fetchSentTokenTransfers, transferRecipients } from '../utils/hiveHelpers';
import {
  fetchHiveEngineHoldings, HiveEngineHolding,
  heTransferOp, heStakeOp, heUnstakeOp, heDelegateOp, heUndelegateOp,
  fetchHiveEngineDelegationsOut, HeDelegation, fetchHiveEnginePendingUnstakes, HivePendingUnstake,
  pastTokenRecipients, HeTransferRow, BURN_ACCOUNTS, mergePendingSends, newestHistoryTimestamp,
} from '../utils/hiveEngineHelpers';
import { broadcastKeychainOp } from '../utils/keychainHelpers';
import { assessRecipient, RiskAssessment, riskToastMessage } from '../utils/scamShield';
import { ScamWarning } from './ScamWarning';
import { RecipientField } from './RecipientField';
import { RecentTokenSends } from './RecentTokenSends';
import { MemoField, ExchangeNotice } from './MemoField';
import { checkExchangeTokenTransfer, lastMemoTo } from '../utils/exchanges';

type Tab = 'send' | 'stake' | 'unstake' | 'delegate';
type DelegMode = 'delegate' | 'undelegate';

interface HiveEngineActionsProps {
  username: string;
  settings: AppSettings;
  onSuccess?: () => void;
  focusSignal?: { tab?: Tab; symbol?: string; nonce: number };
  refreshKey?: number;
  /** Shown instead of rendering nothing when the account holds no tokens (Wallet tab panel). */
  emptyText?: string;
}

const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: 'send',    label: 'Send',    icon: <Send size={13} /> },
  { key: 'stake',   label: 'Stake',   icon: <ArrowUpCircle size={13} /> },
  { key: 'unstake', label: 'Unstake', icon: <ArrowDownCircle size={13} /> },
  { key: 'delegate', label: 'Delegate', icon: <Share2 size={13} /> },
];

const REREAD_DELAYS = [3500, 10_000, 30_000, 60_000];

/** Delegation needs the token to allow it, and something to delegate or take back. */
const canDelegate = (h?: HiveEngineHolding) => !!h?.delegationEnabled && (h.stake > 0 || h.delegationsOut > 0);

export const HiveEngineActions: React.FC<HiveEngineActionsProps> = ({ username, settings, onSuccess, focusSignal, refreshKey, emptyText }) => {
  const [holdings, setHoldings] = useState<HiveEngineHolding[]>([]);
  const [loading, setLoading]   = useState(true);
  const [symbol, setSymbol]     = useState('');
  const [tab, setTab]           = useState<Tab>('send');
  const [pendingSymbol, setPendingSymbol] = useState<string | null>(null);

  const [amount, setAmount]     = useState('');
  const [recipient, setRecipient] = useState('');
  const [memo, setMemo]         = useState('');
  const [recipientValid, setRecipientValid] = useState<boolean | null>(null);
  const [validating, setValidating] = useState(false);
  const [busy, setBusy]         = useState(false);
  const [result, setResult]     = useState<{ ok: boolean; msg: string } | null>(null);

  // The card outlives an account switch (no key on it), so every async load checks the
  // account it was for is still the one shown before writing state.
  const userRef = React.useRef(username);
  userRef.current = username;

  const loadHoldings = useCallback(async () => {
    // A refresh timer from before an account switch: never start a load it cannot finish.
    if (userRef.current !== username) return;
    setLoading(true);
    const h = await fetchHiveEngineHoldings(username, settings.heRpcNode);
    if (userRef.current !== username) return;
    setHoldings(h);
    // Default to a token there is something to send, not one held only as stake or delegation.
    setSymbol(prev => (prev && h.some(t => t.symbol === prev)) ? prev : (h.find(t => t.balance > 0) ?? h[0])?.symbol || '');
    setLoading(false);
  }, [username, settings.heRpcNode]);

  useEffect(() => { loadHoldings(); }, [loadHoldings]);

  // Re-pull holdings after a signed action elsewhere in the wallet.
  useEffect(() => { if (refreshKey) loadHoldings(); }, [refreshKey]);

  const [risk, setRisk] = useState<RiskAssessment | null>(null);
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);

  // Who this account has sent to before: token transfers it signed on Hive, then HIVE/HBD
  // transfers. Loaded on the first interaction with this card, not on mount: wallet panels
  // are hidden rather than unmounted, so a mount-time fetch would cost a 1,000-op history
  // call on every wallet open, Tokens tab or not.
  const [wantHistory, setWantHistory] = useState(false);
  const [heRows, setHeRows] = useState<HeTransferRow[]>([]);
  // Which account the token history was read for, and how that went. Keyed by account so a
  // switch never shows the previous account's "loaded" state for a frame.
  const [heLoad, setHeLoad] = useState<{ user: string; ok: boolean } | null>(null);
  const [hiveRecipients, setHiveRecipients] = useState<string[]>([]);
  const [heReread, setHeReread] = useState(0);   // bumped after a send to read it back
  useEffect(() => { setWantHistory(false); setHeRows([]); setHeLoad(null); setHiveRecipients([]); setHoldings([]); }, [username]);
  const hasHoldings = holdings.length > 0;
  useEffect(() => {
    if (!wantHistory || !hasHoldings) return;
    let cancelled = false;
    fetchSentTokenTransfers(username, settings).then(rows => {
      if (cancelled) return;
      // Keep sends made while this read was in flight: it started before them, so cannot hold them.
      if (rows) setHeRows(prev => mergePendingSends(prev, rows));
      setHeLoad({ user: username, ok: !!rows });
    });
    return () => { cancelled = true; };
  }, [wantHistory, hasHoldings, username, heReread]);
  useEffect(() => {
    if (!wantHistory || !hasHoldings) return;
    let cancelled = false;
    fetchSentTransfers(username, settings)
      .then(records => { if (!cancelled && records) setHiveRecipients(transferRecipients(records, username)); });
    return () => { cancelled = true; };
  }, [wantHistory, hasHoldings, username]);

  // Read sends back until history shows them. A broadcast returns before its block, and a node
  // can lag a block or serve irreversible blocks only, so one read at 3.5 s often misses.
  // After the last try the row says "not confirmed" rather than "pending" for good.
  const pendingCount = heRows.filter(r => r.pending).length;
  const unconfirmedCount = heRows.filter(r => r.unconfirmed).length;
  const [rereadTry, setRereadTry] = useState(0);
  useEffect(() => {
    if (!pendingCount) return;
    if (rereadTry >= REREAD_DELAYS.length) {
      // Give the last read time to land before calling the row unconfirmed.
      const t = setTimeout(() => setHeRows(prev => prev.map(r => r.pending ? { ...r, pending: false, unconfirmed: true } : r)), 10_000);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => { setRereadTry(n => n + 1); setHeReread(n => n + 1); }, REREAD_DELAYS[rereadTry]);
    return () => clearTimeout(t);
  }, [pendingCount, rereadTry]);
  // A slow node can be minutes behind. Keep checking unconfirmed sends every two minutes, so a
  // transfer that did go through is not left looking failed (and paid twice).
  useEffect(() => {
    if (!unconfirmedCount) return;
    const t = setInterval(() => setHeReread(n => n + 1), 120_000);
    return () => clearInterval(t);
  }, [unconfirmedCount]);

  // Dropdown order: recipients of the selected token first.
  const pastRecipients = React.useMemo(() => {
    const tokens = pastTokenRecipients(heRows, username, symbol);
    return [...tokens, ...hiveRecipients.filter(a => !tokens.includes(a) && !BURN_ACCOUNTS.has(a))];
  }, [heRows, hiveRecipients, username, symbol]);

  // The impersonation check trusts exactly what SendForm trusts: you and the accounts you
  // have paid in HIVE/HBD. Token recipients stay out: a trusted exact match skips the
  // watchlist warning, and token history includes failed transfers and payout batches
  // that can add hundreds of names from one op. Independent of the token, so switching
  // tokens does not clear an acknowledged warning.
  const trustedAccounts = React.useMemo(
    () => [username.toLowerCase(), ...hiveRecipients],
    [username, hiveRecipients]
  );

  // Delegate tab: which way, and the delegations this account has made (read when the tab opens).
  const [delegMode, setDelegMode] = useState<DelegMode>('delegate');
  const [delegations, setDelegations] = useState<HeDelegation[] | null>(null);   // null: not loaded
  const [unstakes, setUnstakes] = useState<HivePendingUnstake[]>([]);
  const [undelegFrom, setUndelegFrom] = useState('');
  const loadDelegations = useCallback(async () => {
    const [d, u] = await Promise.all([
      fetchHiveEngineDelegationsOut(username, settings.heRpcNode),
      fetchHiveEnginePendingUnstakes(username, settings.heRpcNode),
    ]);
    if (userRef.current !== username) return;
    setDelegations(d);
    setUnstakes(u);
  }, [username, settings.heRpcNode]);
  useEffect(() => { setDelegations(null); setUnstakes([]); }, [username]);
  // Re-read with every holdings refresh: `stake` and the pending unstakes that limit what can
  // be delegated must come from the same moment, or Max offers stake an unstake already holds.
  useEffect(() => { if (tab === 'delegate') loadDelegations(); }, [tab, loadDelegations, holdings]);

  const needsRecipient = tab === 'send' || (tab === 'delegate' && delegMode === 'delegate');

  // A new recipient always needs a fresh acknowledgement; a late-arriving trusted set only
  // does when it changes what the warning is about.
  const riskKey = React.useRef('');
  useEffect(() => { setRiskAcknowledged(false); riskKey.current = ''; }, [recipient, tab]);

  // Debounced recipient validation (send, and delegate-to)
  useEffect(() => {
    setRecipientValid(null);
    if (!needsRecipient || !recipient.trim() || recipient.trim().length < 3) { setRisk(null); return; }

    // Local + synchronous: flag the risk immediately rather than after the network check.
    // Delegations too: the stake comes back, but its voting and curation power goes to a
    // lookalike until the user notices, plus the undelegation cooldown.
    const next = assessRecipient(recipient, trustedAccounts);
    const key = `${next.level}:${next.kind}:${next.similarTo ?? ''}`;
    if (key !== riskKey.current) { riskKey.current = key; setRiskAcknowledged(false); }
    setRisk(next);

    // `cancelled` drops a check still in flight for a name the user has since changed:
    // its `true` must not enable Send for the new, unchecked name.
    let cancelled = false;
    const t = setTimeout(async () => {
      setValidating(true);
      const valid = await validateHiveAccount(recipient.replace('@', '').trim().toLowerCase(), settings);
      if (cancelled) return;
      setRecipientValid(valid);
      setValidating(false);
    }, 600);
    return () => { cancelled = true; clearTimeout(t); setValidating(false); };
  }, [recipient, tab, needsRecipient, trustedAccounts]);

  const selected = holdings.find(h => h.symbol === symbol);
  const cleanRecipient = recipient.replace('@', '').trim().toLowerCase();
  const exchangeCheck = tab === 'send' ? checkExchangeTokenTransfer(cleanRecipient) : null;
  // Same token first: a memo is usually tied to what is sent (a game deposit, an order ID).
  const lastMemo = React.useMemo(
    () => lastMemoTo(heRows.filter(r => r.symbol === symbol), username, cleanRecipient)
      ?? lastMemoTo(heRows, username, cleanRecipient),
    [heRows, symbol, username, cleanRecipient]
  );
  const symbolDelegations = (delegations ?? []).filter(d => d.symbol === symbol);
  // Hive-Engine refuses to delegate stake that is still being unstaked; only the next
  // installment counts as free. Leaving all of it out keeps Max under the contract's limit.
  const unstaking = unstakes.filter(u => u.symbol === symbol && u.periodsLeft > 1).reduce((a, u) => a + u.quantityLeft, 0);
  const delegatable = Math.max(0, (selected?.stake ?? 0) - unstaking);
  const undelegation = symbolDelegations.find(d => d.to === undelegFrom);
  const undelegating = tab === 'delegate' && delegMode === 'undelegate';
  // Stake that is all being unstaked cannot be delegated; once the pending unstakes are known,
  // open on Undelegate rather than on a disabled Delegate with Max 0.
  const hasDelegationsOut = (selected?.delegationsOut ?? 0) > 0;
  useEffect(() => {
    if (tab === 'delegate' && delegMode === 'delegate' && delegations !== null && !(delegatable > 0) && hasDelegationsOut) {
      setDelegMode('undelegate');
    }
  }, [tab, delegMode, delegations, delegatable, hasDelegationsOut]);
  // Amounts on these tabs come out of stake rather than the liquid balance.
  const fromStake = tab === 'unstake' || (tab === 'delegate' && delegMode === 'delegate');
  const parsed = parseFloat(amount);
  const max = !selected ? 0
    : tab === 'unstake' ? selected.stake
    : tab === 'delegate' ? (delegMode === 'delegate' ? delegatable : (undelegation?.quantity ?? 0))
    : selected.balance;

  const reset = () => { setAmount(''); setRecipient(''); setMemo(''); setRecipientValid(null); };
  const switchTab = (t: Tab) => { setTab(t); setResult(null); reset(); };
  const switchDelegMode = (m: DelegMode) => { setDelegMode(m); setResult(null); reset(); };

  // Preselect tab + token when an asset-row pill is tapped. Holdings may still be
  // loading, so defer the symbol until it's actually available.
  useEffect(() => {
    if (!focusSignal) return;
    if (focusSignal.tab) switchTab(focusSignal.tab);
    if (focusSignal.symbol) setPendingSymbol(focusSignal.symbol);
  }, [focusSignal?.nonce]);

  useEffect(() => {
    if (pendingSymbol && holdings.some(h => h.symbol === pendingSymbol)) {
      setSymbol(pendingSymbol);
      setPendingSymbol(null);
    }
  }, [pendingSymbol, holdings]);

  // If the selected token doesn't support the current tab (e.g. picked a
  // non-stakeable token while on Stake), fall back to Send.
  useEffect(() => {
    const sel = holdings.find(h => h.symbol === symbol);
    if (!sel) return;
    if (tab === 'stake' && !sel.stakingEnabled) setTab('send');
    if (tab === 'unstake' && !(sel.stake > 0)) setTab('send');
    if (tab === 'delegate' && !canDelegate(sel)) setTab('send');
    // Open on whichever way this token can go.
    if (!(sel.stake > 0) && sel.delegationsOut > 0) setDelegMode('undelegate');
    else if (!(sel.delegationsOut > 0)) setDelegMode('delegate');
  }, [symbol, holdings]);

  // Keep the undelegate picker on one of this token's delegations.
  useEffect(() => {
    if (!symbolDelegations.some(d => d.to === undelegFrom)) setUndelegFrom(symbolDelegations[0]?.to ?? '');
  }, [symbol, delegations]);

  const submit = async () => {
    if (!selected) return;
    if (isNaN(parsed) || parsed <= 0) return setResult({ ok: false, msg: 'Enter a valid amount.' });
    if (parsed > max) return setResult({ ok: false, msg: `Amount exceeds available ${selected.symbol}.` });

    // Undelegating a whole delegation: send the sidechain's own string, not a float round-trip.
    const exactUndelegation = undelegating && undelegation && amount.trim() === undelegation.quantityRaw;
    const quantity = exactUndelegation ? undelegation!.quantityRaw : parsed.toFixed(selected.precision);
    let op: any[];
    let successMsg: string;

    if (tab === 'send') {
      const to = recipient.replace('@', '').trim().toLowerCase();
      if (!to) return setResult({ ok: false, msg: 'Enter a recipient account.' });
      // Hive-Engine only checks the name's format, so tokens sent to a typo that is not a real
      // account are gone. Wait for the existence check rather than racing its debounce.
      if (recipientValid !== true) return setResult({ ok: false, msg: 'Recipient account not found.' });
      // Exchanges never credit Hive-Engine tokens. No override.
      if (exchangeCheck) return setResult({ ok: false, msg: exchangeCheck.message });

      // Scam Shield: HE tokens are just as drainable as HIVE.
      const currentRisk = assessRecipient(to, trustedAccounts);
      if (currentRisk.level !== 'ok' && !riskAcknowledged) {
        setRisk(currentRisk);
        return setResult({ ok: false, msg: riskToastMessage(currentRisk) });
      }

      op = heTransferOp(username, selected.symbol, to, quantity, memo);
      successMsg = `Sent ${quantity} ${selected.symbol} to @${to}.`;
    } else if (tab === 'delegate' && delegMode === 'delegate') {
      const to = cleanRecipient;
      if (!to) return setResult({ ok: false, msg: 'Enter an account to delegate to.' });
      if (to === username.toLowerCase()) return setResult({ ok: false, msg: 'You cannot delegate to yourself.' });
      if (recipientValid !== true) return setResult({ ok: false, msg: 'Account not found.' });
      const currentRisk = assessRecipient(to, trustedAccounts);
      if (currentRisk.level !== 'ok' && !riskAcknowledged) {
        setRisk(currentRisk);
        return setResult({ ok: false, msg: riskToastMessage(currentRisk) });
      }
      op = heDelegateOp(username, selected.symbol, to, quantity);
      successMsg = `Delegated ${quantity} ${selected.symbol} to @${to}.`;
    } else if (tab === 'delegate') {
      if (!undelegation) return setResult({ ok: false, msg: 'Choose a delegation to take back.' });
      op = heUndelegateOp(username, selected.symbol, undelegation.to, quantity);
      const days = selected.undelegationCooldown;
      successMsg = `Undelegated ${quantity} ${selected.symbol} from @${undelegation.to}.` +
        (days > 0 ? ` It returns to your stake in ${days} day${days === 1 ? '' : 's'}.` : '');
    } else if (tab === 'stake') {
      op = heStakeOp(username, selected.symbol, quantity);
      successMsg = `Staked ${quantity} ${selected.symbol}.`;
    } else {
      op = heUnstakeOp(username, selected.symbol, quantity);
      successMsg = `Unstake of ${quantity} ${selected.symbol} started.`;
    }

    setBusy(true);
    setResult(null);
    const r = await broadcastKeychainOp(username, [op], 'Active', { acknowledgedRisk: riskAcknowledged });
    setBusy(false);
    // The account was switched while Keychain was open: this result belongs to the old one.
    if (userRef.current !== username) return;
    if (r.success) {
      setResult({ ok: true, msg: successMsg });
      if (tab === 'send') {
        const sentTo = recipient.replace('@', '').trim().toLowerCase();
        setHeRows(prev => [{ from: username.toLowerCase(), to: sentTo, symbol: selected.symbol, timestamp: Date.now(), memo, quantity,
          pending: true, after: newestHistoryTimestamp(prev) }, ...prev]);
        setRereadTry(0);
      }
      reset();
      onSuccess?.();
      // Refresh holdings so the available maxes reflect the new state (node lags a moment).
      setTimeout(() => { loadHoldings(); }, 3500);   // delegations re-read with it (effect on holdings)
    } else {
      setResult({ ok: false, msg: r.error || 'Transaction failed.' });
    }
  };

  // Full-card loader only on the first load: the refresh after a send keeps the card in place.
  if (loading && holdings.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex items-center justify-center gap-2 text-slate-400">
        <Loader size={15} className="animate-spin" />
        <span className="text-xs">Loading Hive-Engine tokens…</span>
      </div>
    );
  }
  if (holdings.length === 0) {
    return emptyText
      ? <div className="bg-white rounded-xl border border-slate-200 p-4 text-center text-xs text-slate-400">{emptyText}</div>
      : null;
  }

  const submitLabel = tab === 'send' ? 'Send Token' : tab === 'stake' ? 'Stake Token' : tab === 'unstake' ? 'Unstake Token'
    : delegMode === 'delegate' ? 'Delegate Token' : 'Undelegate Token';
  const submitDisabled = busy || !selected || isNaN(parsed) || parsed <= 0 ||
    (needsRecipient && (!recipient.trim() || recipientValid !== true)) ||
    (tab === 'send' && !!exchangeCheck) ||
    (undelegating && !undelegation);
  const availableLabel = tab === 'unstake' ? 'Staked' : tab === 'delegate' && delegMode === 'delegate' ? 'Available to delegate'
    : tab === 'delegate' ? 'Delegated' : 'Available';
  const cooldown = selected?.undelegationCooldown ?? 0;
  const cooldownText = cooldown > 0 ? `${cooldown} day${cooldown === 1 ? '' : 's'}` : "the token's cooldown";

  // Only show actions the selected token actually supports.
  const visibleTabs = TABS.filter(t =>
    t.key === 'send' ||
    (t.key === 'stake' && !!selected?.stakingEnabled) ||
    (t.key === 'unstake' && (selected?.stake ?? 0) > 0) ||
    (t.key === 'delegate' && canDelegate(selected))
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
      onFocusCapture={() => setWantHistory(true)} onPointerDownCapture={() => setWantHistory(true)}>
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-200 bg-purple-50/50">
        <Gamepad2 size={14} className="text-purple-600" />
        <span className="text-xs font-bold text-slate-800">Hive-Engine Tokens</span>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200">
        {visibleTabs.map(t => (
          <button key={t.key} onClick={() => switchTab(t.key)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors ${
              tab === t.key ? 'text-purple-600 border-b-2 border-purple-500 bg-purple-50/50' : 'text-slate-500 hover:text-slate-700'
            }`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      <div className="p-4 space-y-3">
        {/* Token selector */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Token</label>
          <select
            value={symbol}
            onChange={e => { setSymbol(e.target.value); setAmount(''); setResult(null); }}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all"
          >
            {holdings.map(h => (
              <option key={h.symbol} value={h.symbol}>
                {h.symbol} — {(fromStake ? h.stake : undelegating ? h.delegationsOut : h.balance).toFixed(Math.min(h.precision, 4))}{' '}
                {fromStake ? 'staked' : undelegating ? 'delegated' : 'available'}
              </option>
            ))}
          </select>
        </div>

        {tab === 'delegate' && (
          <div className="flex bg-slate-100 rounded-lg p-0.5">
            {(['delegate', 'undelegate'] as const).map(m => (
              <button key={m} type="button" onClick={() => switchDelegMode(m)}
                disabled={m === 'delegate' ? !(delegatable > 0) : !(selected && selected.delegationsOut > 0)}
                className={`flex-1 px-3 py-1.5 text-xs font-bold rounded-md transition-all disabled:opacity-40 ${delegMode === m ? 'bg-white shadow text-slate-800' : 'text-slate-500'}`}>
                {m === 'delegate' ? 'Delegate' : 'Undelegate'}
              </button>
            ))}
          </div>
        )}

        {tab === 'delegate' && delegMode === 'undelegate' && (
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Delegated to</label>
            {symbolDelegations.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                {delegations === null ? `Loading your ${symbol} delegations…` : `No ${symbol} delegations found.`}
              </p>
            ) : (
              <select value={undelegFrom} onChange={e => { setUndelegFrom(e.target.value); setAmount(''); setResult(null); }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all">
                {symbolDelegations.map(d => (
                  <option key={d.to} value={d.to}>@{d.to} — {d.quantity.toFixed(Math.min(selected?.precision ?? 3, 4))} {symbol}</option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* Recipient (send, and delegate-to) */}
        {needsRecipient && (
          <div>
            <RecipientField
              value={recipient}
              onChange={setRecipient}
              pastRecipients={pastRecipients}
              validating={validating}
              valid={recipientValid}
              settings={settings}
              accent="purple"
              label={tab === 'delegate' ? 'Delegate to' : undefined}
            />
            {tab === 'send' && exchangeCheck && (
              <div className="mt-2"><ExchangeNotice check={exchangeCheck} /></div>
            )}
            {risk && (
              <div className="mt-2">
                <ScamWarning risk={risk} acknowledged={riskAcknowledged} onAcknowledge={setRiskAcknowledged} />
              </div>
            )}
          </div>
        )}

        {/* Amount */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Amount</label>
          <input type="number" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.000" min="0" step="any"
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all" />
          <p className="text-[11px] text-slate-400 mt-1">
            {availableLabel}: {max.toFixed(Math.min(selected?.precision ?? 3, 6))} {symbol}
            <button type="button" onClick={() => setAmount(
              undelegating && undelegation ? undelegation.quantityRaw : String(max))} className="ml-2 text-purple-500 hover:underline font-semibold">Max</button>
          </p>
        </div>

        {/* Memo (send only) */}
        {tab === 'send' && (
          <MemoField value={memo} onChange={setMemo} lastMemo={lastMemo} check={null} exchange={null} accent="purple" />
        )}

        {tab === 'delegate' && (
          <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
            {delegMode === 'delegate'
              ? `Delegated ${symbol} leaves your stake but stays yours. Taking it back takes ${cooldownText}.`
              : `Undelegated ${symbol} returns to your stake, not your liquid balance, after ${cooldownText}.`}
          </p>
        )}

        {tab === 'unstake' && (
          <p className="text-[11px] text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
            Unstaking has a cooldown set by each token (often days to weeks) before tokens become liquid.
          </p>
        )}

        {result && (
          <div className={`text-xs text-center font-medium py-2 px-3 rounded-lg ${result.ok ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-600 border border-red-200'}`}>
            {result.msg}
          </div>
        )}

        <button type="button" onClick={submit} disabled={submitDisabled}
          className="w-full flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-sm font-semibold py-2.5 rounded-lg transition-colors">
          {busy ? <Loader size={15} className="animate-spin" /> : TABS.find(t => t.key === tab)?.icon}
          {busy ? 'Broadcasting…' : submitLabel}
        </button>
      </div>

      {tab === 'send' && wantHistory && (
        <RecentTokenSends rows={heRows} symbol={symbol} username={username}
          status={heLoad?.user !== username ? 'loading' : heLoad.ok ? 'ok' : 'failed'} />
      )}
    </div>
  );
};
