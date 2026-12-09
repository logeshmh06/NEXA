import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCharacterFromVisionAnalysis } from './imageTo3D';

test('buildCharacterFromVisionAnalysis preserves robot_companion anatomy and multi-angle confidence', () => {
  const built = buildCharacterFromVisionAnalysis(
    {
      name: 'Granidot',
      archetype: 'robot_companion',
      bodyType: 'chibi',
      headShape: 'monitor_tv',
      bodyShape: 'chibi_capsule',
      mouthStyle: 'smile_arc',
      antennaStyle: 'dual_ears',
      chestDesign: 'badge_strip',
      armStyle: 'articulated_hands',
      legStyle: 'compact_boots',
      primaryColor: '#f59e0b',
      secondaryColor: '#334155',
      accentColor: '#fbbf24',
      eyeColor: '#fcd34d',
      eyeShape: 'visor',
      heightScale: 1.5, // clamped to 1.25
    },
    { hasFront: true, hasSide: true, hasBack: false },
  );

  assert.equal(built.customization.archetype, 'robot_companion');
  assert.equal(built.customization.headShape, 'monitor_tv');
  assert.equal(built.customization.antennaStyle, 'dual_ears');
  assert.equal(built.customization.armStyle, 'articulated_hands');
  assert.equal(built.customization.heightScale, 1.25);
  assert.equal(built.imageTo3D.confidenceLabel, 'High (Multi-Angle)');
  assert.equal(built.imageTo3D.rigging.rigged, true);
  assert.equal(built.imageTo3D.rigging.boneCount, 16);
});

test('buildCharacterFromVisionAnalysis flags missing back/side angles in uncertainDetails', () => {
  const built = buildCharacterFromVisionAnalysis(
    { name: 'Aria', archetype: 'stylized_human', eyeShape: 'almond' },
    { hasFront: true, hasSide: false, hasBack: false },
  );

  assert.equal(built.customization.archetype, 'stylized_human');
  assert.equal(built.imageTo3D.confidenceLabel, 'Moderate (Single Front)');
  assert.equal(built.imageTo3D.uncertainDetails.length >= 2, true);
});
