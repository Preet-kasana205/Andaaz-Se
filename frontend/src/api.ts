import type { AnalyzeResponse, HealthResponse } from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (/^(https?:|blob:|data:)/i.test(path)) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(resolveApiUrl('/health'));
  if (!res.ok) {
    throw new Error(`Health check failed (${res.status})`);
  }
  return res.json();
}

export async function runDemoPipeline(): Promise<AnalyzeResponse> {
  const res = await fetch(resolveApiUrl('/api/demo'), { method: 'POST' });
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(msg || `Demo pipeline failed (${res.status})`);
  }
  return res.json();
}

export async function analyzeCustomRecipe(params: {
  video?: File | null;
  transcriptText: string;
  recipeTitle: string;
  cookName: string;
}): Promise<AnalyzeResponse> {
  const form = new FormData();
  if (params.video) {
    form.append('video', params.video);
  }
  form.append('transcript_text', params.transcriptText);
  form.append('recipe_title', params.recipeTitle);
  form.append('cook_name', params.cookName);

  const res = await fetch(resolveApiUrl('/api/analyze'), {
    method: 'POST',
    body: form,
  });

  if (!res.ok) {
    let detail = `Analysis failed (${res.status})`;
    try {
      const err = await res.json();
      if (err?.detail) detail = String(err.detail);
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return res.json();
}

export type VoiceStyle = 'neerja' | 'swara' | 'prabhat';

export async function synthesizeStepSpeech(
  text: string,
  voiceStyle: VoiceStyle,
  signal?: AbortSignal
): Promise<{ blobUrl: string; engine: string; voiceName: string }> {
  const res = await fetch(resolveApiUrl('/api/speak'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice_style: voiceStyle }),
    signal,
  });

  if (!res.ok) {
    throw new Error(`Neural TTS failed (${res.status})`);
  }

  const blob = await res.blob();
  const engine = res.headers.get('X-Voice-Engine') || 'neural';
  const voiceName = res.headers.get('X-Voice-Name') || voiceStyle;
  return {
    blobUrl: URL.createObjectURL(blob),
    engine,
    voiceName,
  };
}
