import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'nexa-state.json');
const MODELS_DIR = path.resolve(DATA_DIR, 'models');
const WORKSPACE_FILES_DIR = path.resolve(process.cwd(), 'workspace-files');
const WINDOWS_AGENT_URL = process.env.NEXA_WINDOWS_AGENT_URL || 'http://127.0.0.1:8765';
const AGENT_SESSION_TOKEN_FILE = path.join(os.tmpdir(), 'nexa-agent-session.token');
const MAX_SINGLE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_GLB_BYTES = 32 * 1024 * 1024;

let serverAutomationStopped = false;

async function getAgentHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let token = (process.env.NEXA_AGENT_TOKEN || '').trim();
  if (!token) {
    try {
      token = (await fs.readFile(AGENT_SESSION_TOKEN_FILE, 'utf8')).trim();
    } catch {
      token = '';
    }
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function probeWindowsAgentStatus() {
  const started = Date.now();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1100);
    const probe = await fetch(`${WINDOWS_AGENT_URL}/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    const latencyMs = Date.now() - started;

    if (!probe.ok) {
      return {
        ok: true,
        status: 'error' as const,
        hostPlatform: os.platform(),
        windowsAgentConnected: false,
        automationStopped: serverAutomationStopped,
        latencyMs,
        windowsAgentUrl: WINDOWS_AGENT_URL,
        workspaceFilesDir: 'workspace-files',
        lastError: `Windows Python agent returned HTTP ${probe.status}`,
      };
    }

    const payload = (await probe.json()) as {
      platform?: string;
      automationStopped?: boolean;
      nativeModules?: { pywin32?: boolean; uiAutomation?: boolean };
      capabilities?: string[];
    };

    const stopped = Boolean(payload.automationStopped) || serverAutomationStopped;
    return {
      ok: true,
      status: 'connected' as const,
      hostPlatform: payload.platform || os.platform(),
      windowsAgentConnected: true,
      automationStopped: stopped,
      latencyMs,
      nativeModules: payload.nativeModules,
      capabilities: payload.capabilities,
      windowsAgentUrl: WINDOWS_AGENT_URL,
      workspaceFilesDir: 'workspace-files',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Agent unreachable';
    return {
      ok: true,
      status: 'disconnected' as const,
      hostPlatform: os.platform(),
      windowsAgentConnected: false,
      automationStopped: serverAutomationStopped,
      windowsAgentUrl: WINDOWS_AGENT_URL,
      workspaceFilesDir: 'workspace-files',
      lastError:
        os.platform() === 'win32'
          ? `Windows Python agent not reachable on ${WINDOWS_AGENT_URL} (${msg})`
          : `Host is ${os.platform()}; native Windows OS agent must run on Windows 10/11 (${WINDOWS_AGENT_URL}).`,
    };
  }
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_GEMINI_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
const ALLOWED_GROQ_MODELS = new Set(['llama-3.3-70b-versatile', 'mixtral-8x7b-32768']);
const ALLOWED_VOICES = new Set(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);

function hasGeminiKey(): boolean {
  const k = process.env.GEMINI_API_KEY;
  return Boolean(k && k.trim().length > 0 && k !== 'MY_GEMINI_API_KEY');
}

function hasGroqKey(): boolean {
  const k = process.env.GROQ_API_KEY;
  return Boolean(k && k.trim().length > 0);
}

function hasTavilyKey(): boolean {
  const k = process.env.TAVILY_API_KEY;
  return Boolean(k && k.trim().length > 0);
}

function hasExaKey(): boolean {
  const k = process.env.EXA_API_KEY;
  return Boolean(k && k.trim().length > 0);
}

function hasMeshyKey(): boolean {
  const k = process.env.MESHY_API_KEY;
  return Boolean(k && k.trim().length > 0);
}

function hasTripoKey(): boolean {
  const k = process.env.TRIPO_API_KEY;
  return Boolean(k && k.trim().length > 0);
}

function redactSecrets(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{12,}/g, '[redacted-key]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/(msy|tsk|gsk)_[A-Za-z0-9_-]{8,}/gi, '[redacted-token]');
}

interface ImageTo3DJobRecord {
  jobId: string;
  provider: 'meshy' | 'tripo';
  remoteTaskId: string;
  status: 'queued' | 'processing' | 'downloading' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  stageLabel: string;
  cancelled: boolean;
  createdAt: number;
  modelId?: string;
  modelUrl?: string;
  fileSizeBytes?: number;
  error?: string;
  errorCode?: string;
  abortController?: AbortController;
}

const imageTo3DJobs = new Map<string, ImageTo3DJobRecord>();

function isValidGlbMagic(buf: Buffer): boolean {
  return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'glTF';
}

function isAllowedModelDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return (
      host === 'assets.meshy.ai' ||
      host.endsWith('.meshy.ai') ||
      host === 'cdn.tripo3d.ai' ||
      host.endsWith('.tripo3d.ai') ||
      host.endsWith('.amazonaws.com') ||
      host.endsWith('.cloudfront.net')
    );
  } catch {
    return false;
  }
}

function extractJsonObject(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function classifyProviderError(err: unknown): {
  status: number;
  code: string;
  message: string;
} {
  const rawMsg = redactSecrets(err instanceof Error ? err.message : String(err));
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403|unauthorized|invalid.*key/i.test(rawMsg)) {
    return {
      status: 401,
      code: 'API_AUTH_FAILED',
      message: 'API authentication failed. Verify the server API key configuration.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429|rate limit|quota/i.test(rawMsg)) {
    return {
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Provider quota or rate limit exceeded. Wait a moment and click Retry.',
    };
  }
  if (/AbortError|timed?\s*out|DEADLINE_EXCEEDED|504/i.test(rawMsg)) {
    return {
      status: 504,
      code: 'GENERATION_TIMEOUT',
      message: 'Generation timed out while waiting for the 3D service. Please retry.',
    };
  }
  if (/503|UNAVAILABLE|overloaded|high demand|ECONNREFUSED|ENOTFOUND|fetch failed/i.test(rawMsg)) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Generation service unavailable right now. Please retry shortly.',
    };
  }
  return {
    status: 502,
    code: 'GENERATION_FAILED',
    message: `Generation failed: ${rawMsg.slice(0, 220)}`,
  };
}

interface GroundingSourceItem {
  title: string;
  url: string;
  snippet?: string;
}

function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>)"']+/gi) || [];
  return Array.from(new Set(matches)).slice(0, 3);
}

async function runExternalWebSearch(
  provider: 'tavily' | 'exa',
  query: string,
): Promise<{ sources: GroundingSourceItem[]; note?: string }> {
  if (provider === 'tavily') {
    if (!hasTavilyKey()) {
      return {
        sources: [],
        note: 'TAVILY_API_KEY is not configured on the server.',
      };
    }
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query: query.slice(0, 400),
        search_depth: 'basic',
        max_results: 4,
      }),
    });
    if (!resp.ok) {
      throw new Error(`Tavily search error (${resp.status})`);
    }
    const data = (await resp.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string }>;
    };
    const sources: GroundingSourceItem[] = (data.results || [])
      .filter((r) => typeof r.url === 'string' && r.url.startsWith('http'))
      .slice(0, 4)
      .map((r) => ({
        title: (r.title || r.url || 'Source').slice(0, 120),
        url: r.url!,
        snippet: (r.content || '').slice(0, 220),
      }));
    return { sources };
  }

  if (!hasExaKey()) {
    return {
      sources: [],
      note: 'EXA_API_KEY is not configured on the server.',
    };
  }
  const resp = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.EXA_API_KEY!,
    },
    body: JSON.stringify({
      query: query.slice(0, 400),
      numResults: 4,
      contents: { text: { maxCharacters: 320 } },
    }),
  });
  if (!resp.ok) {
    throw new Error(`Exa search error (${resp.status})`);
  }
  const data = (await resp.json()) as {
    results?: Array<{ title?: string; url?: string; text?: string }>;
  };
  const sources: GroundingSourceItem[] = (data.results || [])
    .filter((r) => typeof r.url === 'string' && r.url.startsWith('http'))
    .slice(0, 4)
    .map((r) => ({
      title: (r.title || r.url || 'Source').slice(0, 120),
      url: r.url!,
      snippet: (r.text || '').slice(0, 220),
    }));
  return { sources };
}

interface ChatTurnInput {
  role: 'user' | 'assistant';
  content: string;
}

interface ImageInput {
  base64: string;
  mimeType: string;
}

type ParsedImageResult =
  | { status: 'absent' }
  | { status: 'ok'; image: ImageInput }
  | { status: 'invalid_format'; message: string }
  | { status: 'too_large'; message: string };

function parseImageInputDetailed(raw: unknown, label: string): ParsedImageResult {
  if (raw === undefined || raw === null) return { status: 'absent' };
  if (typeof raw !== 'object') {
    return { status: 'invalid_format', message: `Invalid image format for ${label} view.` };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.base64 !== 'string' || typeof obj.mimeType !== 'string') {
    return { status: 'invalid_format', message: `Invalid image format for ${label} view.` };
  }
  if (!/^image\/(png|jpeg|jpg|webp)$/i.test(obj.mimeType.trim())) {
    return {
      status: 'invalid_format',
      message: `Invalid image format (${obj.mimeType}) for ${label} view. Accepted: JPG, JPEG, PNG, WebP.`,
    };
  }
  const cleanB64 = obj.base64.replace(/^data:image\/[^;]+;base64,/, '').trim();
  if (!cleanB64) {
    return { status: 'invalid_format', message: `Empty image payload for ${label} view.` };
  }
  const approxBytes = Math.floor((cleanB64.length * 3) / 4);
  if (approxBytes > MAX_SINGLE_IMAGE_BYTES) {
    return {
      status: 'too_large',
      message: `Image too large for ${label} view (${(approxBytes / (1024 * 1024)).toFixed(1)} MB). Maximum is 10 MB per image.`,
    };
  }
  return {
    status: 'ok',
    image: {
      base64: cleanB64,
      mimeType: obj.mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : obj.mimeType.toLowerCase(),
    },
  };
}

function parseImageInput(raw: unknown): ImageInput | undefined {
  const res = parseImageInputDetailed(raw, 'uploaded');
  return res.status === 'ok' ? res.image : undefined;
}

async function generateGeminiWithFallback(
  preferredModel: string,
  buildRequest: (model: string) => Promise<{ text?: string }>,
) {
  const model = ALLOWED_GEMINI_MODELS.has(preferredModel) ? preferredModel : 'gemini-4-hydrogen';
  try {
    const res = await buildRequest(model);
    return { text: res.text?.trim() || '', model };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTransient = /503|UNAVAILABLE|high demand|overloaded|429/i.test(msg);
    if (isTransient) {
      const altModel = model === 'gemini-3.1-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';
      const res = await buildRequest(altModel);
      return { text: res.text?.trim() || '', model: altModel };
    }
    throw err;
  }
}

async function generateGeminiRaw(
  preferredModel: string,
  buildRequest: (model: string) => Promise<{
    text?: string;
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{ web?: { title?: string; uri?: string } }>;
      };
    }>;
  }>,
) {
  const model = ALLOWED_GEMINI_MODELS.has(preferredModel) ? preferredModel : 'gemini-4-hydrogen';
  try {
    const res = await buildRequest(model);
    return { res, text: res.text?.trim() || '', model };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTransient = /503|UNAVAILABLE|high demand|overloaded|429/i.test(msg);
    if (isTransient) {
      const altModel = model === 'gemini-3.1-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';
      const res = await buildRequest(altModel);
      return { res, text: res.text?.trim() || '', model: altModel };
    }
    throw err;
  }
}

async function callGeminiChat(params: {
  model: string;
  systemInstruction: string;
  history: ChatTurnInput[];
  message: string;
  enableWebSearch?: boolean;
  externalSources?: GroundingSourceItem[];
  imageBase64?: string;
  imageMimeType?: string;
}) {
  if (!hasGeminiKey()) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.imageBase64 && params.imageMimeType) {
    parts.push({
      inlineData: {
        mimeType: params.imageMimeType,
        data: params.imageBase64,
      },
    });
  }

  const historyTranscript =
    params.history.length > 0
      ? params.history
          .slice(-12)
          .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.content}`)
          .join('\n')
      : '';

  const externalBlock =
    params.externalSources && params.externalSources.length > 0
      ? `\n\nLive Web Search Results:\n${params.externalSources
          .map((s, idx) => `[${idx + 1}] ${s.title} (${s.url}): ${s.snippet || ''}`)
          .join('\n')}`
      : '';

  const userPrompt = historyTranscript
    ? `Recent conversation:\n${historyTranscript}\n\nUser: ${params.message}${externalBlock}`
    : `${params.message}${externalBlock}`;

  parts.push({ text: userPrompt });

  const urls = extractUrlsFromText(params.message);
  const useGoogleTools = Boolean(
    params.enableWebSearch && (!params.externalSources || params.externalSources.length === 0),
  );
  const tools = useGoogleTools
    ? [...[{ googleSearch: {} }], ...(urls.length > 0 ? [{ urlContext: {} }] : [])]
    : undefined;

  let result;
  try {
    result = await generateGeminiRaw(params.model, (targetModel) =>
      ai.models.generateContent({
        model: targetModel,
        contents: { parts },
        config: {
          systemInstruction: params.systemInstruction,
          ...(tools ? { tools } : {}),
        },
      }),
    );
  } catch (searchErr) {
    if (!tools) throw searchErr;
    // Retry cleanly with googleSearch only, or plain generation if unsupported
    try {
      result = await generateGeminiRaw(params.model, (targetModel) =>
        ai.models.generateContent({
          model: targetModel,
          contents: { parts },
          config: {
            systemInstruction: params.systemInstruction,
            tools: [{ googleSearch: {} }],
          },
        }),
      );
    } catch {
      result = await generateGeminiRaw(params.model, (targetModel) =>
        ai.models.generateContent({
          model: targetModel,
          contents: { parts },
          config: {
            systemInstruction: params.systemInstruction,
          },
        }),
      );
    }
  }

  if (!result.text) {
    throw new Error('Gemini returned an empty response.');
  }

  const rawChunks = result.res.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const geminiSources: GroundingSourceItem[] = rawChunks
    .map((c) => ({
      title: c.web?.title || '',
      url: c.web?.uri || '',
    }))
    .filter((s) => s.url.startsWith('http'))
    .slice(0, 5);

  const groundingSources =
    params.externalSources && params.externalSources.length > 0
      ? params.externalSources
      : geminiSources;

  return {
    text: result.text,
    model: result.model,
    provider: 'gemini' as const,
    groundingSources,
    browsingUsed: Boolean(params.enableWebSearch && (groundingSources.length > 0 || urls.length > 0)),
  };
}

async function callGroqChat(params: {
  model: string;
  systemInstruction: string;
  history: ChatTurnInput[];
  message: string;
  externalSources?: GroundingSourceItem[];
}) {
  if (!hasGroqKey()) {
    throw new Error('GROQ_API_KEY is not configured in environment secrets.');
  }

  const model = ALLOWED_GROQ_MODELS.has(params.model) ? params.model : 'llama-3.3-70b-versatile';
  const externalBlock =
    params.externalSources && params.externalSources.length > 0
      ? `\n\nLive Web Search Results:\n${params.externalSources
          .map((s, idx) => `[${idx + 1}] ${s.title} (${s.url}): ${s.snippet || ''}`)
          .join('\n')}`
      : '';

  const messages = [
    { role: 'system', content: params.systemInstruction },
    ...params.history.slice(-12).map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: `${params.message}${externalBlock}` },
  ];

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: 800,
      temperature: 0.7,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Groq API error (${res.status}): ${errText.slice(0, 220)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error('Groq returned an empty response.');
  }
  return {
    text,
    model,
    provider: 'groq' as const,
    groundingSources: params.externalSources || [],
    browsingUsed: Boolean(params.externalSources && params.externalSources.length > 0),
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '28mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'nexa-server', timestamp: new Date().toISOString() });
  });

  app.get('/api/ai/providers', (_req, res) => {
    res.json({
      gemini: {
        configured: hasGeminiKey(),
        models: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
        ttsSupported: hasGeminiKey(),
        visionSupported: hasGeminiKey(),
      },
      groq: {
        configured: hasGroqKey(),
        models: ['llama-3.3-70b-versatile', 'mixtral-8x7b-32768'],
        ttsSupported: false,
        visionSupported: false,
      },
      search: {
        geminiGrounding: hasGeminiKey(),
        tavilyConfigured: hasTavilyKey(),
        exaConfigured: hasExaKey(),
      },
      external3d: {
        tripoConfigured: hasTripoKey(),
        meshyConfigured: hasMeshyKey(),
        geminiVisionConfigured: hasGeminiKey(),
      },
    });
  });

  app.post('/api/ai/test', async (req, res) => {
    const provider = req.body?.provider === 'groq' ? 'groq' : 'gemini';
    const model = typeof req.body?.model === 'string' ? req.body.model : '';
    const started = Date.now();
    try {
      if (provider === 'groq') {
        const result = await callGroqChat({
          model,
          systemInstruction: 'Reply with a concise 4-word connection check.',
          history: [],
          message: 'Ping test',
        });
        return res.json({
          ok: true,
          provider: 'groq',
          model: result.model,
          latencyMs: Date.now() - started,
          sample: result.text,
        });
      }
      const result = await callGeminiChat({
        model,
        systemInstruction: 'Reply with a concise 4-word connection check.',
        history: [],
        message: 'Ping test',
      });
      return res.json({
        ok: true,
        provider: 'gemini',
        model: result.model,
        latencyMs: Date.now() - started,
        sample: result.text,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connection test failed';
      return res.status(503).json({
        ok: false,
        provider,
        latencyMs: Date.now() - started,
        error: message,
      });
    }
  });

  app.post('/api/character/analyze-image', async (req, res) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({
        code: 'API_AUTH_FAILED',
        error: 'Generation service unavailable: GEMINI_API_KEY is not configured on the server.',
      });
    }

    const frontParsed = parseImageInputDetailed(req.body?.frontImage, 'front');
    const sideParsed = parseImageInputDetailed(req.body?.sideImage, 'side');
    const backParsed = parseImageInputDetailed(req.body?.backImage, 'back');
    const bgParsed = parseImageInputDetailed(req.body?.backgroundImage, 'background');

    for (const parsed of [frontParsed, sideParsed, backParsed, bgParsed]) {
      if (parsed.status === 'invalid_format') {
        return res.status(400).json({ code: 'INVALID_IMAGE_FORMAT', error: parsed.message });
      }
      if (parsed.status === 'too_large') {
        return res.status(413).json({ code: 'IMAGE_TOO_LARGE', error: parsed.message });
      }
    }

    const frontImage = frontParsed.status === 'ok' ? frontParsed.image : undefined;
    const sideImage = sideParsed.status === 'ok' ? sideParsed.image : undefined;
    const backImage = backParsed.status === 'ok' ? backParsed.image : undefined;
    const backgroundImage = bgParsed.status === 'ok' ? bgParsed.image : undefined;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 400) : '';

    if (!frontImage && !sideImage && !backImage) {
      return res.status(400).json({
        code: 'MISSING_IMAGE',
        error: 'Please upload at least a front character reference image (JPG, PNG, or WebP).',
      });
    }

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (frontImage) {
      parts.push({ text: 'Reference View: FRONT' });
      parts.push({ inlineData: { mimeType: frontImage.mimeType, data: frontImage.base64 } });
    }
    if (sideImage) {
      parts.push({ text: 'Reference View: SIDE PROFILE' });
      parts.push({ inlineData: { mimeType: sideImage.mimeType, data: sideImage.base64 } });
    }
    if (backImage) {
      parts.push({ text: 'Reference View: BACK' });
      parts.push({ inlineData: { mimeType: backImage.mimeType, data: backImage.base64 } });
    }
    if (backgroundImage) {
      parts.push({ text: 'Optional Background Reference Image' });
      parts.push({ inlineData: { mimeType: backgroundImage.mimeType, data: backgroundImage.base64 } });
    }

    parts.push({
      text: [
        'Analyze the character reference image(s) carefully for true 3D character reconstruction.',
        'If the character is any robot, android, screen-faced mascot, drone, or compact chibi bot, set archetype="robot_companion" and choose accurate robot chassis traits (headShape, bodyShape, mouthStyle, antennaStyle, chestDesign, armStyle, legStyle, metallicDetail, eyeGlowIntensity).',
        'Extract accurate 6-digit hex colors (#RRGGBB) for skin/shell, eye LEDs, hair/pods, hairHighlightColor, outfit/chassis primaryColor, secondaryColor, accentColor, and footwearColor.',
        'Choose matching proportions (heightScale 0.85..1.20, headScale 0.90..1.25), eyeShape, surfaceFinish, and accessories.',
        'Propose dark calm studio background hex colors (primaryHex, secondaryHex, accentHex) complementing the character.',
        'List any occluded or unseen details in uncertainDetails.',
        notes ? `User styling notes: ${notes}` : '',
      ]
        .filter(Boolean)
        .join(' '),
    });

    const timeoutMs = 45000;
    try {
      const result = await Promise.race([
        generateGeminiWithFallback('gemini-4-hydrogen', (targetModel) =>
          ai.models.generateContent({
            model: targetModel,
            contents: { parts },
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  archetype: {
                    type: Type.STRING,
                    enum: [
                      'robot_companion',
                      'stylized_human',
                      'anime',
                      'chibi',
                      'futuristic',
                      'fantasy',
                      'creature',
                    ],
                  },
                  bodyType: {
                    type: Type.STRING,
                    enum: ['balanced', 'petite', 'athletic', 'chibi'],
                  },
                  heightScale: { type: Type.NUMBER },
                  headScale: { type: Type.NUMBER },
                  skinColor: { type: Type.STRING },
                  eyeColor: { type: Type.STRING },
                  eyeShape: {
                    type: Type.STRING,
                    enum: ['almond', 'round', 'large_anime', 'visor'],
                  },
                  hairColor: { type: Type.STRING },
                  hairHighlightColor: { type: Type.STRING },
                  hairStyle: {
                    type: Type.STRING,
                    enum: ['short', 'bob', 'long', 'twintails', 'ponytail', 'spiky', 'crown', 'ears_animal', 'none'],
                  },
                  outfitTop: {
                    type: Type.STRING,
                    enum: ['tunic', 'hoodie', 'jacket', 'bodysuit', 'robe', 'armor'],
                  },
                  outfitBottom: {
                    type: Type.STRING,
                    enum: ['pants', 'skirt', 'shorts', 'robe_hem'],
                  },
                  primaryColor: { type: Type.STRING },
                  secondaryColor: { type: Type.STRING },
                  accentColor: { type: Type.STRING },
                  footwearColor: { type: Type.STRING },
                  accessory: {
                    type: Type.STRING,
                    enum: ['none', 'glasses', 'headphones', 'halo', 'visor', 'horns', 'cape', 'wings', 'scarf'],
                  },
                  surfaceFinish: {
                    type: Type.STRING,
                    enum: ['matte', 'ceramic', 'metallic', 'satin'],
                  },
                  headShape: {
                    type: Type.STRING,
                    enum: ['rounded_dome', 'monitor_tv', 'capsule_pod', 'aero_visor'],
                  },
                  bodyShape: {
                    type: Type.STRING,
                    enum: ['compact_egg', 'chibi_capsule', 'armored_mini', 'pill_bot'],
                  },
                  mouthStyle: {
                    type: Type.STRING,
                    enum: ['smile_arc', 'led_bar', 'dot_cute', 'waveform', 'none'],
                  },
                  antennaStyle: {
                    type: Type.STRING,
                    enum: ['single_beacon', 'dual_ears', 'halo_fin', 'rabbit_ears', 'none'],
                  },
                  chestDesign: {
                    type: Type.STRING,
                    enum: ['reactor_ring', 'hex_core', 'heart_led', 'badge_strip', 'minimal'],
                  },
                  armStyle: {
                    type: Type.STRING,
                    enum: ['chibi_mittens', 'articulated_hands', 'paddle_fins'],
                  },
                  legStyle: {
                    type: Type.STRING,
                    enum: ['compact_boots', 'hover_thruster', 'stubby_paws'],
                  },
                  metallicDetail: { type: Type.NUMBER },
                  eyeGlowIntensity: { type: Type.NUMBER },
                  detectedSummary: { type: Type.STRING },
                  uncertainDetails: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  backgroundPrimaryHex: { type: Type.STRING },
                  backgroundSecondaryHex: { type: Type.STRING },
                  backgroundAccentHex: { type: Type.STRING },
                  atmosphereLabel: { type: Type.STRING },
                  recommendedVoiceGender: { type: Type.STRING, enum: ['female', 'male'] },
                  recommendedTone: {
                    type: Type.STRING,
                    enum: ['warm', 'friendly', 'witty', 'calm', 'energetic'],
                  },
                },
                required: [
                  'name',
                  'archetype',
                  'skinColor',
                  'eyeColor',
                  'hairColor',
                  'hairStyle',
                  'outfitTop',
                  'outfitBottom',
                  'primaryColor',
                  'secondaryColor',
                  'accentColor',
                  'detectedSummary',
                  'uncertainDetails',
                ],
              },
            },
          }),
        ),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Generation timed out after 45s')), timeoutMs),
        ),
      ]);

      if (!result.text) {
        return res.status(502).json({
          code: 'UNSUPPORTED_OUTPUT',
          error: 'Vision analysis returned an empty response.',
        });
      }
      const analysis = extractJsonObject(result.text);
      return res.json({ analysis, model: result.model, provider: 'gemini_parametric' });
    } catch (error) {
      const classified = classifyProviderError(error);
      console.error('[image-to-3d/analyze-image]', classified.code, classified.message);
      return res.status(classified.status).json({
        code: classified.code,
        error: classified.message,
      });
    }
  });

  // External Genuine Image-to-3D Mesh Generation (Meshy v2 / Tripo3D v3)
  app.post('/api/character/image-to-3d', async (req, res) => {
    const provider = req.body?.provider === 'tripo' ? 'tripo' : req.body?.provider === 'meshy' ? 'meshy' : null;
    if (!provider) {
      return res.status(400).json({
        code: 'INVALID_PROVIDER',
        error: 'Specify external 3D provider "meshy" or "tripo".',
      });
    }

    if (provider === 'meshy' && !hasMeshyKey()) {
      return res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error: 'Generation service unavailable: MESHY_API_KEY is not configured on the server.',
      });
    }
    if (provider === 'tripo' && !hasTripoKey()) {
      return res.status(503).json({
        code: 'PROVIDER_NOT_CONFIGURED',
        error: 'Generation service unavailable: TRIPO_API_KEY is not configured on the server.',
      });
    }

    const frontParsed = parseImageInputDetailed(req.body?.frontImage, 'front');
    if (frontParsed.status === 'invalid_format') {
      return res.status(400).json({ code: 'INVALID_IMAGE_FORMAT', error: frontParsed.message });
    }
    if (frontParsed.status === 'too_large') {
      return res.status(413).json({ code: 'IMAGE_TOO_LARGE', error: frontParsed.message });
    }
    if (frontParsed.status !== 'ok') {
      return res.status(400).json({
        code: 'MISSING_IMAGE',
        error: 'Please upload a Front image (JPG, PNG, or WebP) before starting 3D mesh generation.',
      });
    }

    const { base64, mimeType } = frontParsed.image;
    const enablePbr = req.body?.enablePbr !== false;
    const ctrl = new AbortController();
    const jobId = `job-${crypto.randomUUID()}`;

    try {
      let remoteTaskId = '';

      if (provider === 'meshy') {
        const dataUri = `data:${mimeType};base64,${base64}`;
        const meshyRes = await fetch('https://api.meshy.ai/openapi/v2/image-to-3d', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.MESHY_API_KEY}`,
          },
          body: JSON.stringify({
            image_url: dataUri,
            should_texture: true,
            enable_pbr: enablePbr,
            target_formats: ['glb'],
          }),
          signal: ctrl.signal,
        });

        const rawText = await meshyRes.text();
        if (!meshyRes.ok) {
          throw new Error(`Meshy API (${meshyRes.status}): ${redactSecrets(rawText.slice(0, 200))}`);
        }
        const parsed = JSON.parse(rawText) as { result?: string; id?: string };
        remoteTaskId = String(parsed.result || parsed.id || '');
        if (!remoteTaskId) {
          throw new Error('Meshy API did not return a task ID.');
        }
      } else {
        const imageBytes = Buffer.from(base64, 'base64');
        const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
        const form = new FormData();
        form.append('file', new Blob([imageBytes], { type: mimeType }), `character.${ext}`);

        const uploadRes = await fetch('https://openapi.tripo3d.ai/v3/files', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.TRIPO_API_KEY}`,
          },
          body: form,
          signal: ctrl.signal,
        });
        const uploadText = await uploadRes.text();
        if (!uploadRes.ok) {
          throw new Error(`Tripo file upload (${uploadRes.status}): ${redactSecrets(uploadText.slice(0, 200))}`);
        }
        const uploadJson = JSON.parse(uploadText) as { data?: { file_token?: string } };
        const fileToken = uploadJson.data?.file_token;
        if (!fileToken) {
          throw new Error('Tripo upload succeeded but returned no file_token.');
        }

        const taskRes = await fetch('https://openapi.tripo3d.ai/v3/generation/image-to-model', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.TRIPO_API_KEY}`,
          },
          body: JSON.stringify({
            input: fileToken,
          }),
          signal: ctrl.signal,
        });
        const taskText = await taskRes.text();
        if (!taskRes.ok) {
          throw new Error(`Tripo task creation (${taskRes.status}): ${redactSecrets(taskText.slice(0, 200))}`);
        }
        const taskJson = JSON.parse(taskText) as { data?: { task_id?: string } };
        remoteTaskId = String(taskJson.data?.task_id || '');
        if (!remoteTaskId) {
          throw new Error('Tripo API did not return a task_id.');
        }
      }

      const job: ImageTo3DJobRecord = {
        jobId,
        provider,
        remoteTaskId,
        status: 'queued',
        progress: 12,
        stageLabel: `Submitted to ${provider === 'meshy' ? 'Meshy' : 'Tripo3D'} queue`,
        cancelled: false,
        createdAt: Date.now(),
        abortController: ctrl,
      };
      imageTo3DJobs.set(jobId, job);

      return res.status(202).json({
        job: {
          jobId: job.jobId,
          provider: job.provider,
          status: job.status,
          progress: job.progress,
          stageLabel: job.stageLabel,
        },
      });
    } catch (error) {
      const classified = classifyProviderError(error);
      console.error(`[image-to-3d/${provider}]`, classified.code, classified.message);
      return res.status(classified.status).json({
        code: classified.code,
        error: classified.message,
      });
    }
  });

  app.get('/api/character/image-to-3d/jobs/:jobId', async (req, res) => {
    const job = imageTo3DJobs.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ code: 'JOB_NOT_FOUND', error: 'Generation job was not found.' });
    }

    if (job.cancelled || job.status === 'cancelled') {
      return res.json({
        job: {
          jobId: job.jobId,
          provider: job.provider,
          status: 'cancelled',
          progress: job.progress,
          stageLabel: 'Cancelled by user',
        },
      });
    }

    if (job.status === 'completed' || job.status === 'failed') {
      return res.json({
        job: {
          jobId: job.jobId,
          provider: job.provider,
          status: job.status,
          progress: job.progress,
          stageLabel: job.stageLabel,
          modelId: job.modelId,
          modelUrl: job.modelUrl,
          fileSizeBytes: job.fileSizeBytes,
          error: job.error,
          errorCode: job.errorCode,
        },
      });
    }

    if (Date.now() - job.createdAt > 180000) {
      job.status = 'failed';
      job.errorCode = 'GENERATION_TIMEOUT';
      job.error = 'Generation timed out after 3 minutes.';
      return res.status(504).json({
        code: job.errorCode,
        error: job.error,
        job: {
          jobId: job.jobId,
          provider: job.provider,
          status: 'failed',
          progress: job.progress,
          stageLabel: 'Timed out',
          error: job.error,
          errorCode: job.errorCode,
        },
      });
    }

    try {
      let downloadUrl = '';

      if (job.provider === 'meshy') {
        const pollRes = await fetch(`https://api.meshy.ai/openapi/v2/image-to-3d/${encodeURIComponent(job.remoteTaskId)}`, {
          headers: { Authorization: `Bearer ${process.env.MESHY_API_KEY}` },
          signal: job.abortController?.signal,
        });
        const pollText = await pollRes.text();
        if (!pollRes.ok) {
          throw new Error(`Meshy status poll (${pollRes.status}): ${redactSecrets(pollText.slice(0, 180))}`);
        }
        const data = JSON.parse(pollText) as {
          status?: string;
          progress?: number;
          model_glb?: string;
          model_urls?: { glb?: string };
          task_error?: { message?: string };
        };
        const st = String(data.status || '').toUpperCase();
        job.progress = typeof data.progress === 'number' ? Math.max(job.progress, Math.min(92, data.progress)) : job.progress;

        if (st === 'FAILED' || st === 'EXPIRED' || st === 'CANCELED') {
          job.status = 'failed';
          job.errorCode = 'GENERATION_FAILED';
          job.error = data.task_error?.message || `Meshy generation ended with status ${st}.`;
          return res.status(502).json({ code: job.errorCode, error: job.error, job });
        }
        if (st === 'SUCCEEDED') {
          downloadUrl = data.model_urls?.glb || data.model_glb || '';
        } else {
          job.status = 'processing';
          job.stageLabel = `Meshy generating 3D geometry (${job.progress}%)`;
        }
      } else {
        const pollRes = await fetch(`https://openapi.tripo3d.ai/v3/tasks/${encodeURIComponent(job.remoteTaskId)}`, {
          headers: { Authorization: `Bearer ${process.env.TRIPO_API_KEY}` },
          signal: job.abortController?.signal,
        });
        const pollText = await pollRes.text();
        if (!pollRes.ok) {
          throw new Error(`Tripo status poll (${pollRes.status}): ${redactSecrets(pollText.slice(0, 180))}`);
        }
        const parsed = JSON.parse(pollText) as {
          data?: {
            status?: string;
            progress?: number;
            output?: { model_url?: string; pbr_model?: string; model?: string };
          };
        };
        const st = String(parsed.data?.status || '').toLowerCase();
        const pct = parsed.data?.progress;
        if (typeof pct === 'number') {
          job.progress = Math.max(job.progress, Math.min(92, pct));
        }

        if (st === 'failed' || st === 'cancelled' || st === 'banned' || st === 'expired') {
          job.status = 'failed';
          job.errorCode = 'GENERATION_FAILED';
          job.error = `Tripo generation failed (${st}).`;
          return res.status(502).json({ code: job.errorCode, error: job.error, job });
        }
        if (st === 'success') {
          downloadUrl =
            parsed.data?.output?.model_url ||
            parsed.data?.output?.pbr_model ||
            parsed.data?.output?.model ||
            '';
        } else {
          job.status = 'processing';
          job.stageLabel = `Tripo3D reconstructing 3D mesh (${job.progress}%)`;
        }
      }

      if (job.cancelled) {
        job.status = 'cancelled';
        return res.json({ job: { jobId: job.jobId, provider: job.provider, status: 'cancelled', progress: job.progress, stageLabel: 'Cancelled' } });
      }

      if (downloadUrl) {
        if (!isAllowedModelDownloadUrl(downloadUrl)) {
          job.status = 'failed';
          job.errorCode = 'MODEL_DOWNLOAD_FAILED';
          job.error = 'Model download failed: untrusted external model host.';
          return res.status(502).json({ code: job.errorCode, error: job.error, job });
        }

        job.status = 'downloading';
        job.progress = 94;
        job.stageLabel = 'Downloading & validating .GLB asset';

        const dlRes = await fetch(downloadUrl, { signal: job.abortController?.signal });
        if (!dlRes.ok) {
          job.status = 'failed';
          job.errorCode = 'MODEL_DOWNLOAD_FAILED';
          job.error = `Model download failed (${dlRes.status}).`;
          return res.status(502).json({ code: job.errorCode, error: job.error, job });
        }

        const arrBuf = await dlRes.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (buf.length > MAX_GLB_BYTES) {
          job.status = 'failed';
          job.errorCode = 'MODEL_DOWNLOAD_FAILED';
          job.error = 'Downloaded model exceeds 32 MB size limit.';
          return res.status(413).json({ code: job.errorCode, error: job.error, job });
        }
        if (!isValidGlbMagic(buf)) {
          job.status = 'failed';
          job.errorCode = 'UNSUPPORTED_OUTPUT';
          job.error = 'Unsupported 3D output: downloaded file is not a valid binary .GLB.';
          return res.status(502).json({ code: job.errorCode, error: job.error, job });
        }

        await fs.mkdir(MODELS_DIR, { recursive: true });
        const modelId = `mdl-${crypto.randomUUID()}`;
        const filePath = path.resolve(MODELS_DIR, `${modelId}.glb`);
        if (!filePath.startsWith(MODELS_DIR + path.sep)) {
          return res.status(403).json({ code: 'INVALID_PATH', error: 'Invalid model path.' });
        }
        await fs.writeFile(filePath, buf);

        job.status = 'completed';
        job.progress = 100;
        job.stageLabel = '3D model ready';
        job.modelId = modelId;
        job.modelUrl = `/api/models/${modelId}`;
        job.fileSizeBytes = buf.length;
      }

      return res.json({
        job: {
          jobId: job.jobId,
          provider: job.provider,
          status: job.status,
          progress: job.progress,
          stageLabel: job.stageLabel,
          modelId: job.modelId,
          modelUrl: job.modelUrl,
          fileSizeBytes: job.fileSizeBytes,
        },
      });
    } catch (error) {
      if (job.cancelled) {
        job.status = 'cancelled';
        return res.json({ job: { jobId: job.jobId, provider: job.provider, status: 'cancelled', progress: job.progress, stageLabel: 'Cancelled' } });
      }
      const classified = classifyProviderError(error);
      job.status = 'failed';
      job.errorCode = classified.code;
      job.error = classified.message;
      console.error(`[image-to-3d/poll/${job.provider}]`, classified.code, classified.message);
      return res.status(classified.status).json({
        code: classified.code,
        error: classified.message,
      });
    }
  });

  app.post('/api/character/image-to-3d/jobs/:jobId/cancel', (req, res) => {
    const job = imageTo3DJobs.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ ok: false, error: 'Job not found.' });
    }
    job.cancelled = true;
    job.status = 'cancelled';
    job.stageLabel = 'Cancelled by user';
    job.abortController?.abort();
    return res.json({ ok: true, jobId: job.jobId, status: 'cancelled' });
  });

  // Persistent Local .GLB Model Storage & Retrieval
  app.post('/api/models', async (req, res) => {
    const rawB64 = typeof req.body?.base64 === 'string' ? req.body.base64.trim() : '';
    if (!rawB64) {
      return res.status(400).json({ code: 'INVALID_MODEL', error: 'Missing GLB binary payload.' });
    }
    const cleanB64 = rawB64.replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length < 12) {
      return res.status(400).json({ code: 'UNSUPPORTED_OUTPUT', error: 'Unsupported 3D output: file is empty or corrupt.' });
    }
    if (buf.length > MAX_GLB_BYTES) {
      return res.status(413).json({ code: 'MODEL_TOO_LARGE', error: 'Model exceeds 32 MB persistence limit.' });
    }
    if (!isValidGlbMagic(buf)) {
      return res.status(400).json({
        code: 'UNSUPPORTED_OUTPUT',
        error: 'Unsupported 3D output: only valid binary .GLB files can be persisted.',
      });
    }

    try {
      await fs.mkdir(MODELS_DIR, { recursive: true });
      const modelId = `mdl-${crypto.randomUUID()}`;
      const target = path.resolve(MODELS_DIR, `${modelId}.glb`);
      if (!target.startsWith(MODELS_DIR + path.sep)) {
        return res.status(403).json({ error: 'Invalid storage path.' });
      }
      await fs.writeFile(target, buf);
      return res.status(201).json({
        ok: true,
        modelId,
        modelUrl: `/api/models/${modelId}`,
        fileSizeBytes: buf.length,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to store 3D model';
      return res.status(500).json({ error: msg });
    }
  });

  app.get('/api/models/:modelId', async (req, res) => {
    const rawId = String(req.params.modelId || '').replace(/\.glb$/i, '');
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(rawId)) {
      return res.status(400).json({ code: 'INVALID_MODEL_ID', error: 'Invalid model ID.' });
    }
    const target = path.resolve(MODELS_DIR, `${rawId}.glb`);
    if (!target.startsWith(MODELS_DIR + path.sep)) {
      return res.status(403).json({ error: 'Invalid model path.' });
    }
    try {
      const data = await fs.readFile(target);
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.send(data);
    } catch {
      return res.status(404).json({ code: 'MODEL_NOT_FOUND', error: 'Saved 3D model file was not found.' });
    }
  });

  app.post('/api/character/match-background', async (req, res) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured for background image palette extraction.',
      });
    }

    const bgImage = parseImageInput(req.body?.backgroundImage);
    if (!bgImage) {
      return res.status(400).json({ error: 'Valid background image payload is required.' });
    }

    try {
      const result = await generateGeminiWithFallback('gemini-4-hydrogen', (targetModel) =>
        ai.models.generateContent({
          model: targetModel,
          contents: {
            parts: [
              { inlineData: { mimeType: bgImage.mimeType, data: bgImage.base64 } },
              {
                text: 'Extract a calm, cohesive 3D studio lighting & atmosphere palette from this background reference image. Return deep muted primaryHex, secondaryHex, warm/cool accentLightHex, and a short 2-3 word atmosphereLabel.',
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                primaryHex: { type: Type.STRING },
                secondaryHex: { type: Type.STRING },
                accentLightHex: { type: Type.STRING },
                atmosphereLabel: { type: Type.STRING },
              },
              required: ['primaryHex', 'secondaryHex', 'accentLightHex', 'atmosphereLabel'],
            },
          },
        }),
      );

      const parsed = JSON.parse(result.text);
      return res.json({ background: parsed, model: result.model });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Background analysis failed';
      return res.status(503).json({ error: msg });
    }
  });

  app.post('/api/ai/chat', async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }

    const primaryProvider = req.body?.primaryProvider === 'groq' ? 'groq' : 'gemini';
    const autoFallback = Boolean(req.body?.autoFallback);
    const enableWebSearch = Boolean(req.body?.enableWebSearch);
    const searchProvider =
      req.body?.searchProvider === 'tavily' || req.body?.searchProvider === 'exa'
        ? (req.body.searchProvider as 'tavily' | 'exa')
        : 'gemini_grounding';
    const geminiModel =
      typeof req.body?.geminiModel === 'string' ? req.body.geminiModel : 'gemini-4-hydrogen';
    const groqModel =
      typeof req.body?.groqModel === 'string' ? req.body.groqModel : 'llama-3.3-70b-versatile';
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string'
        ? req.body.systemInstruction
        : 'You are a helpful 3D desktop companion.';
    const history = Array.isArray(req.body?.history)
      ? (req.body.history as ChatTurnInput[]).filter(
          (item) =>
            item &&
            (item.role === 'user' || item.role === 'assistant') &&
            typeof item.content === 'string',
        )
      : [];

    let externalSources: GroundingSourceItem[] | undefined;
    let browsingNote: string | undefined;

    if (enableWebSearch && (searchProvider === 'tavily' || searchProvider === 'exa')) {
      try {
        const searchRes = await runExternalWebSearch(searchProvider, message);
        if (searchRes.sources.length > 0) {
          externalSources = searchRes.sources;
        } else if (searchRes.note) {
          browsingNote = searchRes.note;
        }
      } catch (err) {
        browsingNote = err instanceof Error ? err.message : 'External search provider unavailable.';
      }
    }

    try {
      const result =
        primaryProvider === 'groq'
          ? await callGroqChat({
              model: groqModel,
              systemInstruction,
              history,
              message,
              externalSources,
            })
          : await callGeminiChat({
              model: geminiModel,
              systemInstruction,
              history,
              message,
              enableWebSearch,
              externalSources,
            });
      return res.json({ ...result, fallbackUsed: false, browsingNote });
    } catch (primaryErr) {
      const primaryMsg = primaryErr instanceof Error ? primaryErr.message : 'Primary provider failed';

      if (autoFallback) {
        try {
          const secondaryResult =
            primaryProvider === 'gemini'
              ? await callGroqChat({
                  model: groqModel,
                  systemInstruction,
                  history,
                  message,
                  externalSources,
                })
              : await callGeminiChat({
                  model: geminiModel,
                  systemInstruction,
                  history,
                  message,
                  enableWebSearch,
                  externalSources,
                });
          return res.json({
            ...secondaryResult,
            fallbackUsed: true,
            primaryError: primaryMsg,
            browsingNote,
          });
        } catch (fallbackErr) {
          const fallbackMsg =
            fallbackErr instanceof Error ? fallbackErr.message : 'Fallback provider failed';
          return res.status(503).json({
            error: `Primary (${primaryProvider}) failed: ${primaryMsg}. Fallback failed: ${fallbackMsg}`,
          });
        }
      }

      return res.status(503).json({ error: primaryMsg });
    }
  });

  app.post('/api/ai/tts', async (req, res) => {
    if (!hasGeminiKey()) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Falling back to browser speech synthesis.',
      });
    }

    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText) {
      return res.status(400).json({ error: 'Text is required for speech synthesis.' });
    }

    const voiceName = ALLOWED_VOICES.has(req.body?.voiceName) ? req.body.voiceName : 'Kore';
    const style =
      typeof req.body?.style === 'string' && req.body.style.trim()
        ? req.body.style.trim().slice(0, 120)
        : 'Warm, natural desktop companion';

    try {
      const ttsResponse = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: rawText.slice(0, 1200),
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio =
        ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({ error: 'Gemini TTS returned no audio payload.' });
      }
      return res.json({ audioBase64: base64Audio, mimeType: 'audio/wav', voiceName });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Gemini TTS request failed';
      return res.status(503).json({ error: msg });
    }
  });

  app.get('/api/state', async (_req, res) => {
    try {
      const resolved = path.resolve(DATA_DIR, 'nexa-state.json');
      if (!resolved.startsWith(DATA_DIR + path.sep)) {
        return res.status(403).json({ error: 'Invalid path.' });
      }
      const raw = await fs.readFile(resolved, 'utf8');
      return res.json({ state: JSON.parse(raw) });
    } catch {
      return res.json({ state: null });
    }
  });

  app.post('/api/state', async (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || !req.body.state) {
        return res.status(400).json({ error: 'Missing state payload.' });
      }
      await fs.mkdir(DATA_DIR, { recursive: true });
      const resolved = path.resolve(DATA_DIR, 'nexa-state.json');
      if (!resolved.startsWith(DATA_DIR + path.sep)) {
        return res.status(403).json({ error: 'Invalid path.' });
      }
      await fs.writeFile(STATE_FILE, JSON.stringify(req.body.state, null, 2), 'utf8');
      return res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to save state';
      return res.status(500).json({ error: msg });
    }
  });

  // Offline Command & Windows Desktop Agent Bridge
  app.get('/api/offline/bridge-status', async (_req, res) => {
    const status = await probeWindowsAgentStatus();
    return res.json(status);
  });

  app.post('/api/offline/test-connection', async (_req, res) => {
    const status = await probeWindowsAgentStatus();
    return res.json(status);
  });

  app.post('/api/offline/stop', async (_req, res) => {
    serverAutomationStopped = true;
    try {
      const headers = await getAgentHeaders();
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1100);
      await fetch(`${WINDOWS_AGENT_URL}/stop`, { method: 'POST', headers, signal: ctrl.signal });
      clearTimeout(t);
    } catch {
      // Server latch still active even when Python agent is offline
    }
    const status = await probeWindowsAgentStatus();
    return res.json({
      ...status,
      automationStopped: true,
      reply: 'Emergency Stop active. All Windows OS and local workspace automation is paused until resumed.',
    });
  });

  app.post('/api/offline/resume', async (_req, res) => {
    serverAutomationStopped = false;
    try {
      const headers = await getAgentHeaders();
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1100);
      await fetch(`${WINDOWS_AGENT_URL}/resume`, { method: 'POST', headers, signal: ctrl.signal });
      clearTimeout(t);
    } catch {
      // Ignore if Windows agent is offline
    }
    const status = await probeWindowsAgentStatus();
    return res.json({
      ...status,
      automationStopped: false,
      reply: 'Automation resumed. Permitted desktop and workspace commands are active.',
    });
  });

  app.post('/api/offline/command', async (req, res) => {
    const action = typeof req.body?.action === 'string' ? req.body.action : '';
    const args = (req.body?.args && typeof req.body.args === 'object' ? req.body.args : {}) as Record<
      string,
      string
    >;
    const permissions =
      req.body?.permissions && typeof req.body.permissions === 'object'
        ? (req.body.permissions as Record<string, boolean>)
        : {};

    const ALLOWED_ACTIONS = new Set([
      'tell_time',
      'battery_status',
      'system_info',
      'list_files',
      'search_files',
      'create_folder',
      'create_file',
      'delete_file',
      'open_document',
      'file_metadata',
      'rename_file',
      'copy_file',
      'move_file',
      'help',
      'stop_automation',
      'resume_automation',
      'open_explorer',
      'open_downloads',
      'open_documents',
      'open_desktop',
      'open_folder',
      'launch_app',
      'close_app',
      'volume_up',
      'volume_down',
      'mute_audio',
      'unmute_audio',
      'media_play_pause',
      'media_next',
      'media_prev',
      'lock_pc',
      'take_screenshot',
      'active_window',
      'manage_window',
      'input_automation',
      'run_workflow',
    ]);

    if (!ALLOWED_ACTIONS.has(action)) {
      return res.status(400).json({ ok: false, reply: `Action "${action}" is not in the allowlist.` });
    }

    if (action === 'stop_automation') {
      serverAutomationStopped = true;
      try {
        const headers = await getAgentHeaders();
        await fetch(`${WINDOWS_AGENT_URL}/stop`, { method: 'POST', headers });
      } catch {
        // Latch still engaged locally
      }
      return res.json({
        ok: true,
        stopped: true,
        reply: 'Emergency Stop engaged. Automation paused until you say "Resume automation" or toggle Resume in Settings.',
      });
    }

    if (action === 'resume_automation') {
      serverAutomationStopped = false;
      try {
        const headers = await getAgentHeaders();
        await fetch(`${WINDOWS_AGENT_URL}/resume`, { method: 'POST', headers });
      } catch {
        // Ignore if Python agent offline
      }
      return res.json({
        ok: true,
        stopped: false,
        reply: 'Automation resumed.',
      });
    }

    if (serverAutomationStopped && action !== 'help' && action !== 'tell_time') {
      return res.status(423).json({
        ok: false,
        stopped: true,
        reply: 'Automation is currently stopped by Emergency Stop. Click Resume Automation or say "Resume automation" first.',
      });
    }

    const PERMISSION_MAP: Record<string, string> = {
      open_explorer: 'appsControl',
      open_downloads: 'appsControl',
      open_documents: 'appsControl',
      open_desktop: 'appsControl',
      open_folder: 'appsControl',
      launch_app: 'appsControl',
      close_app: 'appsControl',
      run_workflow: 'appsControl',
      list_files: 'fileReadSearch',
      search_files: 'fileReadSearch',
      file_metadata: 'fileReadSearch',
      open_document: 'fileReadSearch',
      create_folder: 'fileModify',
      create_file: 'fileModify',
      rename_file: 'fileModify',
      copy_file: 'fileModify',
      move_file: 'fileModify',
      delete_file: 'fileDelete',
      volume_up: 'mediaVolume',
      volume_down: 'mediaVolume',
      mute_audio: 'mediaVolume',
      unmute_audio: 'mediaVolume',
      media_play_pause: 'mediaVolume',
      media_next: 'mediaVolume',
      media_prev: 'mediaVolume',
      battery_status: 'systemInfoLock',
      system_info: 'systemInfoLock',
      lock_pc: 'systemInfoLock',
      take_screenshot: 'screenshots',
      active_window: 'windowAutomation',
      manage_window: 'windowAutomation',
      input_automation: 'inputAutomation',
    };

    const requiredPerm = PERMISSION_MAP[action];
    if (requiredPerm && permissions[requiredPerm] === false) {
      return res.status(403).json({
        ok: false,
        permissionDenied: true,
        reply: `Permission "${requiredPerm}" is disabled in Settings -> Desktop Access.`,
      });
    }

    // 1. Cross-platform local actions executed directly without internet
    if (action === 'help') {
      return res.json({
        ok: true,
        reply:
          'Offline commands: "Tell time", "System info", "Battery status", "List files", "Search files <name>", "Create folder <name>", "Create file <name>", "File info <name>", "Delete <name>", "Rename <old> to <new>", "Copy <src> to <dst>", "Open File Explorer", "Launch Notepad", "Close Notepad", "Volume Up", "Active Window", "Take Screenshot", "Stop Automation".',
      });
    }

    if (action === 'tell_time') {
      const now = new Date();
      return res.json({
        ok: true,
        reply: `Local system time is ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} on ${now.toLocaleDateString()}.`,
      });
    }

    if (action === 'battery_status' || action === 'system_info') {
      const freeMb = Math.round(os.freemem() / (1024 * 1024));
      const totalMb = Math.round(os.totalmem() / (1024 * 1024));
      const uptimeMins = Math.round(os.uptime() / 60);
      try {
        const headers = await getAgentHeaders();
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 1100);
        const agentRes = await fetch(`${WINDOWS_AGENT_URL}/execute`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ requestId: crypto.randomUUID(), action, args, permissions }),
          signal: ctrl.signal,
        });
        clearTimeout(t);
        if (agentRes.ok) {
          const agentData = (await agentRes.json()) as { ok?: boolean; reply?: string };
          if (agentData.reply) return res.json(agentData);
        }
      } catch {
        // Fallback to local Node host metrics
      }
      return res.json({
        ok: true,
        reply: `Host OS (${os.platform()} ${os.arch()}, ${os.cpus().length} cores): ${freeMb} MB free / ${totalMb} MB RAM, uptime ${uptimeMins} min. Connect the Python Windows agent on Windows 10/11 for full hardware & battery telemetry.`,
      });
    }

    if (
      action === 'list_files' ||
      action === 'search_files' ||
      action === 'create_folder' ||
      action === 'create_file' ||
      action === 'delete_file' ||
      action === 'file_metadata' ||
      action === 'rename_file' ||
      action === 'copy_file' ||
      action === 'move_file'
    ) {
      await fs.mkdir(WORKSPACE_FILES_DIR, { recursive: true });

      const resolveSafeWorkspacePath = (rawRel: string): string | null => {
        const cleaned = rawRel.replace(/^[/\\]+/, '').trim();
        if (!cleaned || cleaned.includes('..') || !/^[a-zA-Z0-9._/ -]+$/.test(cleaned)) {
          return null;
        }
        const resolved = path.resolve(WORKSPACE_FILES_DIR, cleaned);
        if (!resolved.startsWith(WORKSPACE_FILES_DIR + path.sep)) {
          return null;
        }
        return resolved;
      };

      if (action === 'create_folder') {
        const target = resolveSafeWorkspacePath(String(args.name || ''));
        if (!target) {
          return res.status(400).json({ ok: false, reply: 'Provide a valid alphanumeric folder name inside workspace-files.' });
        }
        await fs.mkdir(target, { recursive: true });
        return res.json({
          ok: true,
          reply: `Created folder "${args.name}" inside permitted workspace-files directory.`,
        });
      }

      if (action === 'create_file') {
        const target = resolveSafeWorkspacePath(String(args.name || ''));
        if (!target) {
          return res.status(400).json({ ok: false, reply: 'Provide a valid file name inside workspace-files.' });
        }
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, String(args.content ?? ''), 'utf8');
        return res.json({
          ok: true,
          reply: `Created file "${args.name}" inside permitted workspace-files directory.`,
        });
      }

      if (action === 'delete_file') {
        const target = resolveSafeWorkspacePath(String(args.target || args.name || ''));
        if (!target) {
          return res.status(400).json({ ok: false, reply: 'Provide a valid file or folder name inside workspace-files.' });
        }
        try {
          await fs.access(target);
        } catch {
          return res.status(404).json({ ok: false, reply: `"${args.target || args.name}" was not found in workspace-files.` });
        }
        await fs.rm(target, { recursive: true, force: false });
        return res.json({
          ok: true,
          reply: `Deleted "${args.target || args.name}" from workspace-files.`,
        });
      }

      if (action === 'file_metadata') {
        const target = resolveSafeWorkspacePath(String(args.target || args.name || ''));
        if (!target) {
          return res.status(400).json({ ok: false, reply: 'Provide a valid path inside workspace-files.' });
        }
        try {
          const stat = await fs.stat(target);
          return res.json({
            ok: true,
            reply: `${args.target || args.name}: ${stat.isDirectory() ? 'Directory' : `File (${stat.size} bytes)`}, modified ${stat.mtime.toISOString()}.`,
          });
        } catch {
          return res.status(404).json({ ok: false, reply: `"${args.target || args.name}" was not found in workspace-files.` });
        }
      }

      if (action === 'rename_file' || action === 'copy_file' || action === 'move_file') {
        const src = resolveSafeWorkspacePath(String(args.source || ''));
        const dst = resolveSafeWorkspacePath(String(args.target || ''));
        if (!src || !dst) {
          return res.status(400).json({
            ok: false,
            reply: 'Source and target names must be valid relative paths inside workspace-files.',
          });
        }
        try {
          await fs.access(src);
        } catch {
          return res.status(404).json({
            ok: false,
            reply: `Source "${args.source}" was not found inside workspace-files.`,
          });
        }
        await fs.mkdir(path.dirname(dst), { recursive: true });
        if (action === 'copy_file') {
          await fs.cp(src, dst, { recursive: true, force: true });
          return res.json({
            ok: true,
            reply: `Copied "${args.source}" to "${args.target}" inside workspace-files.`,
          });
        }
        await fs.rename(src, dst);
        return res.json({
          ok: true,
          reply:
            action === 'rename_file'
              ? `Renamed "${args.source}" to "${args.target}" inside workspace-files.`
              : `Moved "${args.source}" to "${args.target}" inside workspace-files.`,
        });
      }

      const entries = await fs.readdir(WORKSPACE_FILES_DIR, { withFileTypes: true });
      const query = String(args.query || '').toLowerCase();
      const matched = entries
        .filter((e) => !query || e.name.toLowerCase().includes(query))
        .map((e) => `${e.isDirectory() ? '[DIR]' : '[FILE]'} ${e.name}`);
      return res.json({
        ok: true,
        reply:
          matched.length > 0
            ? `Permitted workspace files (${matched.length}): ${matched.slice(0, 12).join(', ')}`
            : query
              ? `No files matching "${args.query}" found in workspace-files.`
              : 'workspace-files is currently empty. Say "create folder Notes" to test local folder creation.',
      });
    }

    // 2. Windows OS actions -> forward to local Python Windows Agent when running on Windows
    try {
      const headers = await getAgentHeaders();
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2500);
      const agentRes = await fetch(`${WINDOWS_AGENT_URL}/execute`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          action,
          args,
          permissions,
        }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      const agentData = (await agentRes.json()) as { ok?: boolean; reply?: string; requiresWindowsAgent?: boolean };
      return res.status(agentRes.ok ? 200 : agentRes.status === 501 ? 200 : agentRes.status).json(agentData);
    } catch {
      return res.status(200).json({
        ok: false,
        requiresWindowsAgent: true,
        reply: `Action "${action}" requires running the bundled Windows Python agent (python-agent/windows_agent.py) on Windows 10/11. This server is running on ${os.platform()}, so Windows OS commands are not simulated.`,
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  // Structured JSON error handler for body-parser errors (e.g. PayloadTooLargeError / SyntaxError)
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      return next(err);
    }
    const e = err as { type?: string; status?: number; message?: string };
    if (e?.type === 'entity.too.large' || e?.status === 413) {
      return res.status(413).json({
        code: 'IMAGE_TOO_LARGE',
        error: 'Image too large: combined upload exceeds the 28 MB server limit. Use smaller or compressed images.',
      });
    }
    if (e?.type === 'entity.parse.failed' || e?.status === 400) {
      return res.status(400).json({
        code: 'INVALID_PAYLOAD',
        error: 'Malformed JSON request payload.',
      });
    }
    return res.status(500).json({
      code: 'INTERNAL_ERROR',
      error: redactSecrets(e?.message || 'Internal server error'),
    });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NEXA server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start NEXA server:', err);
  process.exit(1);
});
