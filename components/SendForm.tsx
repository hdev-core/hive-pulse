import React, { useState, useEffect, useCallback } from 'react';
import { Send, QrCode, History, ArrowRight, ArrowLeft, Loader, RefreshCw } from 'lucide-react';
import { AppSettings, TransferRecord } from '../types';
import { validateHiveAccount, fetchTransferHistory, fetchSentTransfers, transferRecipients } from '../utils/hiveHelpers';
import { requestKeychainTransfer } from '../utils/keychainHelpers';
import { assessRecipient, RiskAssessment, riskToastMessage } from '../utils/scamShield';
import { ScamWarning } from './ScamWarning';
import { RecipientField } from './RecipientField';
import { MemoField } from './MemoField';
import { checkExchangeTransfer, exchangeFor, isDepositAccount, lastMemoTo, memoIsPerOrder } from '../utils/exchanges';

type Tab = 'send' | 'receive' | 'history';

interface SendFormProps {
  username: string;
  balances: { hive: number; hbd: number };
  settings: AppSettings;
  onSuccess?: () => void;
  focusSignal?: { currency?: 'HIVE' | 'HBD'; nonce: number };
}

export const SendForm: React.FC<SendFormProps> = ({ username, balances, settings, onSuccess, focusSignal }) => {
  const [tab, setTab] = useState<Tab>('send');

  // Send state
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<'HIVE' | 'HBD'>('HIVE');
  const [memo, setMemo] = useState('');
  const [validating, setValidating] = useState(false);
  const [recipientValid, setRecipientValid] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; msg: string } | null>(null);

  // History state
  const [history, setHistory] = useState<TransferRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<number | null>(null);

  // Scam Shield state
  const [risk, setRisk] = useState<RiskAssessment | null>(null);
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);

  // Transfers this account sent, from its last 1,000 transfers. The History tab's 20 are not
  // enough: on an account that receives daily payouts they can all be incoming. Read on the
  // first interaction with the form, not on mount: wallet panels are hidden rather than
  // unmounted, so a mount-time read would cost a 1,000-op call on every wallet open. Until it
  // loads, or if it fails, the History page stands in.
  const [wantSent, setWantSent] = useState(false);
  const [sent, setSent] = useState<TransferRecord[] | null>(null);
  useEffect(() => { setWantSent(false); setSent(null); }, [username]);
  useEffect(() => {
    if (!wantSent) return;
    let cancelled = false;
    fetchSentTransfers(username, settings).then(r => { if (!cancelled && r) setSent(r); });
    return () => { cancelled = true; };
  }, [wantSent, username]);
  const sentRecords = sent ?? history;

  // Everyone this account has actually paid, most recent first. Doubles as the autocomplete
  // source and as the "trusted" set for the impersonation check — a near-miss of someone
  // you have already paid is exactly the attack the shield exists to catch.
  const pastRecipients = React.useMemo(() => transferRecipients(sentRecords, username), [username, sentRecords]);

  const trustedAccounts = React.useMemo(
    () => [username.toLowerCase(), ...pastRecipients],
    [username, pastRecipients]
  );

  // Pull transfer history up-front (not just when the History tab opens) so the shield has
  // a trusted set to compare against on the very first send.
  useEffect(() => { loadHistory(); }, [username]);

  // A new recipient always needs a fresh acknowledgement. A late-arriving trusted set does
  // not, unless it changes what the warning is about (handled where the risk is computed).
  const riskKey = React.useRef('');
  useEffect(() => { setRiskAcknowledged(false); riskKey.current = ''; }, [recipient]);

  // Validate recipient with debounce
  useEffect(() => {
    setRecipientValid(null);
    if (!recipient.trim() || recipient.trim().length < 3) { setRisk(null); return; }

    // Risk is local and synchronous — surface it immediately, don't wait on the network.
    const next = assessRecipient(recipient, trustedAccounts);
    const key = `${next.level}:${next.kind}:${next.similarTo ?? ''}`;
    if (key !== riskKey.current) { riskKey.current = key; setRiskAcknowledged(false); }
    setRisk(next);

    const t = setTimeout(async () => {
      setValidating(true);
      const clean = recipient.replace('@', '').trim().toLowerCase();
      const valid = await validateHiveAccount(clean, settings);
      setRecipientValid(valid);
      setValidating(false);
    }, 600);
    return () => clearTimeout(t);
  }, [recipient, trustedAccounts]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setHistoryError(null);
    setNextCursor(null);
    try {
      const { records, nextCursor: cursor } = await fetchTransferHistory(username, settings);
      setHistory(records);
      setNextCursor(cursor);
    } catch (e: any) {
      setHistoryError(e?.message || 'Failed to load history');
    } finally {
      setLoadingHistory(false);
    }
  }, [username]);

  const loadMore = useCallback(async () => {
    if (nextCursor === null) return;
    setLoadingMore(true);
    try {
      const { records, nextCursor: cursor } = await fetchTransferHistory(username, settings, nextCursor);
      setHistory(prev => [...prev, ...records]);
      setNextCursor(cursor);
    } catch (e: any) {
      setHistoryError(e?.message || 'Failed to load more');
    } finally {
      setLoadingMore(false);
    }
  }, [username, nextCursor]);

  useEffect(() => {
    if (tab === 'history') loadHistory();
  }, [tab]);

  // Jump to the Send tab and preselect a currency when an asset-row pill is tapped.
  useEffect(() => {
    if (!focusSignal) return;
    setTab('send');
    setSendResult(null);
    if (focusSignal.currency) setCurrency(focusSignal.currency);
  }, [focusSignal?.nonce]);

  const availableBalance = currency === 'HIVE' ? balances.hive : balances.hbd;

  const cleanRecipient = recipient.replace('@', '').trim().toLowerCase();
  // A withdrawal wallet takes no deposits at all, so it gets no "memo required" label.
  const exchange = isDepositAccount(cleanRecipient) ? exchangeFor(cleanRecipient) : null;
  const exchangeCheck = checkExchangeTransfer(cleanRecipient, memo, currency);
  const lastMemo = React.useMemo(
    () => memoIsPerOrder(cleanRecipient) ? null : lastMemoTo(sentRecords, username, cleanRecipient),
    [sentRecords, username, cleanRecipient]
  );

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendResult(null);
    const clean = recipient.replace('@', '').trim().toLowerCase();
    const parsed = parseFloat(amount);
    if (!clean || !parsed || parsed <= 0) return;
    if (parsed > availableBalance) {
      setSendResult({ ok: false, msg: 'Amount exceeds available balance.' });
      return;
    }
    // Exchange memo guard: no override. A memo-less deposit is credited to nobody.
    if (exchangeCheck?.level === 'block') {
      setSendResult({ ok: false, msg: exchangeCheck.message });
      return;
    }
    // Scam Shield: never sign a flagged transfer the user has not explicitly accepted.
    const currentRisk = assessRecipient(clean, trustedAccounts);
    if (currentRisk.level !== 'ok' && !riskAcknowledged) {
      setRisk(currentRisk);
      setSendResult({ ok: false, msg: riskToastMessage(currentRisk) });
      return;
    }

    setSending(true);
    const formattedAmount = parsed.toFixed(3);
    // Exchanges match the memo exactly; a pasted trailing space would not match.
    const sentMemo = exchange ? memo.trim() : memo;
    const result = await requestKeychainTransfer(
      username, clean, formattedAmount, sentMemo, currency,
      { acknowledgedRisk: riskAcknowledged }
    );
    setSendResult({ ok: result.success, msg: result.success ? `Sent ${formattedAmount} ${currency} to @${clean}` : (result.error || 'Transfer failed.') });
    if (result.success) {
      // Suggest this recipient and memo next time without waiting for a history reload.
      // Before the 1,000-op read lands, `sent` stays null so the History fallback still applies.
      setSent(prev => prev && [{ trxId: '', timestamp: '', from: username, to: clean, amount: `${formattedAmount} ${currency}`, memo: sentMemo }, ...prev]);
      setRecipient('');
      setAmount('');
      setMemo('');
      if (onSuccess) onSuccess();
    }
    setSending(false);
  };

  const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: 'send',    label: 'Send',    icon: <Send size={13} /> },
    { key: 'receive', label: 'Receive', icon: <QrCode size={13} /> },
    { key: 'history', label: 'History', icon: <History size={13} /> },
  ];

  const formatDate = (ts: string) => {
    const d = new Date(ts + 'Z');
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' +
      d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Tabs */}
      <div className="flex border-b border-slate-200">
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => { setTab(t.key); setSendResult(null); setHistoryError(null); }}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors ${
              tab === t.key
                ? 'text-blue-600 border-b-2 border-blue-500 bg-blue-50/50'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {/* Send tab */}
      {tab === 'send' && (
        <form onSubmit={handleSend} className="p-4 space-y-3"
          onFocusCapture={() => setWantSent(true)} onPointerDownCapture={() => setWantSent(true)}>
          <RecipientField
            value={recipient}
            onChange={setRecipient}
            pastRecipients={pastRecipients}
            validating={validating}
            valid={recipientValid}
            settings={settings}
          />

          {risk && (
            <ScamWarning
              risk={risk}
              acknowledged={riskAcknowledged}
              onAcknowledge={setRiskAcknowledged}
            />
          )}

          {/* Amount + Token */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Amount</label>
            <div className="flex gap-2">
              <input
                type="number"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder="0.000"
                min="0.001"
                step="0.001"
                className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
              <div className="flex bg-slate-100 rounded-lg p-0.5">
                {(['HIVE', 'HBD'] as const).map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCurrency(c)}
                    className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all ${currency === c ? 'bg-white shadow text-slate-800' : 'text-slate-500'}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              Available: {availableBalance.toFixed(3)} {currency}
              <button type="button" onClick={() => setAmount(availableBalance.toFixed(3))} className="ml-2 text-blue-500 hover:underline font-semibold">Max</button>
            </p>
          </div>

          {/* Memo */}
          <MemoField
            value={memo}
            onChange={setMemo}
            lastMemo={lastMemo}
            check={exchangeCheck}
            exchange={exchange}
          />

          {sendResult && (
            <div className={`text-xs text-center font-medium py-2 px-3 rounded-lg ${sendResult.ok ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-600 border border-red-200'}`}>
              {sendResult.msg}
            </div>
          )}

          <button
            type="submit"
            disabled={sending || !recipient.trim() || !amount || recipientValid === false || exchangeCheck?.level === 'block'}
            className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold py-2.5 rounded-lg transition-colors"
          >
            {sending ? <Loader size={15} className="animate-spin" /> : <Send size={15} />}
            {sending ? 'Sending…' : `Send ${currency}`}
          </button>
        </form>
      )}

      {/* Receive tab */}
      {tab === 'receive' && (
        <div className="p-6 flex flex-col items-center gap-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center w-full">
            <p className="text-xs text-slate-500 mb-1 uppercase tracking-wide font-semibold">Your Hive address</p>
            <p className="text-xl font-bold text-slate-800">@{username}</p>
          </div>
          <p className="text-xs text-slate-500 text-center">
            Share your username with anyone to receive HIVE or HBD. Hive accounts are human-readable — there are no long wallet addresses.
          </p>
          <button
            onClick={() => navigator.clipboard.writeText(username)}
            className="flex items-center gap-2 px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-600 text-xs font-semibold rounded-lg transition-colors border border-blue-200"
          >
            Copy username
          </button>
        </div>
      )}

      {/* History tab */}
      {tab === 'history' && (
        <div className="flex flex-col">
          <div className="flex items-center justify-between px-4 py-2 border-b border-slate-100">
            <span className="text-xs font-semibold text-slate-600">Recent transfers</span>
            <button onClick={loadHistory} disabled={loadingHistory} className="text-slate-400 hover:text-slate-600 p-1 rounded transition-colors">
              <RefreshCw size={13} className={loadingHistory ? 'animate-spin' : ''} />
            </button>
          </div>
          {loadingHistory ? (
            <div className="py-8 flex justify-center"><Loader size={20} className="animate-spin text-slate-300" /></div>
          ) : historyError ? (
            <div className="py-6 px-4 text-center text-xs text-red-500 bg-red-50 rounded-lg m-4 border border-red-100 break-all">{historyError}</div>
          ) : history.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No transfers found</div>
          ) : (
            <div className="max-h-[320px] overflow-y-auto divide-y divide-slate-100">
              {history.map((tx, i) => {
                const isOut = tx.from === username;
                return (
                  <div key={i} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 transition-colors">
                    <div className={`p-1.5 rounded-full ${isOut ? 'bg-red-50' : 'bg-green-50'}`}>
                      {isOut
                        ? <ArrowRight size={13} className="text-red-500" />
                        : <ArrowLeft size={13} className="text-green-500" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-slate-800 truncate">
                        {isOut ? `To @${tx.to}` : `From @${tx.from}`}
                      </p>
                      {tx.memo && <p className="text-[10px] text-slate-400 truncate italic">"{tx.memo}"</p>}
                      <p className="text-[10px] text-slate-400">{formatDate(tx.timestamp)}</p>
                    </div>
                    <span className={`text-xs font-bold shrink-0 ${isOut ? 'text-red-500' : 'text-green-600'}`}>
                      {isOut ? '-' : '+'}{tx.amount}
                    </span>
                  </div>
                );
              })}
              {nextCursor !== null && (
                <div className="px-4 py-3 flex justify-center">
                  <button
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50 transition-colors"
                  >
                    {loadingMore ? <Loader size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                    {loadingMore ? 'Loading…' : 'Load more'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
