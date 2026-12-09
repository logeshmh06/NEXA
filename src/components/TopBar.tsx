import React from 'react';
import { Globe, ShieldCheck } from 'lucide-react';
import { AssistantMode, ShortcutsConfig, StudioView } from '../core/types';

interface TopBarProps {
  appName: string;
  accentColor: string;
  activeView: StudioView;
  assistantMode: AssistantMode;
  shortcuts: ShortcutsConfig;
  onSelectMode: (mode: AssistantMode) => void;
  onSelectView: (view: StudioView) => void;
  onEnterFloatingMode: () => void;
}

const NAV_ITEMS: Array<{ view: StudioView; label: string }> = [
  { view: 'home', label: 'Home' },
  { view: 'studio', label: 'Character Studio' },
  { view: 'assistant', label: 'Assistant' },
  { view: 'shortcuts', label: 'Shortcuts' },
  { view: 'settings', label: 'Settings' },
];

export const TopBar: React.FC<TopBarProps> = ({
  appName,
  accentColor,
  activeView,
  assistantMode,
  shortcuts,
  onSelectMode,
  onSelectView,
  onEnterFloatingMode,
}) => {
  return (
    <header className="relative z-20 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 px-4 sm:px-6 py-2.5 border-b border-white/[0.08] bg-[#0b0f17]">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => onSelectView('home')}
          className="font-display text-lg font-semibold tracking-tight text-[#f4f6fa] hover:opacity-85 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          {appName || 'NEXA'}
        </button>

        {/* Compact Offline / Online Segmented Toggle */}
        <div
          role="group"
          aria-label="Assistant mode"
          className="inline-flex items-center rounded-xl border border-white/10 bg-[#121826] p-0.5 shrink-0"
        >
          <button
            type="button"
            onClick={() => onSelectMode('offline')}
            aria-pressed={assistantMode === 'offline'}
            title={`Offline Desktop Companion (${shortcuts.offlineAssistant.combo})`}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              assistantMode === 'offline'
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Offline</span>
            <span className="hidden lg:inline text-[10px] opacity-70">{shortcuts.offlineAssistant.combo}</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectMode('online')}
            aria-pressed={assistantMode === 'online'}
            title={`Online AI Assistant (${shortcuts.onlineAssistant.combo})`}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              assistantMode === 'online'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Online</span>
            <span className="hidden lg:inline text-[10px] opacity-70">{shortcuts.onlineAssistant.combo}</span>
          </button>
        </div>
      </div>

      <nav
        aria-label="Primary"
        className="flex items-center gap-3.5 sm:gap-5 overflow-x-auto nexa-scroll max-w-full py-0.5"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.view;
          return (
            <button
              key={item.view}
              type="button"
              onClick={() => onSelectView(item.view)}
              aria-current={isActive ? 'page' : undefined}
              style={isActive ? { borderColor: accentColor, color: '#f4f6fa' } : undefined}
              className={`text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 cursor-pointer ${
                isActive
                  ? 'border-current text-[#f4f6fa]'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={onEnterFloatingMode}
        style={{ backgroundColor: accentColor }}
        className="px-3.5 py-1.5 text-xs font-semibold text-[#0b0f17] hover:brightness-110 rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer"
      >
        Float Corner
      </button>
    </header>
  );
};
