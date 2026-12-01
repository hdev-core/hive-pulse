
import React from 'react';
import { AppView } from '../types';
import {
  ArrowLeftRight, MessageCircle, Bell, Wallet, Sparkles
} from 'lucide-react';

interface BottomNavProps {
  currentView: AppView;
  setCurrentView: (view: AppView) => void;
  unreadMessages: number | null;
}

export const BottomNav: React.FC<BottomNavProps> = ({ currentView, setCurrentView, unreadMessages }) => {
  // Settings lives behind the header gear and Share is a copy button on each Switch tile,
  // which leaves five tabs wide enough for readable labels.
  const navItems = [
    { id: AppView.SWITCHER,      icon: ArrowLeftRight, label: 'Switch' },
    { id: AppView.NOTIFICATIONS, icon: Bell,           label: 'Pulse' },
    { id: AppView.CHAT,          icon: MessageCircle,  label: 'Chat' },
    { id: AppView.WALLET,        icon: Wallet,         label: 'Wallet' },
    { id: AppView.TRENDING,      icon: Sparkles,       label: 'Feed' },
  ];

  return (
    <nav className="bg-white border-t border-slate-200 flex justify-between px-1 pt-1 pb-1.5 sticky bottom-0 z-30">
      {navItems.map((item) => (
        <button
          key={item.id}
          onClick={() => setCurrentView(item.id)}
          className={`
            flex flex-col items-center gap-0.5 flex-1 py-1 px-0.5 rounded-lg transition-colors relative
            ${currentView === item.id ? 'text-blue-600 bg-blue-50' : 'text-slate-400 hover:text-slate-600 hover:bg-slate-50'}
          `}
        >
          <item.icon size={18} strokeWidth={currentView === item.id ? 2.5 : 2} />
          <span className="text-[11px] font-medium leading-none">{item.label}</span>
          
          {/* Unread Badge for Chat */}
          {item.id === AppView.CHAT && unreadMessages !== null && unreadMessages > 0 && (
             <span className="absolute top-1 right-2 w-2 h-2 bg-red-500 rounded-full ring-2 ring-white"></span>
          )}
        </button>
      ))}
    </nav>
  );
};
