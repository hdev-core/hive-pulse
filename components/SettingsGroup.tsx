import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface SettingsGroupProps {
  id: string;
  title: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  /** Open this group and scroll to it, e.g. when the header's "Log in" lands here. */
  focus?: boolean;
  children: React.ReactNode;
}

/** One collapsible card in Settings. The body is hidden, not unmounted, when collapsed, so a
 *  half-typed custom frontend or node URL survives closing and reopening the group. */
export const SettingsGroup: React.FC<SettingsGroupProps> = ({ id, title, icon, defaultOpen = false, focus = false, children }) => {
  const [open, setOpen] = useState(defaultOpen || focus);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!focus) return;
    setOpen(true);
    ref.current?.scrollIntoView({ block: 'start' });
  }, [focus]);

  const bodyId = `settings-${id}`;
  return (
    <section ref={ref} className="bg-white rounded-xl border border-slate-200 shadow-sm scroll-mt-2">
      <h2>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-controls={bodyId}
          className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left"
        >
          <span className="flex items-center gap-2">
            {icon}
            <span className="font-semibold text-sm text-slate-800">{title}</span>
          </span>
          <ChevronDown size={16} className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      <div id={bodyId} hidden={!open} className="px-4 pb-4">
        {children}
      </div>
    </section>
  );
};
