export type OfflineIntentAction =
  | 'stop_automation'
  | 'resume_automation'
  | 'open_explorer'
  | 'open_downloads'
  | 'open_documents'
  | 'open_desktop'
  | 'open_folder'
  | 'launch_app'
  | 'close_app'
  | 'volume_up'
  | 'volume_down'
  | 'mute_audio'
  | 'unmute_audio'
  | 'media_play_pause'
  | 'media_next'
  | 'media_prev'
  | 'battery_status'
  | 'system_info'
  | 'tell_time'
  | 'search_files'
  | 'create_folder'
  | 'create_file'
  | 'list_files'
  | 'rename_file'
  | 'move_file'
  | 'copy_file'
  | 'delete_file'
  | 'open_document'
  | 'file_metadata'
  | 'take_screenshot'
  | 'active_window'
  | 'manage_window'
  | 'input_automation'
  | 'run_workflow'
  | 'lock_pc'
  | 'help'
  | 'unsupported';

export interface ParsedOfflineCommand {
  matched: boolean;
  action: OfflineIntentAction;
  label: string;
  args: Record<string, string>;
  requiresConfirmation: boolean;
  destructiveWarning?: string;
  windowsSpecific: boolean;
  summary: string;
}

const WINDOWS_RESERVED_COMBOS = new Set([
  'CTRL+C',
  'CTRL+V',
  'CTRL+X',
  'CTRL+Z',
  'CTRL+A',
  'CTRL+S',
  'CTRL+W',
  'CTRL+Q',
  'ALT+TAB',
  'ALT+F4',
  'WIN+L',
  'WIN+E',
  'WIN+D',
  'CTRL+ALT+DELETE',
]);

export function normalizeShortcutCombo(raw: string): string {
  const parts = raw
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  const modifiers: string[] = [];
  let key = '';

  for (const part of parts) {
    const upper = part.toUpperCase();
    if (upper === 'CTRL' || upper === 'CONTROL') {
      if (!modifiers.includes('Ctrl')) modifiers.push('Ctrl');
    } else if (upper === 'ALT' || upper === 'OPTION') {
      if (!modifiers.includes('Alt')) modifiers.push('Alt');
    } else if (upper === 'SHIFT') {
      if (!modifiers.includes('Shift')) modifiers.push('Shift');
    } else if (upper === 'META' || upper === 'WIN' || upper === 'CMD') {
      if (!modifiers.includes('Win')) modifiers.push('Win');
    } else {
      key = upper.length === 1 ? upper : part[0].toUpperCase() + part.slice(1);
    }
  }

  return [...modifiers, key].filter(Boolean).join('+');
}

export function validateShortcutCombo(
  combo: string,
  otherCombo?: string,
): { valid: boolean; normalized: string; warning?: string } {
  const normalized = normalizeShortcutCombo(combo);
  if (!normalized || !normalized.includes('+')) {
    return {
      valid: false,
      normalized,
      warning: 'Include at least one modifier key (e.g. Alt+Shift+O or Ctrl+Shift+Space).',
    };
  }
  const upper = normalized.toUpperCase();
  if (WINDOWS_RESERVED_COMBOS.has(upper)) {
    return {
      valid: false,
      normalized,
      warning: `${normalized} conflicts with a reserved Windows system shortcut.`,
    };
  }
  if (otherCombo && upper === normalizeShortcutCombo(otherCombo).toUpperCase()) {
    return {
      valid: false,
      normalized,
      warning: 'Offline and Online shortcuts cannot share the same key combination.',
    };
  }
  return { valid: true, normalized };
}

export function matchesKeyboardShortcut(ev: KeyboardEvent, combo: string): boolean {
  const normalized = normalizeShortcutCombo(combo);
  if (!normalized) return false;
  const parts = normalized.split('+');
  const targetKey = parts[parts.length - 1]?.toUpperCase() || '';
  const needCtrl = parts.includes('Ctrl');
  const needAlt = parts.includes('Alt');
  const needShift = parts.includes('Shift');

  if (ev.ctrlKey !== needCtrl || ev.altKey !== needAlt || ev.shiftKey !== needShift) {
    return false;
  }

  const pressedKey = ev.key === ' ' ? 'SPACE' : ev.key.toUpperCase();
  return pressedKey === targetKey;
}

export function parseOfflineCommand(rawInput: string): ParsedOfflineCommand {
  const text = rawInput.trim();
  const lower = text.toLowerCase();

  if (!text) {
    return {
      matched: false,
      action: 'unsupported',
      label: 'Empty Command',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: 'Say or type a command such as "Tell time", "Open File Explorer", or "Search files".',
    };
  }

  if (/\b(stop automation|emergency stop|halt automation|pause automation)\b/.test(lower)) {
    return {
      matched: true,
      action: 'stop_automation',
      label: 'Emergency Stop Automation',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: 'Halting all Windows desktop automation tasks.',
    };
  }

  if (/\b(resume automation|enable automation)\b/.test(lower)) {
    return {
      matched: true,
      action: 'resume_automation',
      label: 'Resume Automation',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: 'Resuming Windows automation availability.',
    };
  }

  if (/\b(help|commands|what can you do|offline help)\b/.test(lower)) {
    return {
      matched: true,
      action: 'help',
      label: 'List Offline Commands',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: 'Showing local commands supported offline.',
    };
  }

  if (/\b(time|clock|date|neram|enna time|today)\b/.test(lower)) {
    return {
      matched: true,
      action: 'tell_time',
      label: 'Check Current Time & Date',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: 'Reading local system clock.',
    };
  }

  if (/\b(system info|hardware info|cpu|ram|disk info|os info)\b/.test(lower)) {
    return {
      matched: true,
      action: 'system_info',
      label: 'Detailed System & Hardware Info',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: 'Reading CPU, RAM, disk, and OS telemetry.',
    };
  }

  if (/\b(battery|power|charge|system status|uptime|memory)\b/.test(lower)) {
    return {
      matched: true,
      action: 'battery_status',
      label: 'System & Battery Status',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: 'Checking local system & power telemetry.',
    };
  }

  if (/\b(file explorer|open explorer|explorer)\b/.test(lower)) {
    return {
      matched: true,
      action: 'open_explorer',
      label: 'Open File Explorer',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Launch Windows File Explorer.',
    };
  }

  if (/\b(downloads|open downloads)\b/.test(lower)) {
    return {
      matched: true,
      action: 'open_downloads',
      label: 'Open Downloads Folder',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Open Windows Downloads folder.',
    };
  }

  if (/\b(documents|open documents)\b/.test(lower)) {
    return {
      matched: true,
      action: 'open_documents',
      label: 'Open Documents Folder',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Open Windows Documents folder.',
    };
  }

  if (/\b(open desktop|show desktop)\b/.test(lower)) {
    return {
      matched: true,
      action: 'open_desktop',
      label: 'Open Desktop Folder',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Open Windows Desktop folder.',
    };
  }

  if (/\b(active window|current window|foreground window|what window is open)\b/.test(lower)) {
    return {
      matched: true,
      action: 'active_window',
      label: 'Inspect Active Window',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Inspecting active foreground window title and process.',
    };
  }

  const winOpMatch = text.match(/^(minimize|maximize|restore|focus)\s+(?:window\s+)?["']?([a-zA-Z0-9._ -]{1,40})["']?/i);
  if (winOpMatch?.[1] && winOpMatch?.[2]) {
    const operation = winOpMatch[1].toLowerCase();
    const target = winOpMatch[2].trim();
    return {
      matched: true,
      action: 'manage_window',
      label: `${operation[0].toUpperCase() + operation.slice(1)} "${target}"`,
      args: { operation, target },
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: `Apply window action '${operation}' to allowlisted window '${target}'.`,
    };
  }

  if (/\b(screenshot|take screenshot|capture screen)\b/.test(lower)) {
    return {
      matched: true,
      action: 'take_screenshot',
      label: 'Capture Desktop Screenshot',
      args: {},
      requiresConfirmation: true,
      destructiveWarning: 'Capturing a desktop screenshot reads visible screen pixels. Confirm only if screenshot permission is granted.',
      windowsSpecific: true,
      summary: 'Capture screenshot to Documents/NEXA-Workspace/screenshots.',
    };
  }

  const createFolderMatch = text.match(/(?:create|make|new)\s+folder\s+(?:named\s+|called\s+)?["']?([a-zA-Z0-9._ -]{1,48})["']?/i);
  if (createFolderMatch?.[1]) {
    return {
      matched: true,
      action: 'create_folder',
      label: `Create Folder "${createFolderMatch[1].trim()}"`,
      args: { name: createFolderMatch[1].trim() },
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: `Create folder "${createFolderMatch[1].trim()}" inside authorized workspace files.`,
    };
  }

  const createFileMatch = text.match(/(?:create|make|new)\s+file\s+(?:named\s+|called\s+)?["']?([a-zA-Z0-9._/-]{1,64})["']?(?:\s+with\s+(.+))?$/i);
  if (createFileMatch?.[1]) {
    const name = createFileMatch[1].trim();
    const content = (createFileMatch[2] || '').trim();
    return {
      matched: true,
      action: 'create_file',
      label: `Create File "${name}"`,
      args: { name, content },
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: `Create file "${name}" inside permitted workspace files.`,
    };
  }

  const deleteMatch = text.match(/(?:delete|remove)\s+(?:file|folder)?\s*["']?([a-zA-Z0-9._/-]{1,64})["']?$/i);
  if (deleteMatch?.[1]) {
    const name = deleteMatch[1].trim();
    return {
      matched: true,
      action: 'delete_file',
      label: `Delete "${name}"`,
      args: { name },
      requiresConfirmation: true,
      destructiveWarning: `Confirm permanently deleting "${name}" inside permitted workspace files.`,
      windowsSpecific: false,
      summary: `Delete "${name}" inside workspace-files.`,
    };
  }

  const metaMatch = text.match(/(?:file info|file metadata|details of|stat)\s+["']?([a-zA-Z0-9._/-]{1,64})["']?$/i);
  if (metaMatch?.[1]) {
    const name = metaMatch[1].trim();
    return {
      matched: true,
      action: 'file_metadata',
      label: `File Info: "${name}"`,
      args: { name },
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: `Inspect size and modification timestamp of "${name}".`,
    };
  }

  const openDocMatch = text.match(/open\s+(?:file|document|doc)\s+["']?([a-zA-Z0-9._/-]{1,64})["']?$/i);
  if (openDocMatch?.[1]) {
    const name = openDocMatch[1].trim();
    return {
      matched: true,
      action: 'open_document',
      label: `Open Document "${name}"`,
      args: { name },
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: `Open supported document "${name}" via Windows default handler.`,
    };
  }

  const searchMatch = text.match(/(?:search|find)\s+(?:files?\s+)?(?:for\s+|named\s+)?["']?([a-zA-Z0-9._ -]{1,48})["']?/i);
  if (searchMatch?.[1] && /\b(file|files|folder|search|find)\b/.test(lower)) {
    const query = searchMatch[1].trim();
    return {
      matched: true,
      action: 'search_files',
      label: `Search Local Files: "${query}"`,
      args: { query },
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: `Search permitted local files matching "${query}".`,
    };
  }

  const renameMatch = text.match(/rename\s+(?:file\s+)?["']?([a-zA-Z0-9._/-]{1,64})["']?\s+(?:to|as)\s+["']?([a-zA-Z0-9._/-]{1,64})["']?/i);
  if (renameMatch?.[1] && renameMatch?.[2]) {
    const source = renameMatch[1].trim();
    const target = renameMatch[2].trim();
    return {
      matched: true,
      action: 'rename_file',
      label: `Rename "${source}" to "${target}"`,
      args: { source, target },
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: `Rename "${source}" to "${target}" inside permitted workspace-files.`,
    };
  }

  const copyMatch = text.match(/copy\s+(?:file\s+)?["']?([a-zA-Z0-9._/-]{1,64})["']?\s+to\s+["']?([a-zA-Z0-9._/-]{1,64})["']?/i);
  if (copyMatch?.[1] && copyMatch?.[2]) {
    const source = copyMatch[1].trim();
    const target = copyMatch[2].trim();
    return {
      matched: true,
      action: 'copy_file',
      label: `Copy "${source}" to "${target}"`,
      args: { source, target },
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: `Copy "${source}" to "${target}" inside permitted workspace-files.`,
    };
  }

  const moveMatch = text.match(/move\s+(?:file\s+)?["']?([a-zA-Z0-9._/-]{1,64})["']?\s+to\s+["']?([a-zA-Z0-9._/-]{1,64})["']?/i);
  if (moveMatch?.[1] && moveMatch?.[2]) {
    const source = moveMatch[1].trim();
    const target = moveMatch[2].trim();
    return {
      matched: true,
      action: 'move_file',
      label: `Move "${source}" to "${target}"`,
      args: { source, target },
      requiresConfirmation: true,
      destructiveWarning: `Confirm moving "${source}" to "${target}" inside workspace-files.`,
      windowsSpecific: false,
      summary: `Move "${source}" to "${target}" inside permitted workspace-files.`,
    };
  }

  if (/\b(list files|show files|workspace files|dir)\b/.test(lower)) {
    return {
      matched: true,
      action: 'list_files',
      label: 'List Permitted Local Files',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: false,
      summary: 'Listing files inside authorized local workspace folder.',
    };
  }

  if (/\b(close|quit|exit)\s+(notepad|calculator|calc|paint|cmd|terminal|snipping tool)\b/.test(lower)) {
    const appMatch = lower.match(/\b(notepad|calculator|calc|paint|cmd|terminal|snipping tool)\b/);
    const appName = appMatch?.[1] || 'notepad';
    return {
      matched: true,
      action: 'close_app',
      label: `Close ${appName}`,
      args: { app: appName },
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: `Gracefully close allowlisted Windows app: ${appName}.`,
    };
  }

  if (/\b(open|launch|start)\s+(notepad|calculator|calc|task manager|settings|cmd|terminal|paint|snipping tool|wordpad)\b/.test(lower)) {
    const appMatch = lower.match(/\b(notepad|calculator|calc|task manager|settings|cmd|terminal|paint|snipping tool|wordpad)\b/);
    const appName = appMatch?.[1] || 'notepad';
    return {
      matched: true,
      action: 'launch_app',
      label: `Launch ${appName}`,
      args: { app: appName },
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: `Launch Windows application: ${appName}.`,
    };
  }

  const folderOpenMatch = text.match(/open\s+folder\s+["']?([a-zA-Z0-9._:\\/ -]{1,64})["']?/i);
  if (folderOpenMatch?.[1]) {
    return {
      matched: true,
      action: 'open_folder',
      label: `Open Folder "${folderOpenMatch[1].trim()}"`,
      args: { folder: folderOpenMatch[1].trim() },
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: `Open folder "${folderOpenMatch[1].trim()}".`,
    };
  }

  if (/\b(unmute)\b/.test(lower)) {
    return {
      matched: true,
      action: 'unmute_audio',
      label: 'Unmute System Audio',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Restore audio output.',
    };
  }

  if (/\b(mute)\b/.test(lower)) {
    return {
      matched: true,
      action: 'mute_audio',
      label: 'Mute Audio',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Mute audio output.',
    };
  }

  if (/\b(volume up|increase volume|louder)\b/.test(lower)) {
    return {
      matched: true,
      action: 'volume_up',
      label: 'Volume Up',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Increase output volume.',
    };
  }

  if (/\b(volume down|decrease volume|quieter|lower volume)\b/.test(lower)) {
    return {
      matched: true,
      action: 'volume_down',
      label: 'Volume Down',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Decrease output volume.',
    };
  }

  if (/\b(previous track|prev track|previous song)\b/.test(lower)) {
    return {
      matched: true,
      action: 'media_prev',
      label: 'Previous Media Track',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Return to previous media track.',
    };
  }

  if (/\b(next track|next song|skip track)\b/.test(lower)) {
    return {
      matched: true,
      action: 'media_next',
      label: 'Next Media Track',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Skip to next media track.',
    };
  }

  if (/\b(play|pause|resume media|pause music|play music)\b/.test(lower)) {
    return {
      matched: true,
      action: 'media_play_pause',
      label: 'Toggle Media Playback',
      args: {},
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: 'Toggle system media play/pause.',
    };
  }

  const pressKeyMatch = text.match(/press\s+key\s+(enter|return|escape|esc|space|tab|left|up|right|down|pageup|pagedown)\b/i);
  if (pressKeyMatch?.[1]) {
    const key = pressKeyMatch[1].toLowerCase();
    return {
      matched: true,
      action: 'input_automation',
      label: `Press Key "${key}"`,
      args: { kind: 'press_key', key },
      requiresConfirmation: false,
      windowsSpecific: true,
      summary: `Dispatch safe key "${key}" via Windows agent.`,
    };
  }

  if (/\b(lock computer|lock pc|lock screen|lock windows)\b/.test(lower)) {
    return {
      matched: true,
      action: 'lock_pc',
      label: 'Lock Windows Workstation',
      args: {},
      requiresConfirmation: true,
      destructiveWarning: 'Locking the computer immediately signs you out to the Windows lock screen. Confirm to proceed.',
      windowsSpecific: true,
      summary: 'Lock workstation session.',
    };
  }

  return {
    matched: false,
    action: 'unsupported',
    label: 'Unrecognized Offline Command',
    args: { raw: text },
    requiresConfirmation: false,
    windowsSpecific: false,
    summary:
      'That request is outside the offline command vocabulary (no local LLM is bundled). Switch to Online AI (Alt+Shift+A) for open-ended conversation, or say "help" to view offline commands.',
  };
}
