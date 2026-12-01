import React from 'react';
import { PanelRight, LogOut, LogIn, ThumbsUp, Zap, Settings } from 'lucide-react';
import { AccountStats, SavedAccount } from '../types';
import { AccountSwitcherDropdown } from './AccountSwitcherDropdown';
import { Tooltip } from './Tooltip';
import { IS_TOOLBAR_POPUP } from '../utils/surface';

declare const chrome: any;

interface HeaderProps {
  username?: string | null;
  onLoginClick?: () => void;
  onLogoutClick?: () => void;
  onSettingsClick?: () => void;
  settingsActive?: boolean;
  stats?: AccountStats | null;
  savedAccounts?: SavedAccount[];
  activeUsername?: string | null;
  onSwitchAccount?: (username: string) => void;
  onRemoveAccount?: (username: string) => void;
  onAddAccount?: () => void;
}

// One compact pill per resource, so the header stays a single row instead of the old three
// (price ticker, title bar, gauge deck). The pill itself opens the definition: a separate
// "?" button per pill pushed the row past 380px for usernames of about 12 characters,
// clipping the side-panel button.
const StatPill: React.FC<{ icon: React.ReactNode; value: number; isLow: boolean; term: string; definition: string }> =
  ({ icon, value, isLow, term, definition }) => (
    <Tooltip term={term} definition={definition} position="bottom" childrenAreTrigger>
      <span className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-semibold border cursor-help shrink-0
        ${isLow ? 'bg-red-50 border-red-200 text-red-600' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
        {icon}
        <span className="sr-only">{term}</span>
        {value.toFixed(0)}%
      </span>
    </Tooltip>
  );

export const Header: React.FC<HeaderProps> = ({ username, onLoginClick, onLogoutClick, onSettingsClick, settingsActive, stats, savedAccounts, activeUsername, onSwitchAccount, onRemoveAccount, onAddAccount }) => {
  const openSidePanel = () => {
    // Chrome: side panel API
    if (typeof chrome !== 'undefined' && chrome.sidePanel) {
      chrome.windows.getCurrent((window: any) => {
         chrome.sidePanel.open({ windowId: window.id });
      });
      return;
    }
    // Firefox: sidebar action
    const ff = (globalThis as any).browser;
    if (ff?.sidebarAction) {
      ff.sidebarAction.toggle();
      return;
    }
    alert("Side panel not supported in this browser version.");
  };

  const iconBtn = 'p-1.5 rounded-md transition-colors';

  return (
    <header className="sticky top-0 z-20 bg-white border-b border-slate-200 shadow-sm px-3 h-11 flex items-center gap-2 shrink-0">
      <img
        src="/icon.png"
        alt="HivePulse"
        title="HivePulse"
        className="w-6 h-6 object-contain shrink-0"
        onError={(e) => {
          const target = e.target as HTMLImageElement;
          target.src = '/icon.svg';
          target.onerror = null;
        }}
      />

      {stats && (
        <div className="flex items-center gap-1">
          <StatPill
            icon={<ThumbsUp size={10} />}
            value={stats.vp.percentage}
            isLow={stats.vp.isLow}
            term="Voting Power (VP)"
            definition="Your influence to upvote content and earn curation rewards. Depletes when you vote and regenerates to 100% over 5 days."
          />
          <StatPill
            icon={<Zap size={10} fill="currentColor" />}
            value={stats.rc.percentage}
            isLow={stats.rc.isLow}
            term="Resource Credits (RC)"
            definition="Required to post, comment, vote, and transact on Hive. Regenerates over 5 days. If critically low, wait before posting."
          />
        </div>
      )}

      <div className="ml-auto min-w-0 flex items-center gap-1">
        {username && savedAccounts && savedAccounts.length > 0 && onSwitchAccount && onRemoveAccount && onAddAccount ? (
          <AccountSwitcherDropdown
            savedAccounts={savedAccounts}
            activeUsername={activeUsername ?? null}
            onSwitch={onSwitchAccount}
            onRemove={onRemoveAccount}
            onAddAccount={onAddAccount}
          />
        ) : username ? (
          <div className="min-w-0 flex items-center gap-1 bg-slate-50 pl-2 pr-1 py-1 rounded-full border border-slate-100">
            <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" />
            <span className="text-xs font-semibold text-slate-700 min-w-0 max-w-[90px] truncate" title={username}>
              @{username}
            </span>
            <button
              onClick={onLogoutClick}
              className="text-slate-400 hover:text-red-500 hover:bg-red-50 p-1 rounded-full transition-all"
              title="Logout"
            >
              <LogOut size={12} />
            </button>
          </div>
        ) : (
          <button
            onClick={onLoginClick}
            className="flex items-center gap-1 bg-blue-50 hover:bg-blue-100 text-blue-600 px-2 py-1 rounded-full text-xs font-semibold transition-colors border border-blue-100"
          >
            <LogIn size={12} />
            <span>Log in</span>
          </button>
        )}

        <button
          onClick={onSettingsClick}
          className={`${iconBtn} shrink-0 ${settingsActive ? 'text-blue-600 bg-blue-50' : 'text-slate-400 hover:text-blue-600 hover:bg-slate-100'}`}
          title="Settings"
          aria-label="Settings"
        >
          <Settings size={17} />
        </button>
        {IS_TOOLBAR_POPUP && (
          <button
            onClick={openSidePanel}
            className={`${iconBtn} shrink-0 text-slate-400 hover:text-blue-600 hover:bg-slate-100`}
            title="Open in Side Panel"
            aria-label="Open in Side Panel"
          >
            <PanelRight size={17} />
          </button>
        )}
      </div>
    </header>
  );
};
