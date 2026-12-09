import React, { useState } from 'react';
import {
  ExternalLink,
  Globe,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AssistantMode, ChatMessage, PendingConfirmation } from '../core/types';

export type BrowsingStage = 'idle' | 'searching' | 'reading' | 'analyzing' | 'preparing';

const BROWSING_STAGE_LABELS: Record<BrowsingStage, string> = {
  idle: '',
  searching: 'Searching web sources...',
  reading: 'Reading page context...',
  analyzing: 'Analyzing information...',
  preparing: 'Preparing companion answer...',
};

interface ConversationBarProps {
  companionName: string;
  accentColor: string;
  assistantMode: AssistantMode;
  onlineSearchEnabled: boolean;
  messages: ChatMessage[];
  pendingConfirmation: PendingConfirmation | null;
  isBusy: boolean;
  isSpeaking?: boolean;
  browsingStage?: BrowsingStage;
  errorText: string | null;
  isListening: boolean;
  interimTranscript: string;
  voiceEnabled: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onToggleMic: () => void;
  onToggleVoiceOutput: () => void;
  onSendMessage: (text: string) => void;
  onStopRequest: () => void;
  onSpeakMessage: (text: string) => void;
  onConfirmAction: () => void;
  onCancelAction: () => void;
}

export const ConversationBar: React.FC<ConversationBarProps> = ({
  companionName,
  accentColor,
  assistantMode,
  onlineSearchEnabled,
  messages,
  pendingConfirmation,
  isBusy,
  isSpeaking = false,
  browsingStage = 'idle',
  errorText,
  isListening,
  interimTranscript,
  voiceEnabled,
  inputRef,
  onToggleMic,
  onToggleVoiceOutput,
  onSendMessage,
  onStopRequest,
  onSpeakMessage,
  onConfirmAction,
  onCancelAction,
}) => {
  const [draft, setDraft] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isBusy) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  const placeholder =
    assistantMode === 'offline'
      ? `Offline command for ${companionName} (e.g. "Create folder Notes", "Tell time")...`
      : onlineSearchEnabled
        ? `Ask ${companionName} online or paste a URL (AI + web search)...`
        : `Talk to ${companionName} online...`;

  const stageLabel = BROWSING_STAGE_LABELS[browsingStage];

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(680px,94vw)] flex flex-col items-stretch gap-2">
      {pendingConfirmation && (
        <div
          role="alertdialog"
          aria-label={pendingConfirmation.label}
          className="pointer-events-auto rounded-2xl border border-amber-400/35 bg-[#191612]/95 p-3.5 shadow-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-amber-200">{pendingConfirmation.label}</div>
              <p className="text-xs text-slate-300 leading-relaxed mt-0.5">
                {pendingConfirmation.warning}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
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

      {isBusy && stageLabel && (
        <div
          aria-live="polite"
          className="pointer-events-auto self-center inline-flex items-center gap-2 rounded-full border border-sky-400/25 bg-[#121826] px-3.5 py-1 text-xs text-sky-200 shadow-lg"
        >
          <Globe className="w-3.5 h-3.5 animate-pulse text-sky-400" />
          <span>{stageLabel}</span>
        </div>
      )}

      {historyOpen && (
        <div
          aria-label="Conversation history"
          className="pointer-events-auto max-h-64 overflow-y-auto nexa-scroll rounded-2xl border border-white/10 bg-[#121826] p-4 shadow-2xl space-y-3"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Conversation with {companionName}</span>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              Minimize
            </button>
          </div>
          {messages.slice(-10).map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-3.5 py-2 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-sky-500/15 text-[#f4f6fa] border border-sky-400/20'
                    : 'bg-[#182032] text-slate-200 border border-white/[0.07]'
                }`}
              >
                <p>{msg.content}</p>
                {msg.groundingSources && msg.groundingSources.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-white/[0.08] space-y-1.5">
                    {msg.groundingSources.map((src, i) => {
                      let host = src.url;
                      try {
                        host = new URL(src.url).hostname;
                      } catch {
                        // ignore invalid URL
                      }
                      return (
                        <a
                          key={`${src.url}-${i}`}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block rounded-lg border border-sky-400/20 bg-[#0e1422] px-2.5 py-1.5 text-[11px] hover:border-sky-400/45 transition-colors"
                        >
                          <div className="inline-flex items-center gap-1 text-sky-300 font-medium">
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span>{src.title || host}</span>
                          </div>
                          {src.snippet && (
                            <p className="text-[10px] text-slate-400 line-clamp-2 mt-0.5">{src.snippet}</p>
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
                    className="mt-1.5 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Speak aloud
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {errorText && (
        <div
          role="alert"
          className="pointer-events-auto rounded-xl border border-rose-500/35 bg-rose-950/90 px-3.5 py-2 text-xs text-rose-200"
        >
          {errorText}
        </div>
      )}

      {interimTranscript && (
        <div className="pointer-events-none self-center rounded-lg bg-[#121826] border border-white/10 px-3 py-1 text-xs text-slate-300">
          Hearing: “{interimTranscript}”
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 rounded-2xl border border-white/10 bg-[#121826] p-2 shadow-2xl"
      >
        <button
          type="button"
          onClick={onToggleMic}
          aria-label={isListening ? 'Stop voice listening' : 'Start voice input'}
          className={`h-10 w-10 shrink-0 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
            isListening
              ? 'bg-rose-500/20 text-rose-300 border border-rose-400/50'
              : 'bg-white/[0.05] text-slate-300 hover:text-white border border-transparent'
          }`}
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <label htmlFor="companion-chat-input" className="sr-only">
          Talk to {companionName}
        </label>
        <input
          ref={inputRef}
          id="companion-chat-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          className="flex-1 min-w-0 h-10 px-3 bg-transparent text-sm text-[#f4f6fa] placeholder:text-slate-500 focus:outline-none"
        />

        {(isBusy || isSpeaking) && (
          <button
            type="button"
            onClick={onStopRequest}
            aria-label="Stop response or speech"
            className="h-10 px-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 hover:bg-rose-500/30 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <Square className="w-3 h-3 fill-current" />
            <span className="hidden sm:inline">Stop</span>
          </button>
        )}

        <button
          type="submit"
          disabled={isBusy || !draft.trim()}
          aria-label={`Send message to ${companionName}`}
          style={{ backgroundColor: accentColor }}
          className="h-10 px-3.5 sm:px-4 rounded-xl text-[#0b0f17] disabled:opacity-35 text-xs font-semibold inline-flex items-center gap-1.5 hover:brightness-110 transition-all cursor-pointer shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{isBusy ? 'Working' : 'Send'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleVoiceOutput}
          aria-label={voiceEnabled ? 'Mute voice output' : 'Enable voice output'}
          className="h-10 w-10 shrink-0 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
        >
          {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
        </button>

        <button
          type="button"
          onClick={() => setHistoryOpen((o) => !o)}
          aria-expanded={historyOpen}
          aria-label="Toggle conversation history"
          className={`h-10 w-10 shrink-0 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
            historyOpen ? 'bg-white/15 text-[#f4f6fa]' : 'bg-white/[0.05] hover:bg-white/[0.09] text-slate-300'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
