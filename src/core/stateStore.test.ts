import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialAppState } from './characterCatalog';
import { mergeWithDefaults, setPermissionGranted } from './stateStore';

test('mergeWithDefaults safely hydrates v3/v4 partial state to v5 while preserving user preferences', () => {
  const legacyReset = mergeWithDefaults({
    schemaVersion: 2,
    posture: 'floating',
    customization: { ...createInitialAppState().customization, name: 'Aria' },
  });
  assert.equal(legacyReset.customization.name, 'NEXA-01');
  assert.equal(legacyReset.posture, 'standing');
  assert.equal(legacyReset.shortcuts.offlineAssistant.combo, 'Alt+Shift+O');

  const hydrated = mergeWithDefaults({
    schemaVersion: 4,
    assistantMode: 'offline',
    posture: 'leaning',
    branding: {
      appName: 'LUMEN',
      tagline: 'Desktop Companion',
      accentColor: '#38bdf8',
    },
  });
  assert.equal(hydrated.schemaVersion, 5);
  assert.equal(hydrated.assistantMode, 'offline');
  assert.equal(hydrated.posture, 'leaning');
  assert.equal(hydrated.branding.appName, 'LUMEN');
  assert.equal(hydrated.customization.name, 'NEXA-01');
  assert.equal(hydrated.floating.cornerAnchor, 'bottom-right');
  assert.equal(hydrated.floating.lockedPosition, false);
  assert.equal(hydrated.startup.activationModes.windowsStartup, false);
  assert.equal(hydrated.startup.activationModes.manual, true);
  assert.equal(hydrated.desktopAccess.appsControl, true);
  assert.equal(hydrated.desktopAccess.fileDelete, false);
  assert.equal(hydrated.imageTo3DSettings.preserveOriginalDefault, false);
  assert.equal(hydrated.imageTo3DSettings.enableFinishing, true);
  assert.equal(hydrated.voice.roboticTone, false);
  assert.equal(hydrated.voice.vadEnabled, false);
  assert.ok(hydrated.savedCharacters.length >= 6);
  assert.equal(hydrated.lighting.preset, 'studio');
  assert.equal(hydrated.behavior.soundEffectsEnabled, true);
});

test('setPermissionGranted toggles browser permission cleanly', () => {
  const initial = createInitialAppState();
  assert.equal(initial.permissions.microphone.granted, false);
  const updated = setPermissionGranted(initial, 'microphone', true);
  assert.equal(updated.permissions.microphone.granted, true);
});
