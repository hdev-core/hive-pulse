import React from 'react';
import { Copy, Check } from 'lucide-react';
import { FrontendConfig, FrontendId } from '../types';
import { FrontendIcon } from './FrontendIcon';

interface FrontendCardProps {
  config: FrontendConfig;
  isActive: boolean;
  // Custom frontends carry a generated string id, not a FrontendId — matching
  // FrontendConfig.id and every handler this is wired to.
  onSwitch: (id: FrontendId | string) => void;
  // Present only when the current tab is a Hive page, i.e. there is something to link to.
  onCopyLink?: () => void;
  copied?: boolean;
}

// A compact tile: icon + name to switch, and a copy-link button that replaced the old Share tab.
export const FrontendCard: React.FC<FrontendCardProps> = ({ config, isActive, onSwitch, onCopyLink, copied }) => (
  <div
    className={`flex items-center rounded-lg border transition-all
      ${isActive ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-slate-200 hover:border-blue-400 hover:shadow-sm'}`}
  >
    <button
      onClick={() => onSwitch(config.id)}
      disabled={isActive}
      title={isActive ? `You are on ${config.name}` : `Open on ${config.name}`}
      className={`flex-1 min-w-0 flex items-center gap-2 pl-2 py-2 text-left ${isActive ? 'cursor-default' : 'active:scale-[0.98]'}`}
    >
      <FrontendIcon id={config.id} color={config.color} logoUrl={config.logoUrl} size={20} className="shrink-0" />
      <span className={`text-[13px] font-semibold truncate ${isActive ? 'text-emerald-800' : 'text-slate-800'}`}>
        {config.name}
      </span>
      {isActive && <span className="sr-only">(current)</span>}
    </button>
    {onCopyLink && (
      <button
        onClick={onCopyLink}
        title={copied ? 'Link copied' : `Copy this page's ${config.name} link`}
        aria-label={`Copy ${config.name} link`}
        className={`p-1.5 mr-1 rounded-md shrink-0 transition-colors
          ${copied ? 'bg-green-100 text-green-700' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'}`}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    )}
  </div>
);
