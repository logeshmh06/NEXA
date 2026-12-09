import React, { useEffect, useState } from 'react';
import { Keyboard, RotateCcw, Save, ShieldCheck, Globe } from 'lucide-react';
import { normalizeShortcutCombo, validateShortcutCombo } from '../core/offlineCommandEngine';
import { ShortcutsConfig } from '../core/types';

interface ShortcutsPageProps {
  accentColor: string;
  shortcuts: ShortcutsConfig;
  onChangeShortcuts: (next: ShortcutsConfig) => void;
  onBackHome: () => void;
}

const DEFAULT_OFFLINE_COMBO = 'Alt+Shift+O';
const DEFAULT_ONLINE_COMBO = 'Alt+Shift+A';

export const ShortcutsPage: React.FC<ShortcutsPageProps> = ({
  accentColor,
  shortcuts,
  onChangeShortcuts,
  onBackHome,
}) => {
  const [offlineDraft, setOfflineDraft] = useState(shortcuts.offlineAssistant.combo);
  const [onlineDraft, setOnlineDraft] = useState(shortcuts.onlineAssistant.combo);
  const [recordingSlot, setRecordingSlot] = useState<'offline' | 'online' | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);

  useEffect(() => {
    setOfflineDraft(shortcuts.offlineAssistant.combo);
    setOnlineDraft(shortcuts.onlineAssistant.combo);
  }, [shortcuts.offlineAssistant.combo, shortcuts.onlineAssistant.combo]);

  useEffect(() => {
    if (!recordingSlot) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();

      if (ev.key === 'Escape') {
        setRecordingSlot(null);
        return;
      }

      const ignoredOnly = ['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(ev.key);
      if (ignoredOnly) return;

      const mods: string[] = [];
      if (ev.ctrlKey) mods.push('Ctrl');
      if (ev.altKey) mods.push('Alt');
      if (ev.shiftKey) mods.push('Shift');
      if (ev.metaKey) mods.push('Win');

      const keyPart = ev.key === ' ' ? 'Space' : ev.key.length === 1 ? ev.key.toUpperCase() : ev.key;
      const combo = normalizeShortcutCombo([...mods, keyPart].join('+'));

      if (recordingSlot === 'offline') {
        setOfflineDraft(combo);
      } else {
        setOnlineDraft(combo);
      }
      setRecordingSlot(null);
      setStatusMsg(null);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingSlot]);

  const handleSaveAndApply = () => {
    const checkOffline = validateShortcutCombo(offlineDraft, onlineDraft);
    if (!checkOffline.valid) {
      setStatusMsg({ type: 'error', text: checkOffline.warning || 'Invalid Offline shortcut.' });
      return;
    }
    const checkOnline = validateShortcutCombo(onlineDraft, checkOffline.normalized);
    if (!checkOnline.valid) {
      setStatusMsg({ type: 'error', text: checkOnline.warning || 'Invalid Online shortcut.' });
      return;
    }

    onChangeShortcuts({
      offlineAssistant: {
        ...shortcuts.offlineAssistant,
        combo: checkOffline.normalized,
      },
      onlineAssistant: {
        ...shortcuts.onlineAssistant,
        combo: checkOnline.normalized,
      },
    });
    setStatusMsg({
      type: 'ok',
      text: `Saved & applied shortcuts: Offline (${checkOffline.normalized}) · Online (${checkOnline.normalized}).`,
    });
  };

  const handleResetDefaults = () => {
    setOfflineDraft(DEFAULT_OFFLINE_COMBO);
    setOnlineDraft(DEFAULT_ONLINE_COMBO);
    onChangeShortcuts({
      offlineAssistant: { enabled: true, combo: DEFAULT_OFFLINE_COMBO },
      onlineAssistant: { enabled: true, combo: DEFAULT_ONLINE_COMBO },
    });
    setStatusMsg({
      type: 'ok',
      text: `Restored defaults: Offline (${DEFAULT_OFFLINE_COMBO}) and Online (${DEFAULT_ONLINE_COMBO}).`,
    });
  };

  return (
    <div className="h-full w-full overflow-y-auto nexa-scroll bg-[#0b0f17] px-4 sm:px-8 py-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#f4f6fa]">
              Keyboard Shortcuts Manager
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Assign separate hotkeys for Offline Desktop Companion and Online AI Assistant.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackHome}
            className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:text-white cursor-pointer"
          >
            Back to Companion
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Slot A: Offline */}
          <div className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
                <ShieldCheck className="w-4 h-4" />
                <span>Offline Companion</span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shortcuts.offlineAssistant.enabled}
                  onChange={(e) =>
                    onChangeShortcuts({
                      ...shortcuts,
                      offlineAssistant: { ...shortcuts.offlineAssistant, enabled: e.target.checked },
                    })
                  }
                />
                <span>Enabled</span>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs text-slate-400">Shortcut Combination</span>
              <input
                type="text"
                aria-label="Offline shortcut combination"
                value={offlineDraft}
                onChange={(e) => setOfflineDraft(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0b0f17] border border-white/15 text-sm font-mono text-[#f4f6fa]"
              />
            </label>

            <button
              type="button"
              onClick={() => setRecordingSlot(recordingSlot === 'offline' ? null : 'offline')}
              className={`w-full py-2 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                recordingSlot === 'offline'
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-slate-200'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>
                {recordingSlot === 'offline'
                  ? 'Press modifier + key now (Esc cancels)...'
                  : 'Record Offline Shortcut'}
              </span>
            </button>
          </div>

          {/* Slot B: Online */}
          <div className="rounded-2xl border border-white/10 bg-[#121826] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-sky-200">
                <Globe className="w-4 h-4" />
                <span>Online AI & Web</span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shortcuts.onlineAssistant.enabled}
                  onChange={(e) =>
                    onChangeShortcuts({
                      ...shortcuts,
                      onlineAssistant: { ...shortcuts.onlineAssistant, enabled: e.target.checked },
                    })
                  }
                />
                <span>Enabled</span>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs text-slate-400">Shortcut Combination</span>
              <input
                type="text"
                aria-label="Online shortcut combination"
                value={onlineDraft}
                onChange={(e) => setOnlineDraft(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0b0f17] border border-white/15 text-sm font-mono text-[#f4f6fa]"
              />
            </label>

            <button
              type="button"
              onClick={() => setRecordingSlot(recordingSlot === 'online' ? null : 'online')}
              className={`w-full py-2 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                recordingSlot === 'online'
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-slate-200'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>
                {recordingSlot === 'online'
                  ? 'Press modifier + key now (Esc cancels)...'
                  : 'Record Online Shortcut'}
              </span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div
            role="alert"
            className={`rounded-xl border px-4 py-2.5 text-xs ${
              statusMsg.type === 'error'
                ? 'border-amber-400/35 bg-amber-950/40 text-amber-200'
                : 'border-emerald-400/35 bg-emerald-950/40 text-emerald-200'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#121826] p-4">
          <div className="text-xs text-slate-400">
            Reserved Windows keys (Ctrl+C, Alt+F4, Alt+Tab, Win+L) and duplicate combos are blocked automatically.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-3.5 py-2 rounded-xl border border-white/15 text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              onClick={handleSaveAndApply}
              style={{ backgroundColor: accentColor }}
              className="px-4 py-2 rounded-xl text-[#0b0f17] text-xs font-semibold inline-flex items-center gap-1.5 hover:brightness-110 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save & Apply</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
