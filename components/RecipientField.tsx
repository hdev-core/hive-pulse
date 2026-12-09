import React, { useState, useEffect } from 'react';
import { Loader, CheckCircle, XCircle } from 'lucide-react';
import { AppSettings } from '../types';
import { lookupHiveAccounts } from '../utils/hiveHelpers';
import { isKnownBadActor, isWatchlisted } from '../utils/scamShield';

/**
 * One row of the recipient autocomplete. Scam accounts are flagged here rather than only
 * after selection — the cheapest moment to stop a bad send is before it is even typed in
 * full, and a search result list is exactly where a lookalike gets picked by mistake.
 */
const SuggestionRow: React.FC<{ name: string; onPick: (n: string) => void }> = ({ name, onPick }) => {
  const scam = isKnownBadActor(name);
  const watch = !scam && isWatchlisted(name);
  return (
    <button
      type="button"
      // onMouseDown: fires before the input's blur, so the click lands.
      onMouseDown={() => onPick(name)}
      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm ${
        scam ? 'text-red-600 hover:bg-red-50'
        : watch ? 'text-amber-700 hover:bg-amber-50'
        : 'text-slate-700 hover:bg-slate-50'
      }`}
    >
      <span className={scam || watch ? 'font-semibold' : ''}>@{name}</span>
      {scam && (
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700 shrink-0">SCAM</span>
      )}
      {watch && (
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 shrink-0">WATCH</span>
      )}
    </button>
  );
};

interface RecipientFieldProps {
  value: string;
  onChange: (v: string) => void;
  /** Accounts this user has sent to before, most recent first. */
  pastRecipients: string[];
  validating: boolean;
  valid: boolean | null;
  settings: AppSettings;
  /** Focus ring colour: the HIVE/HBD form is blue, the token form purple. */
  accent?: 'blue' | 'purple';
  label?: string;
}

/**
 * Recipient input with two suggestion lists: accounts sent to before, then a live prefix
 * search across all Hive accounts. Shared by the HIVE/HBD and the Hive-Engine token forms.
 */
export const RecipientField: React.FC<RecipientFieldProps> = ({
  value, onChange, pastRecipients, validating, valid, settings, accent = 'blue', label = 'Recipient',
}) => {
  const [open, setOpen] = useState(false);
  const query = value.replace('@', '').trim().toLowerCase();

  const known = React.useMemo(
    () => pastRecipients.filter(a => !query || a.startsWith(query)).slice(0, 5),
    [query, pastRecipients]
  );

  const [lookupResults, setLookupResults] = useState<string[]>([]);
  useEffect(() => {
    if (query.length < 2) { setLookupResults([]); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      const names = await lookupHiveAccounts(query, 8, settings);
      if (!cancelled) setLookupResults(names.filter(n => !known.includes(n)));
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, known]);

  const pick = (n: string) => { onChange(n); setOpen(false); };
  const ring = accent === 'purple'
    ? 'focus:ring-purple-500/20 focus:border-purple-500'
    : 'focus:ring-blue-500/20 focus:border-blue-500';

  return (
    <div>
      <label className="block text-xs font-semibold text-slate-600 mb-1">{label}</label>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">@</span>
        <input
          type="text"
          value={value}
          onChange={e => { onChange(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          autoComplete="off"
          placeholder="hive-username"
          className={`w-full pl-7 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 ${ring} transition-all`}
        />
        <span className="absolute right-2.5 top-1/2 -translate-y-1/2">
          {validating && <Loader size={14} className="animate-spin text-slate-400" />}
          {!validating && valid === true  && <CheckCircle size={14} className="text-green-500" />}
          {!validating && valid === false && <XCircle size={14} className="text-red-400" />}
        </span>

        {open && (known.length > 0 || lookupResults.length > 0) && (
          <div className="absolute z-20 left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden max-h-60 overflow-y-auto">
            {known.length > 0 && (
              <>
                <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Sent to before
                </p>
                {known.map(s => <SuggestionRow key={`k-${s}`} name={s} onPick={pick} />)}
              </>
            )}
            {lookupResults.length > 0 && (
              <>
                <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400 border-t border-slate-100">
                  Hive accounts
                </p>
                {lookupResults.map(s => <SuggestionRow key={`l-${s}`} name={s} onPick={pick} />)}
              </>
            )}
          </div>
        )}
      </div>
      {valid === false && <p className="text-[11px] text-red-400 mt-1">Account not found on Hive</p>}
    </div>
  );
};
