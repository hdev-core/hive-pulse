import React, { useState } from 'react';
import { AppSettings } from '../../types';
import { NotificationList } from '../NotificationList';
import { SupportersPanel } from '../SupportersPanel';
import { Bell, Heart } from 'lucide-react';

interface NotificationsViewProps {
  settings: AppSettings;
  allFrontends: any[];
}

type PulseSection = 'activity' | 'supporters';

export const StatsView: React.FC<NotificationsViewProps> = ({ settings, allFrontends }) => {
  const username = settings.rcUser;
  const [section, setSection] = useState<PulseSection>('activity');
  // Supporters reads up to ten history pages, so it is mounted only once it has been
  // opened. After that it stays mounted (hidden) like the activity list, so flipping
  // between the two keeps both lists and their scroll-independent state.
  const [supportersOpened, setSupportersOpened] = useState(false);

  if (!username) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 text-slate-400">
        <Bell size={32} className="opacity-25" />
        <p className="text-sm text-center px-6">No monitored user set. Log in or enter a username in Settings.</p>
      </div>
    );
  }

  const open = (s: PulseSection) => {
    setSection(s);
    if (s === 'supporters') setSupportersOpened(true);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex p-0.5 bg-slate-100 rounded-lg text-[11px] font-semibold">
        <button
          onClick={() => open('activity')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md transition-all ${
            section === 'activity' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          <Bell size={12} /> Activity
        </button>
        <button
          onClick={() => open('supporters')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md transition-all ${
            section === 'supporters' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          <Heart size={12} /> Supporters
        </button>
      </div>

      <div className={section === 'activity' ? '' : 'hidden'}>
        <NotificationList
          username={username}
          settings={settings}
          allFrontends={allFrontends}
        />
      </div>
      {supportersOpened && (
        <div className={section === 'supporters' ? '' : 'hidden'}>
          <SupportersPanel key={username} username={username} settings={settings} />
        </div>
      )}
    </div>
  );
};
