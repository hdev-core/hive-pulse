import React from 'react';
import { ShieldAlert, AlertTriangle, History } from 'lucide-react';
import { ExchangeCheck } from '../utils/exchanges';

interface MemoFieldProps {
  value: string;
  onChange: (v: string) => void;
  /** The memo last sent to this recipient, offered as a one-tap fill. */
  lastMemo: string | null;
  /** Exchange check for the current recipient and memo; null when there is nothing to say. */
  check: ExchangeCheck | null;
  /** Set when the recipient is an exchange, which makes the memo mandatory. */
  exchange: string | null;
  accent?: 'blue' | 'purple';
}

/**
 * Memo input shared by the HIVE/HBD and token send forms. It offers the memo last used with
 * this recipient (exchange deposit memos are long IDs people otherwise retype), and shows the
 * exchange memo check. The memo is never filled in automatically, so an old memo cannot go
 * out unseen.
 */
export const MemoField: React.FC<MemoFieldProps> = ({ value, onChange, lastMemo, check, exchange, accent = 'blue' }) => {
  const ring = accent === 'purple'
    ? 'focus:ring-purple-500/20 focus:border-purple-500'
    : 'focus:ring-blue-500/20 focus:border-blue-500';
  const offerLast = !!lastMemo && value.trim() !== lastMemo;
  const blocked = check?.level === 'block';

  return (
    <div>
      <label className="block text-xs font-semibold text-slate-600 mb-1">
        Memo{' '}
        {exchange
          ? <span className="font-semibold text-red-600">(required by {exchange})</span>
          : <span className="font-normal text-slate-400">(optional)</span>}
      </label>
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={exchange ? `Your ${exchange} deposit memo` : 'Add a note...'}
        className={`w-full px-3 py-2 bg-slate-50 border rounded-lg text-sm focus:outline-none focus:ring-2 ${ring} transition-all ${
          blocked ? 'border-red-300' : 'border-slate-200'
        }`}
      />
      {offerLast && (
        <button
          type="button"
          onClick={() => onChange(lastMemo!)}
          title={lastMemo!}
          className="mt-1.5 max-w-full flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] text-slate-600 transition-colors"
        >
          <History size={11} className="shrink-0" />
          <span className="shrink-0 font-semibold">Use last memo:</span>
          <span className="truncate font-mono">{lastMemo}</span>
        </button>
      )}
      {check && <div className="mt-2"><ExchangeNotice check={check} /></div>}
    </div>
  );
};

/** Red when the send is blocked, amber when it is only a caution. */
export const ExchangeNotice: React.FC<{ check: ExchangeCheck }> = ({ check }) => {
  const blocked = check.level === 'block';
  return (
    <div role={blocked ? 'alert' : undefined} className={`flex gap-2 rounded-lg border p-2.5 text-[11px] leading-relaxed ${
      blocked ? 'bg-red-50 border-red-300 text-red-700' : 'bg-amber-50 border-amber-300 text-amber-800'
    }`}>
      <span className="shrink-0 mt-0.5">{blocked ? <ShieldAlert size={14} /> : <AlertTriangle size={14} />}</span>
      <span>{check.message}</span>
    </div>
  );
};
