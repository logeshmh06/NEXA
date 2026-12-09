import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseOfflineCommand,
  validateShortcutCombo,
} from './offlineCommandEngine';

test('parseOfflineCommand recognizes Windows File Explorer and Notepad deterministically', () => {
  const explorer = parseOfflineCommand('Open File Explorer');
  assert.equal(explorer.matched, true);
  assert.equal(explorer.action, 'open_explorer');
  assert.equal(explorer.windowsSpecific, true);
  assert.equal(explorer.requiresConfirmation, false);

  const notepad = parseOfflineCommand('Please launch Notepad');
  assert.equal(notepad.matched, true);
  assert.equal(notepad.action, 'launch_app');
  assert.equal(notepad.args.app, 'notepad');
});

test('parseOfflineCommand flags Lock PC as requiring explicit confirmation', () => {
  const lockCmd = parseOfflineCommand('Lock PC now');
  assert.equal(lockCmd.matched, true);
  assert.equal(lockCmd.action, 'lock_pc');
  assert.equal(lockCmd.requiresConfirmation, true);
  assert.ok(lockCmd.destructiveWarning);
});

test('parseOfflineCommand handles local file search, folder creation, and honest unsupported fallback', () => {
  const create = parseOfflineCommand('create folder Notes2026');
  assert.equal(create.matched, true);
  assert.equal(create.action, 'create_folder');
  assert.equal(create.args.name, 'Notes2026');

  const openEnded = parseOfflineCommand('Explain quantum entanglement in Tamil');
  assert.equal(openEnded.matched, false);
  assert.equal(openEnded.action, 'unsupported');
});

test('parseOfflineCommand handles rename_file, copy_file, and confirmation-gated move_file', () => {
  const renameCmd = parseOfflineCommand('rename file draft.txt to final.txt');
  assert.equal(renameCmd.matched, true);
  assert.equal(renameCmd.action, 'rename_file');
  assert.equal(renameCmd.args.source, 'draft.txt');
  assert.equal(renameCmd.args.target, 'final.txt');
  assert.equal(renameCmd.requiresConfirmation, false);

  const copyCmd = parseOfflineCommand('copy notes.txt to backup/notes.txt');
  assert.equal(copyCmd.matched, true);
  assert.equal(copyCmd.action, 'copy_file');
  assert.equal(copyCmd.args.source, 'notes.txt');
  assert.equal(copyCmd.args.target, 'backup/notes.txt');

  const moveCmd = parseOfflineCommand('move report.txt to archive/report.txt');
  assert.equal(moveCmd.matched, true);
  assert.equal(moveCmd.action, 'move_file');
  assert.equal(moveCmd.requiresConfirmation, true);
});

test('parseOfflineCommand covers upgraded agent actions: emergency stop/resume, create/delete file, screenshot, window & input automation', () => {
  const stopCmd = parseOfflineCommand('emergency stop automation');
  assert.equal(stopCmd.matched, true);
  assert.equal(stopCmd.action, 'stop_automation');

  const resumeCmd = parseOfflineCommand('resume automation');
  assert.equal(resumeCmd.matched, true);
  assert.equal(resumeCmd.action, 'resume_automation');

  const sysInfo = parseOfflineCommand('show system info');
  assert.equal(sysInfo.matched, true);
  assert.equal(sysInfo.action, 'system_info');

  const createFile = parseOfflineCommand('create file todo.txt');
  assert.equal(createFile.matched, true);
  assert.equal(createFile.action, 'create_file');
  assert.equal(createFile.args.name, 'todo.txt');

  const deleteFile = parseOfflineCommand('delete file old.txt');
  assert.equal(deleteFile.matched, true);
  assert.equal(deleteFile.action, 'delete_file');
  assert.equal(deleteFile.requiresConfirmation, true);

  const screenshot = parseOfflineCommand('take screenshot');
  assert.equal(screenshot.matched, true);
  assert.equal(screenshot.action, 'take_screenshot');
  assert.equal(screenshot.requiresConfirmation, true);

  const activeWin = parseOfflineCommand('what is the active window');
  assert.equal(activeWin.matched, true);
  assert.equal(activeWin.action, 'active_window');

  const manageWin = parseOfflineCommand('maximize window notepad');
  assert.equal(manageWin.matched, true);
  assert.equal(manageWin.action, 'manage_window');
  assert.equal(manageWin.args.operation, 'maximize');
  assert.equal(manageWin.args.target, 'notepad');

  const inputCmd = parseOfflineCommand('press key enter');
  assert.equal(inputCmd.matched, true);
  assert.equal(inputCmd.action, 'input_automation');
  assert.equal(inputCmd.args.key, 'enter');
});

test('validateShortcutCombo catches reserved Windows combos and duplicate shortcut collisions', () => {
  const reserved = validateShortcutCombo('Alt+F4', 'Alt+Shift+A');
  assert.equal(reserved.valid, false);

  const duplicate = validateShortcutCombo('Alt+Shift+A', 'alt+shift+a');
  assert.equal(duplicate.valid, false);

  const valid = validateShortcutCombo('ctrl+shift+o', 'Alt+Shift+A');
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized, 'Ctrl+Shift+O');
});
