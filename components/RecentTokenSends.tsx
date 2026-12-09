import React from 'react';
import { ArrowRight, Loader } from 'lucide-react';
import { HeTransferRow } from '../utils/hiveEngineHelpers';

interface RecentTokenSendsProps {
  /** Token transfers this account signed, newest first. */
  rows: HeTransferRow[];
  status: 'loading' | 'ok' | 'failed';
  symbol: string;
  username: string;
}

const LIMIT = 8;

const formatDate = (ms?: number) => {
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' +
    d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};

/**
 * The signed quantity for display: trailing zeros trimmed, at most 8 decimals. Anything that
 * is not a positive finite number (Hive-Engine refuses those) shows as "?" rather than as a
 * misleading debit like "--5".
 */
export const formatQuantity = (q?: string): string => {
  const n = Number(q);
  if (!q || !Number.isFinite(n) || n <= 0) return '?';
  return n.toLocaleString('en-US', { maximumFractionDigits: 8, useGrouping: false });
};

/** The selected token's recent sends, mirroring the HIVE/HBD History tab. */
export const recentSendsOf = (rows: HeTransferRow[], symbol: string, username: string, limit = LIMIT): HeTransferRow[] => {
  const me = username.toLowerCase();
  const sym = symbol.toUpperCase();
  return rows
    .filter(r => r.symbol.toUpperCase() === sym && r.from.toLowerCase() === me)
    .slice(0, limit);
};

export const RecentTokenSends: React.FC<RecentTokenSendsProps> = ({ rows, status, symbol, username }) => {
  const recent = React.useMemo(() => recentSendsOf(rows, symbol, username), [rows, symbol, username]);
  return (
    <div className="border-t border-slate-200">
      <p className="px-4 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Recent {symbol} sends</p>
      {recent.length > 0 && (
        // Above the rows, not under them: the list is what was signed on Hive, and Hive-Engine
        // applies a transfer afterwards and can still refuse it.
        <p className="px-4 pb-1.5 text-[10px] text-amber-700">
          As signed on Hive. Hive-Engine can still refuse a transfer, for example on a low balance.
        </p>
      )}
      {status === 'loading' && recent.length === 0 ? (
        <div className="py-4 flex justify-center"><Loader size={16} className="animate-spin text-slate-300" /></div>
      ) : status === 'failed' && recent.length === 0 ? (
        <p className="px-4 pb-4 text-xs text-red-500">Couldn't load your recent sends. Try again later.</p>
      ) : recent.length === 0 ? (
        <p className="px-4 pb-4 text-xs text-slate-400">No {symbol} sends in your recent history.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {recent.map((r, i) => (
            <div key={`${r.to}-${r.timestamp}-${i}`} className="flex items-center gap-3 px-4 py-2.5">
              <div className="p-1.5 rounded-full bg-red-50"><ArrowRight size={12} className="text-red-500" /></div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-slate-800 truncate">
                  To @{r.to}
                  {r.pending && (
                    <span className="ml-1.5 text-[9px] font-bold px-1 py-0.5 rounded bg-amber-100 text-amber-700 align-middle">PENDING</span>
                  )}
                  {r.unconfirmed && (
                    <span title="Not in your history yet; still checking every two minutes. Check a block explorer before sending again."
                      className="ml-1.5 text-[9px] font-bold px-1 py-0.5 rounded bg-red-100 text-red-700 align-middle">NOT CONFIRMED</span>
                  )}
                </p>
                {r.memo && <p className="text-[10px] text-slate-400 truncate italic">"{r.memo}"</p>}
                <p className="text-[10px] text-slate-400">{formatDate(r.timestamp)}</p>
              </div>
              <span className="text-xs font-bold text-red-500 shrink-0">-{formatQuantity(r.quantity)} {r.symbol}</span>
            </div>
          ))}
        </div>
      )}
      {status === 'failed' && recent.length > 0 && (
        <p className="px-4 py-2 text-[10px] text-red-500 border-t border-slate-100">Couldn't refresh; this list may be out of date.</p>
      )}
    </div>
  );
};
