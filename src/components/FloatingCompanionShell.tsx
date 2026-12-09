import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal, Lock, Mic, MicOff, Send, Unlock } from 'lucide-react';
import { DEFAULT_POSTURES } from '../core/characterCatalog';
import {
  AnimationState,
  AssistantMode,
  BehaviorSettings,
  CharacterCustomization,
  FloatingConfig,
  PerformanceConfig,
  PostureMode,
  StudioLightingConfig,
} from '../core/types';
import { LoadedGLBAsset } from '../three/GLBImporter';
import { NexaStage } from '../three/NexaStage';

interface FloatingCompanionShellProps {
  appName: string;
  accentColor: string;
  assistantMode: AssistantMode;
  customization: CharacterCustomization;
  posture: PostureMode;
  animationState: AnimationState;
  speechAmplitude: number;
  performance: PerformanceConfig;
  lighting: StudioLightingConfig;
  behavior: BehaviorSettings;
  floating: FloatingConfig;
  customGLB: LoadedGLBAsset | null;
  latestBubble: string | null;
  isListening: boolean;
  isBusy: boolean;
  onSelectMode: (mode: AssistantMode) => void;
  onUpdateFloating: (patch: Partial<FloatingConfig>) => void;
  onUpdatePosture: (p: PostureMode) => void;
  onTriggerWave: () => void;
  onCharacterTap: (part: string) => void;
  onCharacterDoubleTap: () => void;
  onToggleMic: () => void;
  onExitFloatingMode: () => void;
  onDragChange: (dragging: boolean) => void;
  onSendMessage: (msg: string) => void;
}

function getDefaultCornerPosition(
  floating: FloatingConfig,
  effectiveSize: number,
  viewport: { width: number; height: number },
): { x: number; y: number } {
  const w = viewport.width;
  const h = viewport.height;
  const ox = floating.offsetX || 0;
  const oy = floating.offsetY || 0;
  const maxX = Math.max(8, w - effectiveSize - 8);
  const maxY = Math.max(24, h - effectiveSize - 8);

  if (floating.cornerAnchor === 'bottom-left') {
    return {
      x: Math.min(maxX, Math.max(8, 20 + ox)),
      y: Math.min(maxY, Math.max(24, h - effectiveSize - 16 + oy)),
    };
  }
  if (floating.cornerAnchor === 'custom' && floating.position.x >= 0 && floating.position.y >= 0) {
    return {
      x: Math.min(maxX, Math.max(8, floating.position.x + ox)),
      y: Math.min(maxY, Math.max(24, floating.position.y + oy)),
    };
  }
  return {
    x: Math.min(maxX, Math.max(8, w - effectiveSize - 20 + ox)),
    y: Math.min(maxY, Math.max(24, h - effectiveSize - 16 + oy)),
  };
}

export const FloatingCompanionShell: React.FC<FloatingCompanionShellProps> = ({
  appName,
  accentColor,
  assistantMode,
  customization,
  posture,
  animationState,
  speechAmplitude,
  performance,
  lighting,
  behavior,
  floating,
  customGLB,
  latestBubble,
  isListening,
  isBusy,
  onSelectMode,
  onUpdateFloating,
  onUpdatePosture,
  onTriggerWave,
  onCharacterTap,
  onCharacterDoubleTap,
  onToggleMic,
  onExitFloatingMode,
  onDragChange,
  onSendMessage,
}) => {
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [liveSize, setLiveSize] = useState<number>(floating.sizePx || 300);

  useEffect(() => {
    setLiveSize(floating.sizePx || 300);
  }, [floating.sizePx]);

  const effectiveSize = Math.min(
    liveSize,
    Math.max(190, viewport.width - 24),
    Math.max(190, viewport.height - 96),
  );
  const [pos, setPos] = useState<{ x: number; y: number }>(() =>
    getDefaultCornerPosition(floating, effectiveSize, viewport),
  );
  const [compactOpen, setCompactOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [quickPrompt, setQuickPrompt] = useState('');

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
  } | null>(null);

  const resizeRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startSize: number;
    lastSize: number;
  } | null>(null);

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    setPos(getDefaultCornerPosition(floating, effectiveSize, viewport));
  }, [
    floating.cornerAnchor,
    floating.offsetX,
    floating.offsetY,
    floating.position.x,
    floating.position.y,
    effectiveSize,
    viewport.width,
    viewport.height,
  ]);

  useEffect(() => {
    const closeMenu = () => setContextMenu(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || floating.clickThrough || floating.lockedPosition) return;
    dragRef.current = {
      active: true,
      moved: false,
      offsetX: e.clientX - pos.x,
      offsetY: e.clientY - pos.y,
      startX: e.clientX,
      startY: e.clientY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current?.active || floating.lockedPosition) return;
    const dist = Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY);
    if (dist > 6 && !dragRef.current.moved) {
      dragRef.current.moved = true;
      onDragChange(true);
    }
    if (dragRef.current.moved) {
      const nextX = Math.max(0, Math.min(viewport.width - effectiveSize, e.clientX - dragRef.current.offsetX));
      const nextY = Math.max(0, Math.min(viewport.height - effectiveSize, e.clientY - dragRef.current.offsetY));
      setPos({ x: nextX, y: nextY });
    }
  };

  const handlePointerUp = () => {
    if (!dragRef.current) return;
    const didMove = dragRef.current.moved;
    dragRef.current = null;
    if (didMove && !floating.lockedPosition) {
      onDragChange(false);
      onUpdateFloating({ cornerAnchor: 'custom', position: pos, offsetX: 0, offsetY: 0 });
    }
  };

  const handleResizeDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0 || floating.lockedPosition) return;
    resizeRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startSize: effectiveSize,
      lastSize: effectiveSize,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleResizeMove = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!resizeRef.current?.active || floating.lockedPosition) return;
    const delta = Math.max(e.clientX - resizeRef.current.startX, e.clientY - resizeRef.current.startY);
    const nextSize = Math.round(Math.max(200, Math.min(480, resizeRef.current.startSize + delta)));
    resizeRef.current.lastSize = nextSize;
    setLiveSize(nextSize);
  };

  const handleResizeUp = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!resizeRef.current) return;
    const finalSize = resizeRef.current.lastSize;
    resizeRef.current = null;
    if (!floating.lockedPosition) {
      onUpdateFloating({ sizePx: finalSize });
    }
  };

  const handleQuickSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickPrompt.trim();
    if (!trimmed || isBusy) return;
    onSendMessage(trimmed);
    setQuickPrompt('');
  };

  const handleResetPosition = () => {
    onUpdateFloating({
      cornerAnchor: 'bottom-right',
      position: { x: -1, y: -1 },
      offsetX: 0,
      offsetY: 0,
      lockedPosition: false,
    });
  };

  const isNarrow = viewport.width < 640;
  const popoverOnLeft = pos.x > viewport.width * 0.45;

  return (
    <div className="relative w-full h-full nexa-desktop-surface overflow-hidden select-none">
      {/* Whisper-quiet top-right floating desktop bar */}
      <div className="fixed top-4 right-5 z-20 flex items-center gap-2 rounded-xl border border-white/10 bg-[#121826]/95 px-3 py-1.5 text-xs text-slate-300 shadow-lg">
        <span className="font-display font-medium text-[#f4f6fa]">{appName || 'NEXA'}</span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <span className="text-[11px] tabular-nums text-slate-400">{effectiveSize}px</span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <button
          type="button"
          onClick={() => onUpdateFloating({ lockedPosition: !floating.lockedPosition })}
          title={floating.lockedPosition ? 'Unlock companion position' : 'Lock companion position'}
          className={`inline-flex items-center gap-1 cursor-pointer ${
            floating.lockedPosition ? 'text-amber-300 hover:text-amber-200' : 'hover:text-white'
          }`}
        >
          {floating.lockedPosition ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
          <span>{floating.lockedPosition ? 'Locked' : 'Lock'}</span>
        </button>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <button
          type="button"
          onClick={() => onUpdateFloating({ hidden: !floating.hidden })}
          className="hover:text-white cursor-pointer"
        >
          {floating.hidden ? 'Show Companion' : 'Hide'}
        </button>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <button
          type="button"
          onClick={onExitFloatingMode}
          style={{ color: accentColor }}
          className="font-medium hover:brightness-110 cursor-pointer"
        >
          Open Studio
        </button>
      </div>

      {/* Transparent Floating Corner Companion */}
      {!floating.hidden && (
        <div
          data-testid="floating-companion-anchor"
          data-locked={floating.lockedPosition ? 'true' : 'false'}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu({ x: e.clientX, y: e.clientY });
          }}
          style={{
            left: `${pos.x}px`,
            top: `${pos.y}px`,
            width: `${effectiveSize}px`,
            height: `${effectiveSize}px`,
          }}
          className={`group fixed z-30 touch-none ${
            floating.clickThrough
              ? 'pointer-events-none'
              : floating.lockedPosition
                ? 'cursor-default'
                : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          {latestBubble && (
            <div className="pointer-events-none absolute -top-4 left-1/2 -translate-x-1/2 -translate-y-full w-60 rounded-2xl border border-white/10 bg-[#121826] px-3.5 py-2 text-xs text-[#f4f6fa] shadow-xl leading-relaxed">
              {latestBubble}
            </div>
          )}

          <NexaStage
            customization={customization}
            posture={posture}
            animationState={animationState}
            speechAmplitude={speechAmplitude}
            performance={performance}
            lighting={lighting}
            behavior={behavior}
            transparentStage
            cameraPreset="corner_sit"
            customGLB={customGLB}
            onCharacterTap={(part) => {
              onCharacterTap(part);
              setCompactOpen((open) => !open);
            }}
            onCharacterDoubleTap={onCharacterDoubleTap}
            onContextMenuAt={(x, y) => setContextMenu({ x, y })}
          />

          {/* Bottom-Right Resize Handle */}
          {!floating.clickThrough && !floating.lockedPosition && (
            <button
              type="button"
              data-testid="floating-resize-handle"
              aria-label="Resize floating companion"
              title="Drag to resize floating companion"
              onPointerDown={handleResizeDown}
              onPointerMove={handleResizeMove}
              onPointerUp={handleResizeUp}
              className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-lg bg-[#121826]/80 border border-white/15 text-slate-400 hover:text-sky-300 opacity-70 group-hover:opacity-100 flex items-center justify-center cursor-nwse-resize transition-opacity"
            >
              <GripHorizontal className="w-3.5 h-3.5 rotate-45" />
            </button>
          )}

          {/* Compact Interaction Popover on Single Click */}
          {compactOpen && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className={`absolute w-72 rounded-2xl border border-white/10 bg-[#121826] p-3 shadow-2xl space-y-2.5 ${
                isNarrow
                  ? 'bottom-full right-0 mb-2'
                  : popoverOnLeft
                    ? 'bottom-4 right-full mr-3'
                    : 'bottom-4 left-full ml-3'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#f4f6fa]">{customization.name}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectMode(assistantMode === 'offline' ? 'online' : 'offline')}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                      assistantMode === 'offline'
                        ? 'bg-emerald-500/20 text-emerald-200'
                        : 'bg-sky-500/20 text-sky-200'
                    }`}
                  >
                    {assistantMode === 'offline' ? 'Offline' : 'Online'}
                  </button>
                  {DEFAULT_POSTURES.slice(0, 2).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onUpdatePosture(p)}
                      className={`px-1.5 py-0.5 rounded text-[10px] capitalize cursor-pointer ${
                        posture === p ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleQuickSend} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleMic}
                  aria-label={isListening ? 'Stop voice listening' : 'Start voice input'}
                  className={`h-8 w-8 shrink-0 rounded-lg flex items-center justify-center cursor-pointer ${
                    isListening ? 'bg-rose-500/25 text-rose-200' : 'bg-white/[0.06] text-slate-300'
                  }`}
                >
                  {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                </button>
                <input
                  type="text"
                  value={quickPrompt}
                  onChange={(e) => setQuickPrompt(e.target.value)}
                  placeholder={
                    assistantMode === 'offline'
                      ? `Offline command (${customization.name})...`
                      : `Ask ${customization.name} online...`
                  }
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#182032] text-xs text-[#f4f6fa] placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!quickPrompt.trim() || isBusy}
                  style={{ backgroundColor: accentColor }}
                  aria-label="Send message"
                  className="h-8 w-8 shrink-0 rounded-lg text-[#0b0f17] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Right-click Compact Context Menu */}
      {contextMenu && (
        <div
          role="menu"
          style={{
            left: `${Math.min(contextMenu.x, window.innerWidth - 200)}px`,
            top: `${Math.min(contextMenu.y, window.innerHeight - 290)}px`,
          }}
          className="fixed z-40 w-48 rounded-xl border border-white/10 bg-[#121826] p-1.5 text-xs text-slate-200 shadow-2xl"
        >
          <button
            type="button"
            onClick={() => setCompactOpen(true)}
            className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/[0.07] cursor-pointer"
          >
            Quick Chat
          </button>
          <button
            type="button"
            onClick={onToggleMic}
            className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/[0.07] cursor-pointer"
          >
            {isListening ? 'Stop Listening' : 'Voice Listen'}
          </button>
          <button
            type="button"
            onClick={() => onSelectMode(assistantMode === 'offline' ? 'online' : 'offline')}
            className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/[0.07] cursor-pointer"
          >
            {assistantMode === 'offline' ? 'Switch to Online Mode' : 'Switch to Offline Mode'}
          </button>
          <button
            type="button"
            onClick={onTriggerWave}
            className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/[0.07] cursor-pointer"
          >
            Wave Hello
          </button>
          <div className="my-1 border-t border-white/[0.07]" />
          {DEFAULT_POSTURES.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onUpdatePosture(p)}
              className={`w-full text-left px-3 py-1 rounded-lg capitalize hover:bg-white/[0.07] cursor-pointer ${
                posture === p ? 'text-white font-medium' : 'text-slate-400'
              }`}
            >
              Posture: {p}
            </button>
          ))}
          <div className="my-1 border-t border-white/[0.07]" />
          <button
            type="button"
            onClick={() => onUpdateFloating({ lockedPosition: !floating.lockedPosition })}
            className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/[0.07] cursor-pointer"
          >
            {floating.lockedPosition ? 'Unlock Position' : 'Lock Position'}
          </button>
          <button
            type="button"
            onClick={handleResetPosition}
            className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/[0.07] cursor-pointer"
          >
            Reset Position
          </button>
          <button
            type="button"
            onClick={onExitFloatingMode}
            className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/[0.07] cursor-pointer"
          >
            Open Main Studio
          </button>
          <button
            type="button"
            onClick={() => onUpdateFloating({ hidden: true })}
            className="w-full text-left px-3 py-1.5 rounded-lg text-slate-400 hover:bg-white/[0.07] cursor-pointer"
          >
            Hide Companion
          </button>
        </div>
      )}
    </div>
  );
};
