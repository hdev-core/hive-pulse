import React from 'react';
import { ArrowRight, Loader } from 'lucide-react';
import { HeTransferRow } from '../utils/hiveEngineHelpers';

interface RecentTokenSendsProps {
  /** Token transfers this account signed, newest first. */
  rows: HeTransferRow[];
  loaded: boolean;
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

/** The selected token's recent sends, mirroring the HIVE/HBD History tab. */
export const recentSendsOf = (rows: HeTransferRow[], symbol: string, username: string, limit = LIMIT): HeTransferRow[] => {
  const me = username.toLowerCase();
  return rows
    .filter(r => r.symbol === symbol.toUpperCase() && r.from.toLowerCase() === me)
    .slice(0, limit);
};

export const RecentTokenSends: React.FC<RecentTokenSendsProps> = ({ rows, loaded, symbol, username }) => {
  const recent = React.useMemo(() => recentSendsOf(rows, symbol, username), [rows, symbol, username]);
  return (
    <div className="border-t border-slate-200">
      <p className="px-4 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Recent {symbol} sends</p>
      {!loaded && recent.length === 0 ? (
        <div className="py-4 flex justify-center"><Loader size={16} className="animate-spin text-slate-300" /></div>
      ) : recent.length === 0 ? (
        <p className="px-4 pb-4 text-xs text-slate-400">No {symbol} sends in your recent history.</p>
      ) : (
        <>
          <div className="divide-y divide-slate-100">
            {recent.map((r, i) => (
              <div key={`${r.to}-${r.timestamp}-${i}`} className="flex items-center gap-3 px-4 py-2.5">
                <div className="p-1.5 rounded-full bg-red-50"><ArrowRight size={12} className="text-red-500" /></div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">To @{r.to}</p>
                  {r.memo && <p className="text-[10px] text-slate-400 truncate italic">"{r.memo}"</p>}
                  <p className="text-[10px] text-slate-400">{formatDate(r.timestamp)}</p>
                </div>
                {r.quantity && <span className="text-xs font-bold text-red-500 shrink-0">-{r.quantity} {r.symbol}</span>}
              </div>
            ))}
          </div>
          {/* Read from Hive, where the transfer is signed; Hive-Engine applies it afterwards and
              can still refuse it (insufficient balance, a blacklisted recipient). */}
          <p className="px-4 py-2 text-[10px] text-slate-400 border-t border-slate-100">
            Read from your Hive account history. A transfer Hive-Engine refused still appears here.
          </p>
        </>
      )}
    </div>
  );
};
