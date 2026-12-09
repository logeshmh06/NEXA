import React, { useState } from 'react';
import {
  Activity,
  ExternalLink,
  FolderPlus,
  Globe,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ActivityLogEntry,
  AssistantMode,
  ChatMessage,
  PendingConfirmation,
  VoiceConfig,
} from '../core/types';
import { BrowsingStage } from './ConversationBar';

interface AssistantWorkspaceProps {
  companionName: string;
  accentColor: string;
  assistantMode: AssistantMode;
  onlineSearchEnabled: boolean;
  voice: VoiceConfig;
  messages: ChatMessage[];
  activityLog: ActivityLogEntry[];
  pendingConfirmation: PendingConfirmation | null;
  isBusy: boolean;
  isSpeaking: boolean;
  browsingStage: BrowsingStage;
  errorText: string | null;
  isListening: boolean;
  interimTranscript: string;
  onSelectMode: (mode: AssistantMode) => void;
  onToggleOnlineSearch: (enabled: boolean) => void;
  onChangeVoiceLanguage: (lang: VoiceConfig['language']) => void;
  onToggleVoiceEnabled: () => void;
  onToggleMic: () => void;
  onSendMessage: (text: string) => void;
  onStopRequest: () => void;
  onSpeakMessage: (text: string) => void;
  onConfirmAction: () => void;
  onCancelAction: () => void;
  onClearActivityLog: () => void;
  onBackHome: () => void;
}

const OFFLINE_QUICK_COMMANDS = [
  { label: 'Tell Time', command: 'Tell time' },
  { label: 'System Status', command: 'System status' },
  { label: 'Create Folder', command: 'create folder StudyNotes' },
  { label: 'List Files', command: 'List files' },
  { label: 'Rename Sample', command: 'rename file StudyNotes to ProjectNotes' },
  { label: 'Copy Sample', command: 'copy ProjectNotes to BackupNotes' },
  { label: 'Open Explorer', command: 'Open File Explorer' },
  { label: 'Help', command: 'help' },
];

const ONLINE_QUICK_PROMPTS = [
  { label: 'Latest AI News', prompt: 'What are the latest advancements in robotics and AI assistants?' },
  { label: 'Tamil + English Greeting', prompt: 'Greet me warmly in Tamil + English mixed style!' },
  { label: 'Summarize URL', prompt: 'Summarize https://threejs.org/ in 3 bullet points.' },
];

export const AssistantWorkspace: React.FC<AssistantWorkspaceProps> = ({
  companionName,
  accentColor,
  assistantMode,
  onlineSearchEnabled,
  voice,
  messages,
  activityLog,
  pendingConfirmation,
  isBusy,
  isSpeaking,
  browsingStage,
  errorText,
  isListening,
  interimTranscript,
  onSelectMode,
  onToggleOnlineSearch,
  onChangeVoiceLanguage,
  onToggleVoiceEnabled,
  onToggleMic,
  onSendMessage,
  onStopRequest,
  onSpeakMessage,
  onConfirmAction,
  onCancelAction,
  onClearActivityLog,
  onBackHome,
}) => {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isBusy) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  const stageLabel =
    browsingStage === 'searching'
      ? 'Searching web...'
      : browsingStage === 'reading'
        ? 'Reading sources...'
        : browsingStage === 'analyzing'
          ? 'Analyzing results...'
          : browsingStage === 'preparing'
            ? 'Preparing response...'
            : '';

  return (
    <div className="h-full w-full overflow-y-auto nexa-scroll bg-[#0b0f17] px-4 sm:px-8 py-6">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left / Main Chat & Command Console */}
        <section
          aria-label="Assistant console"
          className="lg:col-span-8 flex flex-col rounded-2xl border border-white/10 bg-[#121826] overflow-hidden min-h-[540px] max-h-[calc(100vh-120px)]"
        >
          {/* Console Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/[0.08] bg-[#0f1522]">
            <div className="flex items-center gap-3">
              <h1 className="font-display text-base font-semibold text-[#f4f6fa]">
                {companionName} Assistant
              </h1>
              <div className="inline-flex rounded-lg border border-white/10 bg-[#0b0f17] p-0.5">
                <button
                  type="button"
                  onClick={() => onSelectMode('offline')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    assistantMode === 'offline'
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Offline Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMode('online')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    assistantMode === 'online'
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Online Web AI</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {assistantMode === 'online' && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlineSearchEnabled}
                    onChange={(e) => onToggleOnlineSearch(e.target.checked)}
                  />
                  <span>Web Search</span>
                </label>
              )}
              <button
                type="button"
                onClick={onBackHome}
                className="px-2.5 py-1 rounded-lg border border-white/10 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                View 3D Stage
              </button>
            </div>
          </div>

          {/* Pending Confirmation Alert */}
          {pendingConfirmation && (
            <div
              role="alertdialog"
              aria-label={pendingConfirmation.label}
              className="mx-5 mt-4 rounded-xl border border-amber-400/35 bg-amber-950/35 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold text-amber-200">{pendingConfirmation.label}</div>
                  <p className="text-xs text-slate-300 mt-0.5">{pendingConfirmation.warning}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onCancelAction}
                  className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-slate-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onConfirmAction}
                  className="px-3 py-1.5 rounded-lg bg-amber-400 text-[#0b0f17] text-xs font-semibold hover:brightness-110 cursor-pointer"
                >
                  Confirm
                </button>
              </div>
            </div>
          )}

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto nexa-scroll px-5 py-4 space-y-3.5">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-sky-500/20 text-[#f4f6fa] border border-sky-400/25'
                      : 'bg-[#171f30] text-slate-200 border border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                    <span>{msg.role === 'user' ? 'You' : companionName}</span>
                    {msg.mode && <span>· {msg.mode}</span>}
                    {msg.browsingUsed && (
                      <span className="text-sky-300 font-semibold">· Web Grounded</span>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap">{msg.content}</p>

                  {msg.groundingSources && msg.groundingSources.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {msg.groundingSources.map((src, i) => {
                        let host = src.url;
                        try {
                          host = new URL(src.url).hostname;
                        } catch {
                          // fallback
                        }
                        return (
                          <a
                            key={`${src.url}-${i}`}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl border border-sky-400/20 bg-[#0e1422] p-2.5 hover:border-sky-400/50 transition-colors"
                          >
                            <div className="flex items-center gap-1.5 text-xs font-medium text-sky-300">
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span className="truncate">{src.title || host}</span>
                            </div>
                            <div className="text-[10px] text-slate-500 truncate mt-0.5">{host}</div>
                            {src.snippet && (
                              <p className="text-[11px] text-slate-400 line-clamp-2 mt-1">{src.snippet}</p>
                            )}
                          </a>
                        );
                      })}
                    </div>
                  )}

                  {msg.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => onSpeakMessage(msg.content)}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-sky-300 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>Speak</span>
                    </button>
                  )}
                </div>
              </div>
            ))}

            {isBusy && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-sky-400/25 bg-[#171f30] px-3.5 py-2 text-xs text-sky-200">
                <Globe className="w-3.5 h-3.5 animate-spin text-sky-400" />
                <span>{stageLabel || 'Processing request...'}</span>
              </div>
            )}

            {errorText && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/35 bg-rose-950/60 px-3.5 py-2 text-xs text-rose-200"
              >
                {errorText}
              </div>
            )}
          </div>

          {/* Input Dock */}
          <div className="p-4 border-t border-white/[0.08] bg-[#0f1522] space-y-2">
            {interimTranscript && (
              <div className="text-xs text-sky-200">Hearing: “{interimTranscript}”</div>
            )}
            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleMic}
                aria-label={isListening ? 'Stop voice listening' : 'Start voice input'}
                className={`h-10 w-10 shrink-0 rounded-xl flex items-center justify-center cursor-pointer ${
                  isListening
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-400/50'
                    : 'bg-white/[0.05] text-slate-300 hover:text-white'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                aria-label="Assistant message input"
                placeholder={
                  assistantMode === 'offline'
                    ? 'Type an offline desktop command (e.g. "create folder Notes", "rename a to b")...'
                    : 'Ask anything online, or paste an https:// URL to summarize...'
                }
                className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-[#0b0f17] border border-white/10 text-sm text-[#f4f6fa] placeholder:text-slate-500 focus:outline-none focus:border-sky-400/50"
              />

              {(isBusy || isSpeaking) && (
                <button
                  type="button"
                  onClick={onStopRequest}
                  aria-label="Stop current request"
                  className="h-10 px-3.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-rose-500/30 cursor-pointer shrink-0"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              )}

              <button
                type="submit"
                disabled={isBusy || !draft.trim()}
                style={{ backgroundColor: accentColor }}
                className="h-10 px-4 rounded-xl text-[#0b0f17] disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 hover:brightness-110 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>

              <button
                type="button"
                onClick={onToggleVoiceEnabled}
                aria-label={voice.enabled ? 'Mute voice output' : 'Enable voice output'}
                className="h-10 w-10 shrink-0 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 flex items-center justify-center cursor-pointer"
              >
                {voice.enabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
              </button>
            </form>
          </div>
        </section>

        {/* Right Utility Sidebar: Quick Actions, Voice Language & Activity Log */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Quick Actions */}
          <div className="rounded-2xl border border-white/10 bg-[#121826] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#f4f6fa]">
                {assistantMode === 'offline' ? (
                  <Terminal className="w-4 h-4 text-emerald-300" />
                ) : (
                  <Globe className="w-4 h-4 text-sky-300" />
                )}
                <span>
                  {assistantMode === 'offline' ? 'Offline Command Palette' : 'Online Web Prompts'}
                </span>
              </div>
              <FolderPlus className="w-3.5 h-3.5 text-slate-500" />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {assistantMode === 'offline'
                ? OFFLINE_QUICK_COMMANDS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={isBusy}
                      onClick={() => onSendMessage(item.command)}
                      className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#171f30] hover:border-emerald-400/40 text-xs text-slate-200 cursor-pointer disabled:opacity-40"
                    >
                      {item.label}
                    </button>
                  ))
                : ONLINE_QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={isBusy}
                      onClick={() => onSendMessage(item.prompt)}
                      className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#171f30] hover:border-sky-400/40 text-xs text-slate-200 cursor-pointer disabled:opacity-40"
                    >
                      {item.label}
                    </button>
                  ))}
            </div>

            <div className="pt-2 border-t border-white/[0.07] space-y-1.5">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Voice & Reply Language</span>
                <select
                  value={voice.language}
                  onChange={(e) => onChangeVoiceLanguage(e.target.value as VoiceConfig['language'])}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="en-ta-mixed">Tamil + English Mixed</option>
                  <option value="en-US">English</option>
                  <option value="ta-IN">Tamil (தமிழ்)</option>
                </select>
              </label>
            </div>
          </div>

          {/* Live Activity Log */}
          <div className="rounded-2xl border border-white/10 bg-[#121826] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#f4f6fa]">
                <Activity className="w-4 h-4 text-sky-300" />
                <span>Execution Log</span>
              </div>
              <button
                type="button"
                onClick={onClearActivityLog}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto nexa-scroll space-y-2">
              {activityLog.length === 0 ? (
                <p className="text-xs text-slate-500">No commands or queries logged yet.</p>
              ) : (
                activityLog.slice(0, 14).map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-white/[0.06] bg-[#171f30] p-2.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between text-slate-200 font-medium">
                      <span>
                        [{entry.mode.toUpperCase()}] {entry.action}
                      </span>
                      <span className="text-[10px] text-slate-400">{entry.status}</span>
                    </div>
                    <p className="text-slate-400 mt-1 break-words">{entry.detail}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
