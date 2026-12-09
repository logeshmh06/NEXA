import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CHARACTER_PRESETS, createDefaultCustomization, deriveBackgroundFromCharacter } from '../core/characterCatalog';
import { AnalyzedCharacterPayload, buildCharacterFromVisionAnalysis } from '../core/imageTo3D';
import {
  calculateNormalizedDimensions,
  classifyImageTo3DHttpError,
  formatBytes,
  validateImageFileMeta,
} from '../core/imageValidation';
import {
  AccessoryType,
  AnimationState,
  AntennaStyle,
  BackgroundThemeConfig,
  BodyType,
  CharacterArchetype,
  CharacterCategory,
  CharacterCustomization,
  ChestDesign,
  ExpressionState,
  EyeShape,
  GLBValidationReport,
  HairStyle,
  ImageTo3DProviderId,
  ImageTo3DState,
  LightingPreset,
  PostureMode,
  RobotArmStyle,
  RobotBodyShape,
  RobotHeadShape,
  RobotLegStyle,
  RobotMouthStyle,
  SavedCharacterEntry,
  StudioLightingConfig,
  SurfaceFinish,
} from '../core/types';
import {
  applyModelFinishing,
  loadAndValidateGLBFile,
  loadAndValidateGLBFromUrl,
  LoadedGLBAsset,
  arrayBufferToBase64,
} from '../three/GLBImporter';
import { createDefaultFinishingOptions, FinishingOptions } from '../core/modelFinishing';
import { ImageTo3DSettings } from '../core/types';

interface CharacterStudioPanelProps {
  activeCharacterId: string;
  savedCharacters: SavedCharacterEntry[];
  customization: CharacterCustomization;
  posture: PostureMode;
  lighting: StudioLightingConfig;
  imageTo3D: ImageTo3DState;
  background: BackgroundThemeConfig;
  accentColor: string;
  customGLB: LoadedGLBAsset | null;
  onUpdateCustomization: (patch: Partial<CharacterCustomization>) => void;
  onUpdatePosture: (p: PostureMode) => void;
  onUpdateLighting: (patch: Partial<StudioLightingConfig>) => void;
  onTriggerAnimation: (anim: AnimationState) => void;
  onSelectSavedCharacter: (entry: SavedCharacterEntry) => void;
  onSaveCurrentCharacter: (
    nameOverride?: string,
    category?: CharacterCategory,
    options?: { overrideGLB?: LoadedGLBAsset | null },
  ) => Promise<void> | void;
  onCreateNewCharacter: () => void;
  onDuplicateCharacter: () => void;
  onDeleteCharacter: (id: string) => void;
  onImportCharacterJSON: (entry: SavedCharacterEntry) => void;
  onApplyVisionResult: (payload: {
    customization: CharacterCustomization;
    imageTo3D: ImageTo3DState;
    background: BackgroundThemeConfig;
    recommendedGender?: 'female' | 'male';
    recommendedTone?: 'warm' | 'friendly' | 'witty' | 'calm' | 'energetic';
  }) => void;
  onUpdateBackground: (bg: BackgroundThemeConfig) => void;
  imageTo3DSettings?: ImageTo3DSettings;
  onUpdateImageTo3DSettings?: (patch: Partial<ImageTo3DSettings>) => void;
  onImportGLB: (asset: LoadedGLBAsset) => void;
  onClearGLB: () => void;
  onExportActiveGLB: () => Promise<ArrayBuffer>;
  onExportActiveGLTF?: () => Promise<string>;
  onClose: () => void;
}

type StudioTab = 'library' | 'customize' | 'tester' | 'image3d';

const CATEGORY_TABS: Array<'All' | CharacterCategory> = [
  'All',
  'Robots',
  'Mascots',
  'Companions',
  'Pets & Creatures',
  'Heroic Concepts',
];

const TEST_ANIMATIONS: Array<{ id: AnimationState; label: string }> = [
  { id: 'idle', label: 'Idle' },
  { id: 'breathing', label: 'Breathing' },
  { id: 'waving', label: 'Wave' },
  { id: 'clapping', label: 'Clap' },
  { id: 'nodding', label: 'Nod' },
  { id: 'shaking_head', label: 'Shake Head' },
  { id: 'thumbs_up', label: 'Thumbs Up' },
  { id: 'shy', label: 'Shy' },
  { id: 'dancing', label: 'Dance' },
  { id: 'happy_jump', label: 'Happy Jump' },
  { id: 'celebrating', label: 'Celebrate' },
  { id: 'pointing', label: 'Point' },
  { id: 'stretching', label: 'Stretch' },
  { id: 'looking_around', label: 'Look Around' },
  { id: 'thinking', label: 'Think' },
  { id: 'talking', label: 'Talk' },
  { id: 'walking', label: 'Walk' },
  { id: 'running', label: 'Run' },
  { id: 'turning', label: 'Turn' },
  { id: 'jumping', label: 'Jump' },
  { id: 'working', label: 'Work' },
  { id: 'sleeping', label: 'Sleep' },
  { id: 'waking_up', label: 'Wake Up' },
  { id: 'error', label: 'Alert' },
];

const TEST_EXPRESSIONS: ExpressionState[] = [
  'neutral',
  'smile',
  'happy',
  'excited',
  'thinking',
  'surprised',
  'confused',
  'sad',
  'sleepy',
  'wink',
  'shy',
  'proud',
];

interface ImageSlotState {
  dataUrl: string;
  base64: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  name: string;
  width: number;
  height: number;
  originalSizeBytes: number;
  processedSizeBytes: number;
  resized: boolean;
}

interface ProviderCapabilities {
  geminiVisionConfigured: boolean;
  meshyConfigured: boolean;
  tripoConfigured: boolean;
}

interface GenerationDebugInfo {
  provider: ImageTo3DProviderId;
  httpStatus?: number;
  errorCode?: string;
  elapsedMs?: number;
  modelName?: string;
  jobId?: string;
  imageInfo?: string;
}

async function preprocessImageFile(file: File): Promise<ImageSlotState> {
  const check = validateImageFileMeta({
    name: file.name,
    type: file.type,
    size: file.size,
  });
  if (!check.valid || !check.normalizedMimeType) {
    throw new Error(check.error || 'Invalid image format.');
  }

  const targetMime = check.normalizedMimeType;
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image format: unable to decode image pixels.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || 512;
    const natH = img.naturalHeight || 512;
    const norm = calculateNormalizedDimensions(natW, natH);

    let dataUrl = '';
    if (norm.resized) {
      const canvas = document.createElement('canvas');
      canvas.width = norm.width;
      canvas.height = norm.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Failed to initialize image normalization canvas.');
      }
      ctx.drawImage(img, 0, 0, norm.width, norm.height);
      dataUrl = canvas.toDataURL(targetMime, targetMime === 'image/png' ? undefined : 0.9);
    } else {
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
    }

    const comma = dataUrl.indexOf(',');
    const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
    const processedSizeBytes = Math.floor((base64.length * 3) / 4);

    if (!base64) {
      throw new Error('Image processing failed: empty output.');
    }

    return {
      dataUrl,
      base64,
      mimeType: targetMime,
      name: file.name,
      width: norm.width,
      height: norm.height,
      originalSizeBytes: file.size,
      processedSizeBytes,
      resized: norm.resized,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const CharacterStudioPanel: React.FC<CharacterStudioPanelProps> = ({
  activeCharacterId,
  savedCharacters,
  customization,
  posture,
  lighting,
  imageTo3D,
  background,
  accentColor,
  customGLB,
  onUpdateCustomization,
  onUpdatePosture,
  onUpdateLighting,
  onTriggerAnimation,
  onSelectSavedCharacter,
  onSaveCurrentCharacter,
  onCreateNewCharacter,
  onDuplicateCharacter,
  onDeleteCharacter,
  onImportCharacterJSON,
  onApplyVisionResult,
  onUpdateBackground,
  imageTo3DSettings,
  onUpdateImageTo3DSettings,
  onImportGLB,
  onClearGLB,
  onExportActiveGLB,
  onExportActiveGLTF,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('library');
  const [selectedCategory, setSelectedCategory] = useState<'All' | CharacterCategory>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [crudStatus, setCrudStatus] = useState<string | null>(null);

  const [frontSlot, setFrontSlot] = useState<ImageSlotState | null>(null);
  const [sideSlot, setSideSlot] = useState<ImageSlotState | null>(null);
  const [backSlot, setBackSlot] = useState<ImageSlotState | null>(null);
  const [bgSlot, setBgSlot] = useState<ImageSlotState | null>(null);
  const [notes, setNotes] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<ImageTo3DProviderId>('gemini_parametric');
  const [capabilities, setCapabilities] = useState<ProviderCapabilities>({
    geminiVisionConfigured: true,
    meshyConfigured: false,
    tripoConfigured: false,
  });

  const [analyzing, setAnalyzing] = useState(false);
  const [generationStep, setGenerationStep] = useState<string>('');
  const [generationProgress, setGenerationProgress] = useState<number>(0);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [debugInfo, setDebugInfo] = useState<GenerationDebugInfo | null>(null);
  const [glbReport, setGlbReport] = useState<GLBValidationReport | null>(customGLB?.report ?? null);
  const [glbError, setGlbError] = useState<string | null>(null);
  const [savingCharacter, setSavingCharacter] = useState(false);
  const [finishingOpts, setFinishingOpts] = useState<FinishingOptions>(() =>
    imageTo3DSettings
      ? {
          preserveOriginal: imageTo3DSettings.preserveOriginalDefault,
          fixNormals: imageTo3DSettings.fixNormals,
          centerAndGround: imageTo3DSettings.centerAndGround,
          normalizeScale: true,
          cleanupBrokenFragments: imageTo3DSettings.cleanupBrokenFragments,
          simplifyRatio: imageTo3DSettings.simplifyRatio,
        }
      : createDefaultFinishingOptions(),
  );
  const [applyingFinish, setApplyingFinish] = useState(false);

  const frontRef = useRef<HTMLInputElement | null>(null);
  const sideRef = useRef<HTMLInputElement | null>(null);
  const backRef = useRef<HTMLInputElement | null>(null);
  const bgRef = useRef<HTMLInputElement | null>(null);
  const glbRef = useRef<HTMLInputElement | null>(null);
  const jsonImportRef = useRef<HTMLInputElement | null>(null);
  const genAbortRef = useRef<AbortController | null>(null);
  const activeJobRef = useRef<string | null>(null);

  useEffect(() => {
    setGlbReport(customGLB?.report ?? null);
  }, [customGLB]);

  useEffect(() => {
    if (imageTo3DSettings?.preferredProvider) {
      setSelectedProvider(imageTo3DSettings.preferredProvider);
    }
  }, [imageTo3DSettings?.preferredProvider]);

  useEffect(() => {
    let active = true;
    fetch('/api/ai/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: {
        external3d?: {
          geminiVisionConfigured?: boolean;
          meshyConfigured?: boolean;
          tripoConfigured?: boolean;
        };
      } | null) => {
        if (!active || !data?.external3d) return;
        setCapabilities({
          geminiVisionConfigured: Boolean(data.external3d.geminiVisionConfigured),
          meshyConfigured: Boolean(data.external3d.meshyConfigured),
          tripoConfigured: Boolean(data.external3d.tripoConfigured),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
      genAbortRef.current?.abort();
    };
  }, []);

  const filteredCharacters =
    selectedCategory === 'All'
      ? savedCharacters
      : savedCharacters.filter((c) => c.category === selectedCategory);

  const handleExportJSON = () => {
    const payload: SavedCharacterEntry = {
      id: activeCharacterId || `char-${Date.now()}`,
      name: customization.name,
      category: customization.archetype === 'robot_companion' ? 'Robots' : 'Companions',
      summary: `Custom ${customization.name} exported from NEXA Character Studio`,
      posture,
      customization,
      updatedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${customization.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.nexa-character.json`;
    a.click();
    URL.revokeObjectURL(url);
    setCrudStatus(`Exported "${customization.name}" JSON.`);
  };

  const handleImportJSON = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as Partial<SavedCharacterEntry>;
      if (!parsed.customization || !parsed.name) {
        throw new Error('Invalid character JSON structure.');
      }
      const imported: SavedCharacterEntry = {
        id: `char-${Date.now()}`,
        name: parsed.name,
        category: parsed.category || 'Robots',
        summary: parsed.summary || 'Imported companion JSON',
        posture: parsed.posture || 'standing',
        customization: { ...createDefaultCustomization(), ...parsed.customization },
        updatedAt: new Date().toISOString(),
      };
      onImportCharacterJSON(imported);
      setCrudStatus(`Imported "${imported.name}" into library.`);
    } catch (err) {
      setCrudStatus(err instanceof Error ? err.message : 'Unable to import JSON.');
    }
    e.target.value = '';
  };

  const handleImagePick = async (
    file: File | undefined,
    setter: (v: ImageSlotState | null) => void,
    inputEl?: HTMLInputElement | null,
  ) => {
    if (!file) return;
    setAnalysisError(null);
    try {
      const loaded = await preprocessImageFile(file);
      setter(loaded);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Invalid image format.');
    } finally {
      if (inputEl) inputEl.value = '';
    }
  };

  const handleCancelGeneration = async () => {
    const jobId = activeJobRef.current;
    activeJobRef.current = null;
    genAbortRef.current?.abort();
    genAbortRef.current = null;
    if (jobId) {
      fetch(`/api/character/image-to-3d/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
      }).catch(() => {});
    }
    setAnalyzing(false);
    setGenerationStep('');
    setGenerationProgress(0);
    setAnalysisError('Generation cancelled by user.');
  };

  const handleGenerate3D = async () => {
    if (!frontSlot && !sideSlot && !backSlot) {
      setAnalysisError('Upload at least a Front character image (JPG, JPEG, PNG, or WebP) first.');
      return;
    }

    if ((selectedProvider === 'meshy' || selectedProvider === 'tripo') && !frontSlot) {
      setAnalysisError('Meshy / Tripo3D require a Front reference image.');
      return;
    }

    genAbortRef.current?.abort();
    const ctrl = new AbortController();
    genAbortRef.current = ctrl;
    const startedAt = Date.now();

    setAnalyzing(true);
    setAnalysisError(null);
    setGenerationProgress(15);
    setGenerationStep('Preparing normalized image payload...');
    setDebugInfo({
      provider: selectedProvider,
      imageInfo: frontSlot
        ? `${frontSlot.width}×${frontSlot.height} (${formatBytes(frontSlot.processedSizeBytes)}, ${frontSlot.mimeType})`
        : undefined,
    });

    try {
      if (selectedProvider === 'meshy' || selectedProvider === 'tripo') {
        setGenerationProgress(25);
        setGenerationStep(`Submitting image to ${selectedProvider === 'meshy' ? 'Meshy' : 'Tripo3D'}...`);

        const submitRes = await fetch('/api/character/image-to-3d', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            provider: selectedProvider,
            frontImage: { base64: frontSlot!.base64, mimeType: frontSlot!.mimeType },
            enablePbr: true,
          }),
        });

        const submitData = (await submitRes.json().catch(() => ({}))) as {
          job?: { jobId: string; status: string; progress: number; stageLabel: string };
          code?: string;
          error?: string;
        };

        if (!submitRes.ok || !submitData.job) {
          setDebugInfo((prev) => ({
            provider: selectedProvider,
            ...prev,
            httpStatus: submitRes.status,
            errorCode: submitData.code,
            elapsedMs: Date.now() - startedAt,
          }));
          throw new Error(classifyImageTo3DHttpError(submitRes.status, submitData.code, submitData.error));
        }

        const jobId = submitData.job.jobId;
        activeJobRef.current = jobId;
        setDebugInfo((prev) => ({ provider: selectedProvider, ...prev, jobId }));

        let completedJob: {
          status: string;
          modelId?: string;
          modelUrl?: string;
          error?: string;
          errorCode?: string;
        } | null = null;

        while (!ctrl.signal.aborted) {
          await new Promise((r) => setTimeout(r, 2200));
          if (ctrl.signal.aborted) break;

          const pollRes = await fetch(`/api/character/image-to-3d/jobs/${encodeURIComponent(jobId)}`, {
            signal: ctrl.signal,
          });
          const pollData = (await pollRes.json().catch(() => ({}))) as {
            job?: {
              status: string;
              progress: number;
              stageLabel: string;
              modelId?: string;
              modelUrl?: string;
              error?: string;
              errorCode?: string;
            };
            code?: string;
            error?: string;
          };

          if (!pollRes.ok) {
            setDebugInfo((prev) => ({
              provider: selectedProvider,
              ...prev,
              httpStatus: pollRes.status,
              errorCode: pollData.code || pollData.job?.errorCode,
              elapsedMs: Date.now() - startedAt,
            }));
            throw new Error(
              classifyImageTo3DHttpError(
                pollRes.status,
                pollData.code || pollData.job?.errorCode,
                pollData.error || pollData.job?.error,
              ),
            );
          }

          const jobState = pollData.job;
          if (!jobState) continue;

          setGenerationProgress(jobState.progress || 40);
          setGenerationStep(jobState.stageLabel || 'Generating 3D mesh...');

          if (jobState.status === 'cancelled') {
            return;
          }
          if (jobState.status === 'failed') {
            throw new Error(jobState.error || 'External 3D generation failed.');
          }
          if (jobState.status === 'completed' && jobState.modelUrl) {
            completedJob = jobState;
            break;
          }
        }

        if (!completedJob || !completedJob.modelUrl) {
          return;
        }

        setGenerationProgress(95);
        setGenerationStep('Loading & validating .GLB in Three.js viewer...');

        const fileName = `${(frontSlot?.name || 'character').replace(/\.[^.]+$/, '')}.glb`;
        const asset = await loadAndValidateGLBFromUrl(
          completedJob.modelUrl,
          fileName,
          completedJob.modelId,
          ctrl.signal,
        );

        setGlbReport(asset.report);
        onImportGLB(asset);
        setGenerationProgress(100);
        setGenerationStep('3D character ready');
        setDebugInfo((prev) => ({
          provider: selectedProvider,
          ...prev,
          httpStatus: 200,
          elapsedMs: Date.now() - startedAt,
        }));
        return;
      }

      // Gemini Vision + 16-Joint 3D Rig Reconstruction
      setGenerationProgress(42);
      setGenerationStep('Analyzing appearance, geometry & surface colors...');

      const res = await fetch('/api/character/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          frontImage: frontSlot ? { base64: frontSlot.base64, mimeType: frontSlot.mimeType } : undefined,
          sideImage: sideSlot ? { base64: sideSlot.base64, mimeType: sideSlot.mimeType } : undefined,
          backImage: backSlot ? { base64: backSlot.base64, mimeType: backSlot.mimeType } : undefined,
          backgroundImage: bgSlot ? { base64: bgSlot.base64, mimeType: bgSlot.mimeType } : undefined,
          notes,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        analysis?: AnalyzedCharacterPayload;
        model?: string;
        code?: string;
        error?: string;
      };

      setDebugInfo((prev) => ({
        provider: 'gemini_parametric',
        ...prev,
        httpStatus: res.status,
        errorCode: data.code,
        modelName: data.model,
        elapsedMs: Date.now() - startedAt,
      }));

      if (!res.ok || !data.analysis) {
        throw new Error(classifyImageTo3DHttpError(res.status, data.code, data.error));
      }

      setGenerationProgress(82);
      setGenerationStep('Building interactive 3D geometry & rig...');

      const built = buildCharacterFromVisionAnalysis(data.analysis, {
        hasFront: Boolean(frontSlot),
        hasSide: Boolean(sideSlot),
        hasBack: Boolean(backSlot),
        frontImageDataUrl: frontSlot?.dataUrl,
        sideImageDataUrl: sideSlot?.dataUrl,
        backImageDataUrl: backSlot?.dataUrl,
      });

      const finalBg: BackgroundThemeConfig = bgSlot
        ? {
            ...built.suggestedBackground,
            mode: 'reference_image',
            referenceImageDataUrl: bgSlot.dataUrl,
          }
        : built.suggestedBackground;

      onClearGLB();
      setGlbReport(null);
      onApplyVisionResult({
        customization: built.customization,
        imageTo3D: built.imageTo3D,
        background: finalBg,
        recommendedGender: data.analysis.recommendedVoiceGender,
        recommendedTone: data.analysis.recommendedTone,
      });
      setGenerationProgress(100);
      setGenerationStep('3D character reconstructed');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setAnalysisError(err instanceof Error ? err.message : 'Image-to-3D generation failed.');
      setGenerationStep('');
      setGenerationProgress(0);
    } finally {
      activeJobRef.current = null;
      genAbortRef.current = null;
      setAnalyzing(false);
    }
  };

  const handleBackgroundPick = async (file: File | undefined) => {
    if (!file) return;
    setAnalysisError(null);
    try {
      const loaded = await preprocessImageFile(file);
      setBgSlot(loaded);
      onUpdateBackground({
        ...background,
        enabled: true,
        mode: 'reference_image',
        referenceImageDataUrl: loaded.dataUrl,
        atmosphereLabel: file.name.replace(/\.[^.]+$/, ''),
      });
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Invalid image format.');
    }
  };

  const handleGLBPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGlbError(null);
    try {
      const asset = await loadAndValidateGLBFile(file);
      // Persist uploaded binary .glb to local disk so page reloads preserve it
      if (asset.sourceBuffer && file.name.toLowerCase().endsWith('.glb')) {
        try {
          const saveRes = await fetch('/api/models', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: file.name,
              base64: arrayBufferToBase64(asset.sourceBuffer),
            }),
          });
          if (saveRes.ok) {
            const saved = (await saveRes.json()) as { modelId?: string };
            if (saved.modelId) {
              asset.modelId = saved.modelId;
            }
          }
        } catch {
          // Keep in-memory GLB active even if disk backup fails
        }
      }
      setGlbReport(asset.report);
      onImportGLB(asset);
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Model loading failed: unable to parse GLB/GLTF.');
    }
    e.target.value = '';
  };

  const handleExportGLBDownload = async () => {
    setGlbError(null);
    try {
      const buffer = await onExportActiveGLB();
      const blob = new Blob([buffer], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${customization.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'nexa-character'}.glb`;
      a.click();
      URL.revokeObjectURL(url);
      setCrudStatus(`Exported "${customization.name}.glb".`);
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Failed to export 3D model to GLB.');
    }
  };

  const handleExportGLTFDownload = async () => {
    if (!onExportActiveGLTF) return;
    setGlbError(null);
    try {
      const jsonStr = await onExportActiveGLTF();
      const blob = new Blob([jsonStr], { type: 'model/gltf+json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${customization.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'nexa-character'}.gltf`;
      a.click();
      URL.revokeObjectURL(url);
      setCrudStatus(`Exported "${customization.name}.gltf".`);
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Failed to export 3D model to GLTF.');
    }
  };

  const handleApplyFinishing = async () => {
    const rawBuf = customGLB?.rawOriginalBuffer || customGLB?.sourceBuffer;
    if (!rawBuf || !customGLB) return;
    setApplyingFinish(true);
    setGlbError(null);
    try {
      const finished = await applyModelFinishing(
        rawBuf,
        customGLB.report.fileName,
        finishingOpts,
        customGLB.modelId,
      );
      setGlbReport(finished.report);
      onImportGLB(finished);
      onUpdateImageTo3DSettings?.({
        preserveOriginalDefault: finishingOpts.preserveOriginal,
        fixNormals: finishingOpts.fixNormals,
        centerAndGround: finishingOpts.centerAndGround,
        cleanupBrokenFragments: finishingOpts.cleanupBrokenFragments,
        simplifyRatio: finishingOpts.simplifyRatio,
      });
      setCrudStatus(
        finishingOpts.preserveOriginal
          ? 'Restored original unmodified 3D model.'
          : 'Applied mesh finishing, normals, and grounding.',
      );
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Failed to apply mesh finishing.');
    } finally {
      setApplyingFinish(false);
    }
  };

  const handleSaveGeneratedCharacter = async (closeAfter: boolean) => {
    setSavingCharacter(true);
    setAnalysisError(null);
    try {
      await onSaveCurrentCharacter(customization.name);
      setCrudStatus(`Saved "${customization.name}" to library.`);
      if (closeAfter) onClose();
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Failed to save character.');
    } finally {
      setSavingCharacter(false);
    }
  };

  return (
    <aside
      aria-label="3D Character Studio"
      className="fixed top-[53px] right-0 bottom-0 z-30 w-full sm:w-[480px] border-l border-white/[0.08] bg-[#121826] flex flex-col shadow-2xl"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] bg-[#0f1522]">
        <div>
          <h2 className="font-display text-base font-semibold text-[#f4f6fa]">
            3D Character Studio
          </h2>
          <p className="text-xs text-slate-400">
            Customize geometry, colors, library presets, lighting & animations live.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Character Studio"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Studio Sub-Navigation */}
      <div role="tablist" aria-label="Studio sections" className="grid grid-cols-4 border-b border-white/[0.08] bg-[#0f1522]">
        {[
          { id: 'library' as const, label: 'Library' },
          { id: 'customize' as const, label: 'Customize' },
          { id: 'tester' as const, label: 'Test & Light' },
          { id: 'image3d' as const, label: 'Image / GLB' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={activeTab === tab.id ? { borderColor: accentColor, color: '#f4f6fa' } : undefined}
            className={`py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'border-current text-[#f4f6fa] bg-white/[0.03]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto nexa-scroll px-5 py-4 space-y-5">
        {activeTab === 'library' && (
          <div className="space-y-4">
            {/* CRUD Toolbar */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onCreateNewCharacter();
                  setCrudStatus('Created new custom robot draft.');
                  setActiveTab('customize');
                }}
                className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/30 text-xs font-medium text-sky-200 inline-flex items-center gap-1 hover:bg-sky-500/30 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onDuplicateCharacter();
                  setCrudStatus(`Duplicated "${customization.name}".`);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveCurrentCharacter(customization.name);
                  setCrudStatus(`Saved changes to "${customization.name}".`);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-xs font-medium text-emerald-200 inline-flex items-center gap-1 hover:bg-emerald-500/30 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={handleExportJSON}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-xs text-slate-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>
              <input
                ref={jsonImportRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportJSON}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => jsonImportRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/10 text-xs text-slate-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import</span>
              </button>
            </div>

            {crudStatus && (
              <div className="rounded-lg border border-sky-400/25 bg-sky-950/35 px-3 py-1.5 text-xs text-sky-200">
                {crudStatus}
              </div>
            )}

            {/* Category Filter Tabs */}
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_TABS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                    selectedCategory === cat
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                      : 'bg-white/[0.04] text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Saved Characters Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredCharacters.map((entry) => {
                const isSelected = entry.id === activeCharacterId && !customGLB;
                const isBuiltIn = CHARACTER_PRESETS.some((p) => p.id === entry.id);
                return (
                  <div
                    key={entry.id}
                    className={`rounded-xl border p-3 transition-colors space-y-2 ${
                      isSelected
                        ? 'border-sky-400/55 bg-sky-500/10'
                        : 'border-white/10 bg-[#171f30] hover:border-white/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSavedCharacter(entry);
                        setCrudStatus(`Loaded "${entry.name}".`);
                      }}
                      className="w-full text-left cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5">
                        {entry.thumbnailDataUrl && (
                          <img
                            src={entry.thumbnailDataUrl}
                            alt={`${entry.name} thumbnail`}
                            className="w-11 h-11 rounded-lg object-cover border border-white/10 shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#f4f6fa] truncate">
                              {entry.name}
                            </span>
                            <span className="text-[10px] text-sky-300 shrink-0">
                              {entry.glbModelId ? 'GLB' : entry.category}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 line-clamp-2 mt-1 leading-snug">
                            {entry.summary}
                          </p>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.07]">
                      <div className="flex items-center gap-1">
                        <span
                          className="w-3 h-3 rounded-full border border-white/20"
                          style={{ backgroundColor: entry.customization.primaryColor }}
                        />
                        <span
                          className="w-3 h-3 rounded-full border border-white/20"
                          style={{ backgroundColor: entry.customization.secondaryColor }}
                        />
                        <span
                          className="w-3 h-3 rounded-full border border-white/20"
                          style={{ backgroundColor: entry.customization.accentColor }}
                        />
                      </div>

                      {!isBuiltIn && savedCharacters.length > 1 && (
                        confirmDeleteId === entry.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteCharacter(entry.id);
                                setConfirmDeleteId(null);
                                setCrudStatus(`Deleted "${entry.name}".`);
                              }}
                              className="px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 rounded text-[10px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(entry.id)}
                            aria-label={`Delete ${entry.name}`}
                            className="p-1 rounded text-slate-400 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'customize' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Character Name</span>
                <input
                  type="text"
                  value={customization.name}
                  onChange={(e) => onUpdateCustomization({ name: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Archetype</span>
                <select
                  value={customization.archetype}
                  onChange={(e) => onUpdateCustomization({ archetype: e.target.value as CharacterArchetype })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="robot_companion">Robot Companion (3D Chibi)</option>
                  <option value="stylized_human">Stylized Human</option>
                  <option value="anime">Anime Companion</option>
                  <option value="chibi">Chibi Humanoid</option>
                  <option value="futuristic">Futuristic</option>
                  <option value="fantasy">Fantasy</option>
                  <option value="creature">Pet / Creature</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Head Shape</span>
                <select
                  value={customization.headShape || 'rounded_dome'}
                  onChange={(e) => onUpdateCustomization({ headShape: e.target.value as RobotHeadShape })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="rounded_dome">Rounded Dome</option>
                  <option value="monitor_tv">Monitor / TV</option>
                  <option value="capsule_pod">Capsule Pod</option>
                  <option value="aero_visor">Aero Visor</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Body Shape</span>
                <select
                  value={customization.bodyShape || 'compact_egg'}
                  onChange={(e) => onUpdateCustomization({ bodyShape: e.target.value as RobotBodyShape })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="compact_egg">Compact Egg</option>
                  <option value="chibi_capsule">Chibi Capsule</option>
                  <option value="armored_mini">Armored Mini</option>
                  <option value="pill_bot">Smooth Pill</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Eye Style</span>
                <select
                  value={customization.eyeShape}
                  onChange={(e) => onUpdateCustomization({ eyeShape: e.target.value as EyeShape })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="visor">OLED Visor LEDs</option>
                  <option value="round">Round Cute</option>
                  <option value="almond">Almond</option>
                  <option value="large_anime">Large Anime</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Mouth Display</span>
                <select
                  value={customization.mouthStyle || 'smile_arc'}
                  onChange={(e) => onUpdateCustomization({ mouthStyle: e.target.value as RobotMouthStyle })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="smile_arc">Smile Arc</option>
                  <option value="led_bar">LED Bar</option>
                  <option value="dot_cute">Dot Cute</option>
                  <option value="waveform">Voice Waveform</option>
                  <option value="none">Visor Only (No Mouth)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Antenna / Ear Style</span>
                <select
                  value={customization.antennaStyle || 'single_beacon'}
                  onChange={(e) => onUpdateCustomization({ antennaStyle: e.target.value as AntennaStyle })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="single_beacon">Single Beacon</option>
                  <option value="dual_ears">Dual Antennas</option>
                  <option value="halo_fin">Aero Fin</option>
                  <option value="rabbit_ears">Playful Ears</option>
                  <option value="none">Clean Dome</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Chest Core Design</span>
                <select
                  value={customization.chestDesign || 'reactor_ring'}
                  onChange={(e) => onUpdateCustomization({ chestDesign: e.target.value as ChestDesign })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="reactor_ring">Reactor Ring</option>
                  <option value="hex_core">Hex Core</option>
                  <option value="heart_led">Heart LED</option>
                  <option value="badge_strip">Badge Strip</option>
                  <option value="minimal">Minimal Smooth</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Arm Style</span>
                <select
                  value={customization.armStyle || 'chibi_mittens'}
                  onChange={(e) => onUpdateCustomization({ armStyle: e.target.value as RobotArmStyle })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="chibi_mittens">Chibi Mittens</option>
                  <option value="articulated_hands">Articulated Fingers</option>
                  <option value="paddle_fins">Paddle Fins</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Leg / Hover Style</span>
                <select
                  value={customization.legStyle || 'compact_boots'}
                  onChange={(e) => onUpdateCustomization({ legStyle: e.target.value as RobotLegStyle })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="compact_boots">Compact Boots</option>
                  <option value="stubby_paws">Soft Paws</option>
                  <option value="hover_thruster">Hover Thruster</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Accessory</span>
                <select
                  value={customization.accessory}
                  onChange={(e) => onUpdateCustomization({ accessory: e.target.value as AccessoryType })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="headphones">Headset + Mic</option>
                  <option value="none">None</option>
                  <option value="glasses">Glasses</option>
                  <option value="scarf">Scarf</option>
                  <option value="halo">Halo</option>
                  <option value="visor">Visor</option>
                  <option value="horns">Horns</option>
                  <option value="wings">Wings</option>
                  <option value="cape">Cape</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Surface Finish</span>
                <select
                  value={customization.surfaceFinish}
                  onChange={(e) => onUpdateCustomization({ surfaceFinish: e.target.value as SurfaceFinish })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                >
                  <option value="ceramic">Glossy Ceramic</option>
                  <option value="satin">Soft Satin</option>
                  <option value="metallic">Brushed Metallic</option>
                  <option value="matte">Matte Shell</option>
                </select>
              </label>
            </div>

            {customization.archetype !== 'robot_companion' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Hair Style</span>
                  <select
                    value={customization.hairStyle}
                    onChange={(e) => onUpdateCustomization({ hairStyle: e.target.value as HairStyle })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="bob">Bob</option>
                    <option value="short">Short</option>
                    <option value="long">Long Flowing</option>
                    <option value="twintails">Twintails</option>
                    <option value="ponytail">Ponytail</option>
                    <option value="spiky">Spiky</option>
                    <option value="ears_animal">Animal Ears</option>
                    <option value="none">None</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Body Build</span>
                  <select
                    value={customization.bodyType}
                    onChange={(e) => onUpdateCustomization({ bodyType: e.target.value as BodyType })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa]"
                  >
                    <option value="chibi">Chibi</option>
                    <option value="balanced">Balanced</option>
                    <option value="petite">Petite</option>
                    <option value="athletic">Athletic</option>
                  </select>
                </label>
              </div>
            )}

            {/* Color Pickers */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Shell / Primary', key: 'primaryColor' as const },
                { label: 'Pods / Trim', key: 'secondaryColor' as const },
                { label: 'LED / Accent', key: 'accentColor' as const },
                { label: 'Eye LED', key: 'eyeColor' as const },
                { label: 'Face / Skin', key: 'skinColor' as const },
                { label: 'Boots', key: 'footwearColor' as const },
              ].map((c) => (
                <label
                  key={c.key}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-white/10 cursor-pointer"
                >
                  <span className="text-[11px] text-slate-300 truncate pr-1">{c.label}</span>
                  <input
                    type="color"
                    value={customization[c.key]}
                    onChange={(e) => onUpdateCustomization({ [c.key]: e.target.value })}
                    className="w-5 h-5 rounded bg-transparent border-0 cursor-pointer shrink-0"
                  />
                </label>
              ))}
            </div>

            {/* Scale & Material Sliders */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Height Scale</span>
                  <span className="tabular-nums">{customization.heightScale.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={1.25}
                  step={0.01}
                  value={customization.heightScale}
                  onChange={(e) => onUpdateCustomization({ heightScale: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Head Ratio</span>
                  <span className="tabular-nums">{customization.headScale.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.85}
                  max={1.3}
                  step={0.01}
                  value={customization.headScale}
                  onChange={(e) => onUpdateCustomization({ headScale: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Metallic Detail</span>
                  <span className="tabular-nums">{Math.round((customization.metallicDetail ?? 0.65) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={customization.metallicDetail ?? 0.65}
                  onChange={(e) => onUpdateCustomization({ metallicDetail: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Eye Glow</span>
                  <span className="tabular-nums">{(customization.eyeGlowIntensity ?? 1.25).toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.0}
                  step={0.05}
                  value={customization.eyeGlowIntensity ?? 1.25}
                  onChange={(e) => onUpdateCustomization({ eyeGlowIntensity: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
            </div>
          </div>
        )}

        {activeTab === 'tester' && (
          <div className="space-y-5">
            {/* Posture Switcher */}
            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-200">Posture</h3>
              <div className="flex flex-wrap gap-1.5">
                {(['standing', 'sitting', 'leaning', 'resting', 'floating'] as PostureMode[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onUpdatePosture(p)}
                    className={`px-3 py-1.5 rounded-lg text-xs capitalize cursor-pointer ${
                      posture === p
                        ? 'bg-sky-500/25 border border-sky-400/50 text-sky-100'
                        : 'bg-[#171f30] border border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </section>

            {/* Facial Expressions */}
            <section className="space-y-2 pt-4 border-t border-white/[0.08]">
              <h3 className="text-xs font-semibold text-slate-200">Expression Tester</h3>
              <div className="flex flex-wrap gap-1.5">
                {TEST_EXPRESSIONS.map((exp) => (
                  <button
                    key={exp}
                    type="button"
                    onClick={() => onUpdateCustomization({ expression: exp })}
                    className={`px-2.5 py-1 rounded-lg text-xs capitalize cursor-pointer ${
                      customization.expression === exp
                        ? 'bg-sky-500/25 border border-sky-400/50 text-sky-100'
                        : 'bg-[#171f30] border border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {exp}
                  </button>
                ))}
              </div>
            </section>

            {/* Live Animation Tester */}
            <section className="space-y-2 pt-4 border-t border-white/[0.08]">
              <h3 className="text-xs font-semibold text-slate-200">Animation Tester</h3>
              <div className="grid grid-cols-3 gap-1.5">
                {TEST_ANIMATIONS.map((anim) => (
                  <button
                    key={anim.id}
                    type="button"
                    onClick={() => onTriggerAnimation(anim.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#171f30] border border-white/10 hover:border-sky-400/50 text-xs text-slate-200 cursor-pointer text-left truncate"
                  >
                    {anim.label}
                  </button>
                ))}
              </div>
            </section>

            {/* Studio Lighting & Background */}
            <section className="space-y-3 pt-4 border-t border-white/[0.08]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Sun className="w-3.5 h-3.5 text-sky-300" />
                  <span>Studio Lighting</span>
                </div>
                <span className="text-[11px] tabular-nums text-slate-400">
                  {Math.round(lighting.intensity * 100)}%
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'studio', label: 'Studio Pearl' },
                    { id: 'soft_daylight', label: 'Soft Daylight' },
                    { id: 'cyber_cyan', label: 'Cyber Cyan' },
                    { id: 'warm_desk', label: 'Warm Desk' },
                  ] as Array<{ id: LightingPreset; label: string }>
                ).map((lp) => (
                  <button
                    key={lp.id}
                    type="button"
                    onClick={() => onUpdateLighting({ preset: lp.id })}
                    className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                      lighting.preset === lp.id
                        ? 'bg-sky-500/25 border border-sky-400/50 text-sky-100'
                        : 'bg-[#171f30] border border-white/10 text-slate-300'
                    }`}
                  >
                    {lp.label}
                  </button>
                ))}
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Light Intensity</span>
                <input
                  type="range"
                  min={0.5}
                  max={1.6}
                  step={0.05}
                  value={lighting.intensity}
                  onChange={(e) => onUpdateLighting({ intensity: Number(e.target.value) })}
                  className="w-full"
                />
              </label>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onUpdateBackground(deriveBackgroundFromCharacter(customization))}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 cursor-pointer"
                >
                  Match Character Colors
                </button>
                <input
                  ref={bgRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleBackgroundPick(e.target.files?.[0])}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => bgRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 cursor-pointer"
                >
                  Background Image
                </button>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'image3d' && (
          <div className="space-y-5">
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">1. Upload Character Images</h3>
                <span className="text-[11px] text-slate-400">JPG, PNG, WebP · Max 10 MB</span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: 'Front', slot: frontSlot, setter: setFrontSlot, ref: frontRef, preview: imageTo3D.frontImageDataUrl },
                  { label: 'Side', slot: sideSlot, setter: setSideSlot, ref: sideRef, preview: imageTo3D.sideImageDataUrl },
                  { label: 'Back', slot: backSlot, setter: setBackSlot, ref: backRef, preview: imageTo3D.backImageDataUrl },
                ].map((item) => {
                  const thumb = item.slot?.dataUrl || item.preview;
                  return (
                    <div key={item.label} className="space-y-1">
                      <div className="relative">
                        <input
                          ref={item.ref}
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                          aria-label={`Upload ${item.label} reference image`}
                          onChange={(e) => handleImagePick(e.target.files?.[0], item.setter, e.target)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => item.ref.current?.click()}
                          className="w-full h-24 rounded-xl border border-dashed border-white/15 bg-white/[0.02] hover:border-sky-400/50 flex flex-col items-center justify-center gap-1.5 overflow-hidden cursor-pointer"
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={`${item.label} character reference`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <>
                              <ImagePlus className="w-4 h-4 text-slate-400" />
                              <span className="text-[11px] text-slate-400">{item.label}</span>
                            </>
                          )}
                        </button>
                      </div>

                      {item.slot ? (
                        <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                          <span className="truncate tabular-nums">
                            {item.slot.width}×{item.slot.height}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`Replace ${item.label} image`}
                              onClick={() => item.ref.current?.click()}
                              className="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/15 text-slate-200 cursor-pointer"
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${item.label} image`}
                              onClick={() => item.setter(null)}
                              className="p-0.5 rounded text-slate-400 hover:text-rose-300 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="text-[10px] text-center text-slate-500">
                          {item.label === 'Front' ? 'Required' : 'Optional'}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 2. Generation Service Selector */}
              <div className="space-y-1.5 pt-1">
                <span className="block text-xs font-medium text-slate-300">2. 3D Generation Pipeline</span>
                <div className="grid grid-cols-1 gap-1.5">
                  {[
                    {
                      id: 'gemini_parametric' as const,
                      title: 'Gemini Vision + 3D Rig',
                      sub: capabilities.geminiVisionConfigured
                        ? 'Multi-view analysis mapped to articulated 3D character + GLB export'
                        : 'Requires GEMINI_API_KEY on server',
                      ready: capabilities.geminiVisionConfigured,
                    },
                    {
                      id: 'meshy' as const,
                      title: 'Meshy Image-to-3D (.GLB Mesh)',
                      sub: capabilities.meshyConfigured
                        ? 'External textured PBR .glb mesh synthesis via Meshy v2'
                        : 'MESHY_API_KEY not configured on server',
                      ready: capabilities.meshyConfigured,
                    },
                    {
                      id: 'tripo' as const,
                      title: 'Tripo3D Image-to-3D (.GLB Mesh)',
                      sub: capabilities.tripoConfigured
                        ? 'External PBR .glb mesh synthesis via Tripo3D v3'
                        : 'TRIPO_API_KEY not configured on server',
                      ready: capabilities.tripoConfigured,
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSelectedProvider(opt.id);
                        setAnalysisError(null);
                      }}
                      className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                        selectedProvider === opt.id
                          ? 'border-sky-400/50 bg-sky-500/10'
                          : 'border-white/10 bg-[#171f30] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-100">{opt.title}</span>
                        <span
                          className={`text-[10px] font-medium ${
                            opt.ready ? 'text-emerald-300' : 'text-amber-300'
                          }`}
                        >
                          {opt.ready ? 'Ready' : 'Key Missing'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{opt.sub}</p>
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Character Notes (optional)</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Yellow retro monitor robot, black titanium joints, cheerful LED eyes..."
                  className="w-full px-3 py-2 rounded-lg bg-[#0b0f17] border border-white/10 text-xs text-[#f4f6fa] placeholder:text-slate-500"
                />
              </label>

              {analyzing && (
                <div role="status" className="rounded-xl border border-sky-400/30 bg-sky-950/35 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs text-sky-200">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{generationStep || 'Generating 3D character...'}</span>
                    </span>
                    <span className="tabular-nums">{generationProgress}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-sky-400 transition-all duration-300"
                      style={{ width: `${generationProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {analysisError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/35 bg-rose-950/60 px-3 py-2.5 text-xs text-rose-200 space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                    <span className="leading-snug">{analysisError}</span>
                  </div>
                  {!analyzing && (frontSlot || sideSlot || backSlot) && (
                    <button
                      type="button"
                      onClick={handleGenerate3D}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/35 text-[11px] font-medium text-rose-100 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry Generation</span>
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={handleGenerate3D}
                  style={{ backgroundColor: accentColor }}
                  className="flex-1 py-2.5 rounded-xl text-[#0b0f17] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{analyzing ? 'Generating 3D Model...' : 'Generate 3D Character'}</span>
                </button>
                {analyzing && (
                  <button
                    type="button"
                    onClick={handleCancelGeneration}
                    className="px-3 py-2.5 rounded-xl border border-white/15 bg-white/[0.05] hover:bg-white/10 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>

              {/* Honest 3D Status, Rigging Report & Save/Export */}
              <div className="rounded-xl bg-[#171f30] border border-white/10 p-3 space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">Active 3D Model & Rig Status</span>
                  <span
                    className={`font-medium ${
                      imageTo3D.rigging.rigged ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {imageTo3D.rigging.rigged
                      ? `Rigged (${imageTo3D.rigging.boneCount} joints)`
                      : 'Unrigged Static Mesh'}
                  </span>
                </div>
                <p className="text-slate-300 leading-relaxed">{imageTo3D.detectedSummary}</p>
                <p className="text-slate-400 leading-relaxed">{imageTo3D.rigging.workflowNote}</p>
                {imageTo3D.uncertainDetails.length > 0 && (
                  <ul className="list-disc pl-4 text-slate-400 space-y-0.5">
                    {imageTo3D.uncertainDetails.slice(0, 3).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap gap-2 pt-1.5 border-t border-white/[0.08]">
                  <button
                    type="button"
                    disabled={savingCharacter}
                    onClick={() => handleSaveGeneratedCharacter(false)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/30 font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingCharacter ? 'Saving...' : 'Save Character'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportGLBDownload}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export .GLB</span>
                  </button>
                  {onExportActiveGLTF && (
                    <button
                      type="button"
                      onClick={handleExportGLTFDownload}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export .GLTF</span>
                    </button>
                  )}
                </div>
              </div>

              {debugInfo && (
                <details className="rounded-xl border border-white/10 bg-[#0b0f17] px-3 py-2 text-[11px] text-slate-400">
                  <summary className="cursor-pointer font-medium text-slate-300">
                    Debug Details
                  </summary>
                  <div className="mt-2 space-y-1 font-mono text-[10px]">
                    <div>provider: {debugInfo.provider}</div>
                    {debugInfo.modelName && <div>model: {debugInfo.modelName}</div>}
                    {debugInfo.httpStatus !== undefined && <div>httpStatus: {debugInfo.httpStatus}</div>}
                    {debugInfo.errorCode && <div>errorCode: {debugInfo.errorCode}</div>}
                    {debugInfo.jobId && <div>jobId: {debugInfo.jobId}</div>}
                    {debugInfo.imageInfo && <div>input: {debugInfo.imageInfo}</div>}
                    {debugInfo.elapsedMs !== undefined && <div>elapsedMs: {debugInfo.elapsedMs}</div>}
                  </div>
                </details>
              )}
            </section>

            {/* Model Inspection, Finishing & External GLB/GLTF Importer */}
            <section className="space-y-3 pt-4 border-t border-white/[0.08]">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">Model Inspection, Finishing & .GLB Import</h3>
                <Layers className="w-3.5 h-3.5 text-slate-400" />
              </div>

              {/* Mesh Inspection & Finishing Controls */}
              <div className="rounded-xl bg-[#171f30] border border-white/10 p-3 space-y-2.5 text-[11px]">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-slate-200 font-medium">Preserve Original Generated Model</span>
                  <input
                    type="checkbox"
                    checked={finishingOpts.preserveOriginal}
                    onChange={(e) =>
                      setFinishingOpts((prev) => ({ ...prev, preserveOriginal: e.target.checked }))
                    }
                    className="accent-sky-400"
                  />
                </label>

                <div
                  className={`grid grid-cols-2 gap-2 pt-1 ${
                    finishingOpts.preserveOriginal ? 'opacity-45 pointer-events-none' : ''
                  }`}
                >
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={finishingOpts.fixNormals}
                      onChange={(e) =>
                        setFinishingOpts((prev) => ({ ...prev, fixNormals: e.target.checked }))
                      }
                      className="accent-sky-400"
                    />
                    <span>Fix Normals & Tangents</span>
                  </label>
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={finishingOpts.centerAndGround}
                      onChange={(e) =>
                        setFinishingOpts((prev) => ({
                          ...prev,
                          centerAndGround: e.target.checked,
                          normalizeScale: e.target.checked,
                        }))
                      }
                      className="accent-sky-400"
                    />
                    <span>Ground & Normalize Scale</span>
                  </label>
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer col-span-2">
                    <input
                      type="checkbox"
                      checked={finishingOpts.cleanupBrokenFragments}
                      onChange={(e) =>
                        setFinishingOpts((prev) => ({
                          ...prev,
                          cleanupBrokenFragments: e.target.checked,
                        }))
                      }
                      className="accent-sky-400"
                    />
                    <span>Remove Degenerate Triangles & Broken Fragments</span>
                  </label>
                  <label className="col-span-2 space-y-1">
                    <div className="flex justify-between text-slate-400">
                      <span>Mesh Detail Target</span>
                      <span className="tabular-nums">{Math.round(finishingOpts.simplifyRatio * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.35}
                      max={1}
                      step={0.05}
                      value={finishingOpts.simplifyRatio}
                      onChange={(e) =>
                        setFinishingOpts((prev) => ({
                          ...prev,
                          simplifyRatio: Number(e.target.value),
                        }))
                      }
                      className="w-full"
                    />
                  </label>
                </div>

                {customGLB && (
                  <button
                    type="button"
                    disabled={applyingFinish}
                    onClick={handleApplyFinishing}
                    className="w-full py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/35 hover:bg-sky-500/30 text-sky-100 font-medium cursor-pointer disabled:opacity-50"
                  >
                    {applyingFinish
                      ? 'Processing 3D Geometry...'
                      : finishingOpts.preserveOriginal
                        ? 'Restore Original Unmodified Mesh'
                        : 'Apply Finishing & Re-Inspect'}
                  </button>
                )}
              </div>

              <input
                ref={glbRef}
                type="file"
                accept=".glb,.gltf"
                aria-label="Choose .glb or .gltf 3D file"
                onChange={handleGLBPick}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => glbRef.current?.click()}
                  className="flex-1 py-2 rounded-xl border border-white/15 bg-white/[0.03] hover:bg-white/[0.07] text-xs text-slate-200 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose .glb / .gltf File</span>
                </button>
                {customGLB && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearGLB();
                      setGlbReport(null);
                    }}
                    className="px-3 py-2 rounded-xl border border-white/10 text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Use Parametric Rig
                  </button>
                )}
              </div>
              {glbError && (
                <div role="alert" className="text-xs text-rose-300">
                  {glbError}
                </div>
              )}
              {glbReport && (
                <div className="rounded-xl bg-[#171f30] border border-white/10 p-3 space-y-2 text-[11px] text-slate-300">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-100 truncate pr-2">{glbReport.fileName}</span>
                    <span className="text-slate-400 tabular-nums shrink-0">{formatBytes(glbReport.fileSizeBytes)}</span>
                  </div>
                  <div className="text-slate-400 tabular-nums">
                    {glbReport.meshCount} meshes · {glbReport.triangleCount ?? 0} tris · {glbReport.vertexCount ?? 0} verts · {glbReport.boneCount} bones
                  </div>
                  {customGLB?.finishingSummary && (
                    <div className="rounded-lg bg-[#0b0f17] border border-white/[0.06] p-2 space-y-1 text-[10px]">
                      <div className="flex justify-between text-slate-400">
                        <span>Before: {customGLB.finishingSummary.before.triangleCount} tris / {customGLB.finishingSummary.before.vertexCount} verts</span>
                        <span>After: {customGLB.finishingSummary.after.triangleCount} tris / {customGLB.finishingSummary.after.vertexCount} verts</span>
                      </div>
                      {customGLB.finishingSummary.after.boundsSize && (
                        <div className="text-slate-400 tabular-nums">
                          Dimensions: {customGLB.finishingSummary.after.boundsSize.x}m × {customGLB.finishingSummary.after.boundsSize.y}m × {customGLB.finishingSummary.after.boundsSize.z}m · Degenerate pruned: {customGLB.finishingSummary.after.degenerateTrianglesRemoved}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      <div className="px-5 py-3 border-t border-white/[0.08] bg-[#0f1522] flex items-center gap-2">
        <button
          type="button"
          disabled={savingCharacter}
          onClick={() => handleSaveGeneratedCharacter(true)}
          style={{ backgroundColor: accentColor }}
          className="flex-1 py-2.5 rounded-xl text-[#0b0f17] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-50 cursor-pointer"
        >
          <Check className="w-4 h-4" />
          <span>{savingCharacter ? 'Saving...' : 'Save & Return Home'}</span>
        </button>
      </div>
    </aside>
  );
};
