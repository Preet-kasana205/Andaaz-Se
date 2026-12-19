import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChefHat,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Eye,
  Flame,
  Heart,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Terminal,
  Timer,
  Volume2,
  X,
} from 'lucide-react';
import type { AnalyzeResponse, AndaazPhraseMatch, Keyframe, RecipeStep } from '../types';
import { resolveApiUrl, synthesizeStepSpeech, type VoiceStyle } from '../api';
import { AgentPipelineLog } from './AgentPipelineLog';

interface SyncedRecipeViewProps {
  data: AnalyzeResponse;
  onReset: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/** Highlight matched andaaz phrases inline with warm turmeric-saffron styling. */
function HighlightedText({
  text,
  phrases,
}: {
  text: string;
  phrases: AndaazPhraseMatch[];
}) {
  if (!phrases || phrases.length === 0) return <>{text}</>;

  const targets = phrases
    .map((p) => p.matched_text)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  if (targets.length === 0) return <>{text}</>;

  const escaped = targets.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, idx) => {
        const isMatch = targets.some((t) => t.toLowerCase() === part.toLowerCase());
        if (!isMatch) return <span key={idx}>{part}</span>;
        return (
          <mark
            key={idx}
            className="rounded-md bg-turmeric-soft px-1 py-0.5 font-semibold text-turmeric-ink ring-1 ring-turmeric/30"
          >
            {part}
          </mark>
        );
      })}
    </>
  );
}

/** Independent interactive kitchen timer inside each recipe card. */
function StepTimerButton({ minutes }: { minutes: number }) {
  const initialSec = Math.max(1, minutes) * 60;
  const [remaining, setRemaining] = useState(initialSec);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const done = remaining === 0;

  return (
    <div className="inline-flex items-center gap-1 rounded-full border border-border-warm bg-white px-2.5 py-1 text-xs font-medium text-espresso">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (done) {
            setRemaining(initialSec);
            setRunning(true);
          } else {
            setRunning((r) => !r);
          }
        }}
        className="inline-flex cursor-pointer items-center gap-1.5 text-espresso hover:text-saffron"
        title={running ? 'Pause timer' : 'Start timer'}
      >
        {running ? (
          <Pause className="h-3 w-3 text-saffron" />
        ) : (
          <Timer className={`h-3 w-3 ${done ? 'text-cardamom' : 'text-saffron'}`} />
        )}
        <span className="font-mono-ts">{formatClock(remaining)}</span>
      </button>
      {(running || remaining !== initialSec) && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setRunning(false);
            setRemaining(initialSec);
          }}
          className="ml-0.5 cursor-pointer rounded-full p-0.5 text-espresso-soft hover:bg-cream hover:text-espresso"
          title="Reset timer"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

type RecipeMode = 'dadi' | 'first-timer';

const VOICE_OPTIONS: { id: VoiceStyle; label: string }[] = [
  { id: 'neerja', label: 'Neerja · Hinglish' },
  { id: 'swara', label: 'Swara · Hindi' },
  { id: 'prabhat', label: 'Prabhat · Male' },
];

/** Rank browser voices so Natural/Online/Google Indian voices always beat robotic desktop voices. */
function pickBestBrowserVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const isNaturalOrOnline = (v: SpeechSynthesisVoice) =>
    /\b(natural|online|neural)\b/i.test(v.name);
  const isGoogle = (v: SpeechSynthesisVoice) => /\bgoogle\b/i.test(v.name);
  const isIndian = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.toLowerCase();
    return lang.startsWith('en-in') || lang.startsWith('hi-in') || lang === 'hi';
  };
  const isEnglish = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().startsWith('en');

  return (
    voices.find((v) => isIndian(v) && isNaturalOrOnline(v)) ||
    voices.find((v) => isIndian(v) && isGoogle(v)) ||
    voices.find((v) => isIndian(v)) ||
    voices.find((v) => isEnglish(v) && isGoogle(v)) ||
    voices.find((v) => isEnglish(v) && isNaturalOrOnline(v)) ||
    null
  );
}

export function SyncedRecipeView({ data, onReset }: SyncedRecipeViewProps) {
  const [activeStepNum, setActiveStepNum] = useState<number>(data.steps[0]?.step_number ?? 1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [onlyAndaaz, setOnlyAndaaz] = useState(false);
  const [showTrace, setShowTrace] = useState(false);
  const [lightboxFrame, setLightboxFrame] = useState<{
    frame: Keyframe;
    label: string;
  } | null>(null);
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyle>('neerja');
  const [recipeMode, setRecipeMode] = useState<RecipeMode>('first-timer');
  const [loadingStepNum, setLoadingStepNum] = useState<number | null>(null);
  const [speakingStepNum, setSpeakingStepNum] = useState<number | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  const speechTokenRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const abortControllerRef = useRef<AbortController | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stepCardRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const stopSpeech = useCallback(() => {
    speechTokenRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (speechSupported) {
      window.speechSynthesis.cancel();
    }
    setLoadingStepNum(null);
    setSpeakingStepNum(null);
  }, [speechSupported]);

  // Warm up browser voices (for offline fallback) and clean up audio/blob URLs on unmount
  useEffect(() => {
    const cache = audioCacheRef.current;
    if (speechSupported) {
      window.speechSynthesis.getVoices();
    }
    const handleVoicesChanged = () => {
      if (speechSupported) {
        window.speechSynthesis.getVoices();
      }
    };
    if (speechSupported) {
      window.speechSynthesis.addEventListener?.('voiceschanged', handleVoicesChanged);
    }
    return () => {
      if (speechSupported) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', handleVoicesChanged);
      }
      stopSpeech();
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, [speechSupported, stopSpeech]);

  // Automatically cancel speech when switching to a different step
  useEffect(() => {
    const activeVoiceStep = speakingStepNum ?? loadingStepNum;
    if (activeVoiceStep !== null && activeVoiceStep !== activeStepNum) {
      stopSpeech();
    }
  }, [activeStepNum, speakingStepNum, loadingStepNum, stopSpeech]);

  const speakWithBrowserFallback = (step: RecipeStep, spokenText: string, token: number) => {
    if (!speechSupported) {
      if (speechTokenRef.current === token) {
        setLoadingStepNum(null);
        setSpeakingStepNum(null);
      }
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spokenText);
    const preferredVoice = pickBestBrowserVoice(window.speechSynthesis.getVoices());
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }
    utterance.lang = preferredVoice?.lang || 'en-IN';
    utterance.rate = 0.96;

    utterance.onend = () => {
      if (speechTokenRef.current === token) {
        setSpeakingStepNum(null);
      }
    };
    utterance.onerror = () => {
      if (speechTokenRef.current === token) {
        setSpeakingStepNum(null);
      }
    };

    if (speechTokenRef.current === token) {
      setLoadingStepNum(null);
      setSpeakingStepNum(step.step_number);
      window.speechSynthesis.speak(utterance);
    }
  };

  const playBlobAudio = (blobUrl: string, stepNumber: number, token: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const audio = new Audio(blobUrl);
      audioRef.current = audio;
      audio.onended = () => {
        if (speechTokenRef.current === token) {
          audioRef.current = null;
          setSpeakingStepNum(null);
        }
        resolve();
      };
      audio.onerror = () => {
        if (speechTokenRef.current === token) {
          audioRef.current = null;
        }
        reject(new Error('Audio playback failed'));
      };
      audio
        .play()
        .then(() => {
          if (speechTokenRef.current === token) {
            setLoadingStepNum(null);
            setSpeakingStepNum(stepNumber);
          }
          resolve();
        })
        .catch(reject);
    });

  const speakStep = async (step: RecipeStep) => {
    if (activeStepNum !== step.step_number) {
      setActiveStepNum(step.step_number);
      if (videoRef.current) {
        videoRef.current.currentTime = step.timestamp_sec;
      }
    }

    stopSpeech();
    const token = speechTokenRef.current;

    const quoteClause = step.dadi_quote ? `${data.meta.cook_name} says: ${step.dadi_quote}. ` : '';
    const spokenText = `Step ${step.step_number}: ${step.title}. ${quoteClause}${step.action_instruction} Wait until: ${step.visual_checkpoint.watch_for}`;
    const cacheKey = `${voiceStyle}:${step.step_number}:${spokenText}`;

    // Instant replay from local Blob cache
    const cachedUrl = audioCacheRef.current.get(cacheKey);
    if (cachedUrl) {
      try {
        await playBlobAudio(cachedUrl, step.step_number, token);
        return;
      } catch {
        audioCacheRef.current.delete(cacheKey);
        URL.revokeObjectURL(cachedUrl);
      }
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoadingStepNum(step.step_number);

    try {
      const { blobUrl } = await synthesizeStepSpeech(spokenText, voiceStyle, controller.signal);
      if (speechTokenRef.current !== token) {
        URL.revokeObjectURL(blobUrl);
        return;
      }
      abortControllerRef.current = null;
      audioCacheRef.current.set(cacheKey, blobUrl);
      await playBlobAudio(blobUrl, step.step_number, token);
    } catch (err) {
      if (controller.signal.aborted || speechTokenRef.current !== token) {
        return;
      }
      abortControllerRef.current = null;
      speakWithBrowserFallback(step, spokenText, token);
    }
  };

  const activeStep: RecipeStep | undefined = useMemo(
    () => data.steps.find((s) => s.step_number === activeStepNum) ?? data.steps[0],
    [data.steps, activeStepNum]
  );

  const activeStepIndex = useMemo(
    () => Math.max(0, data.steps.findIndex((s) => s.step_number === activeStepNum)),
    [data.steps, activeStepNum]
  );

  const activeStageFrame: Keyframe | null = useMemo(() => {
    if (!activeStep) return null;
    return (
      activeStep.visual_checkpoint.after_frame ||
      activeStep.visual_checkpoint.cue_frame ||
      activeStep.visual_checkpoint.before_frame ||
      null
    );
  }, [activeStep]);

  const filteredTranscript = useMemo(() => {
    if (!onlyAndaaz) return data.transcript;
    return data.transcript.filter((seg) => seg.is_andaaz_moment);
  }, [data.transcript, onlyAndaaz]);

  const filteredSteps = useMemo(() => {
    if (!onlyAndaaz) return data.steps;
    return data.steps.filter((s) => s.is_andaaz_moment);
  }, [data.steps, onlyAndaaz]);

  // Auto-walkthrough playback mode when viewing keyframe demo
  useEffect(() => {
    if (!isPlaying || data.meta.video_url) return;
    const id = window.setInterval(() => {
      setActiveStepNum((curr) => {
        const idx = data.steps.findIndex((s) => s.step_number === curr);
        const nextIdx = (idx + 1) % data.steps.length;
        return data.steps[nextIdx]?.step_number ?? curr;
      });
    }, 3200);
    return () => window.clearInterval(id);
  }, [isPlaying, data.meta.video_url, data.steps]);

  const jumpToStep = (stepNumber: number, scrollCard = true) => {
    setActiveStepNum(stepNumber);
    const step = data.steps.find((s) => s.step_number === stepNumber);
    if (step && videoRef.current) {
      videoRef.current.currentTime = step.timestamp_sec;
    }
    if (scrollCard) {
      window.setTimeout(() => {
        stepCardRefs.current[stepNumber]?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }, 40);
    }
  };

  const handleVideoTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime;
    const matching = [...data.steps].reverse().find((s) => s.timestamp_sec <= t + 0.5);
    if (matching && matching.step_number !== activeStepNum) {
      setActiveStepNum(matching.step_number);
    }
  };

  const totalDuration = Math.max(data.meta.duration_sec || 1, 1);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-20 pt-5 sm:px-6">
      {/* Top Recipe Summary Bar */}
      <div className="mb-5 flex flex-col gap-4 rounded-3xl border border-border-warm bg-parchment p-5 shadow-[0_10px_35px_-24px_rgba(38,24,16,0.22)] lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onReset}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border-warm bg-cream px-2.5 py-1 text-xs font-medium text-espresso-muted hover:border-saffron/40 hover:text-saffron"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              New Recipe
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-saffron-soft px-2.5 py-1 text-xs font-semibold text-saffron">
              <Sparkles className="h-3 w-3" />
              {data.meta.season}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-cardamom-soft px-2.5 py-1 text-xs font-semibold text-cardamom">
              {data.stats.andaaz_phrases_decoded} Andaaz Cues Decoded
            </span>
            {data.stats.visual_pairs_count > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-turmeric-soft px-2.5 py-1 text-xs font-semibold text-turmeric-ink">
                <Eye className="h-3 w-3" />
                {data.stats.visual_pairs_count} Before → After Pairs
              </span>
            )}
          </div>

          <h1 className="font-display text-2xl font-semibold text-espresso sm:text-3xl">
            {data.meta.title}
          </h1>
          <p className="mt-1 text-sm text-espresso-muted">
            By <span className="font-semibold text-espresso">{data.meta.cook_name}</span> ·{' '}
            {data.meta.servings} · ~{data.meta.total_time_minutes} min total
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-border-warm bg-white px-2.5 py-1.5 text-xs text-espresso-muted">
            <Volume2 className="h-3.5 w-3.5 shrink-0 text-saffron" />
            <select
              id="voice-style"
              name="voiceStyle"
              aria-label="Narration voice"
              value={voiceStyle}
              onChange={(e) => {
                stopSpeech();
                setVoiceStyle(e.target.value as VoiceStyle);
              }}
              className="cursor-pointer bg-transparent text-xs font-semibold text-espresso focus:outline-none"
            >
              {VOICE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setOnlyAndaaz((v) => !v)}
            className={`cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
              onlyAndaaz
                ? 'border-saffron bg-saffron text-white'
                : 'border-border-warm bg-cream text-espresso hover:border-saffron/40'
            }`}
          >
            {onlyAndaaz ? 'Showing Andaaz Moments Only' : 'Only Andaaz Moments'}
          </button>

          <button
            type="button"
            onClick={() => setShowTrace((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-warm bg-white px-3.5 py-2 text-xs font-semibold text-espresso hover:border-saffron/40"
          >
            <Terminal className="h-3.5 w-3.5 text-saffron" />
            <span>Agent Trace</span>
            {showTrace ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Collapsible Pipeline Trace Drawer */}
      {showTrace && (
        <div className="animate-fade-up mb-5">
          <AgentPipelineLog
            logs={data.pipeline_log}
            activeIndex={data.pipeline_log.length}
            isComplete={true}
            executionMode={data.execution_mode}
            compact={true}
          />
        </div>
      )}

      {/* Wow Factor Mode Toggle Strip */}
      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-border-warm bg-parchment/95 px-4 py-3 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Recipe viewing mode"
          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-border-warm bg-cream-deep p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={recipeMode === 'dadi'}
            onClick={() => setRecipeMode('dadi')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all duration-200 ${
              recipeMode === 'dadi'
                ? 'bg-saffron text-white shadow-xs'
                : 'text-espresso-muted hover:text-espresso'
            }`}
          >
            <Heart className="h-3.5 w-3.5" />
            <span>Dadi Mode</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={recipeMode === 'first-timer'}
            onClick={() => setRecipeMode('first-timer')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all duration-200 ${
              recipeMode === 'first-timer'
                ? 'bg-espresso text-cream shadow-xs'
                : 'text-espresso-muted hover:text-espresso'
            }`}
          >
            <ChefHat className="h-3.5 w-3.5" />
            <span>First-Timer Mode</span>
          </button>
        </div>

        <p className="text-xs leading-relaxed text-espresso-muted sm:text-right">
          {recipeMode === 'dadi' ? (
            <>
              <span className="font-semibold text-saffron">Pure instinct view:</span> Original
              Hinglish phrases, sensory notes &amp; reference frames — just how{' '}
              {data.meta.cook_name} explains it.
            </>
          ) : (
            <>
              <span className="font-semibold text-espresso">Decoded precision view:</span> Every{' '}
              <em>andaaz</em> phrase expanded into ranges, flame badges, timers &amp;{' '}
              <span className="font-medium text-cardamom">Before → After</span> checkpoints.
            </>
          )}
        </p>
      </div>

      {/* Main Side-by-Side Workspace */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* LEFT COLUMN: Sticky Synced Stage + Timestamped Transcript Timeline */}
        <aside className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
          {/* Visual Stage Player */}
          <div className="overflow-hidden rounded-3xl border border-border-strong/60 bg-espresso shadow-[0_18px_45px_-22px_rgba(38,24,16,0.45)]">
            <div className="relative aspect-video w-full bg-[#1a100b]">
              {data.meta.video_url ? (
                <video
                  ref={videoRef}
                  src={resolveApiUrl(data.meta.video_url)}
                  controls
                  onTimeUpdate={handleVideoTimeUpdate}
                  className="h-full w-full object-contain"
                />
              ) : activeStageFrame ? (
                <>
                  <img
                    src={resolveApiUrl(activeStageFrame.url)}
                    alt={activeStageFrame.stage_label}
                    className="h-full w-full cursor-pointer object-cover transition-all duration-300"
                    onClick={() =>
                      setLightboxFrame({
                        frame: activeStageFrame,
                        label: `Step ${activeStep?.step_number} · ${activeStageFrame.stage_label}`,
                      })
                    }
                  />
                  {/* Subtle Top HUD */}
                  <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent px-3.5 py-2.5 text-white">
                    <span className="font-mono-ts inline-flex items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-semibold backdrop-blur-xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-saffron" />
                      {activeStep?.timestamp_label}
                    </span>
                    <span className="rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-medium backdrop-blur-xs">
                      Step {activeStep?.step_number} / {data.steps.length}
                    </span>
                  </div>
                  {/* Expand Button */}
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxFrame({
                        frame: activeStageFrame,
                        label: `Step ${activeStep?.step_number} · ${activeStageFrame.stage_label}`,
                      })
                    }
                    className="absolute right-3 bottom-14 cursor-pointer rounded-full bg-black/55 p-2 text-white backdrop-blur-xs transition-colors hover:bg-saffron"
                    title="Inspect keyframe full size"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                  {/* Bottom Caption */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3.5 pb-3 pt-8 text-white">
                    <p className="text-xs font-semibold text-turmeric-soft">
                      {activeStageFrame.stage_label}
                    </p>
                    <p className="line-clamp-1 text-[11px] text-white/85">
                      {activeStageFrame.visual_state}
                    </p>
                  </div>
                </>
              ) : (
                <div className="flex h-full flex-col items-center justify-center px-6 text-center text-cream/80">
                  <Sparkles className="mb-2 h-6 w-6 text-turmeric" />
                  <p className="font-display text-lg">Transcript Timeline Mode</p>
                  <p className="mt-1 text-xs text-cream/65">
                    Upload a video alongside the transcript to inspect real extracted frames here.
                  </p>
                </div>
              )}
            </div>

            {/* Interactive Checkpoint Timeline Bar */}
            <div className="bg-[#21140d] px-4 py-3 text-cream">
              <div className="relative flex h-6 items-center">
                <div className="h-1.5 w-full rounded-full bg-white/15" />
                {activeStep && (
                  <div
                    className="absolute left-0 h-1.5 rounded-full bg-saffron transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(4, (activeStep.timestamp_sec / totalDuration) * 100))}%`,
                    }}
                  />
                )}
                {data.steps.map((step) => {
                  const pct = Math.min(98, Math.max(2, (step.timestamp_sec / totalDuration) * 100));
                  const isActive = step.step_number === activeStepNum;
                  return (
                    <button
                      key={step.step_number}
                      type="button"
                      onClick={() => jumpToStep(step.step_number)}
                      style={{ left: `${pct}%` }}
                      title={`Jump to Step ${step.step_number} [${step.timestamp_label}]: ${step.title}`}
                      className={`absolute -translate-x-1/2 cursor-pointer rounded-full transition-all ${
                        isActive
                          ? 'animate-pulse-ring h-4 w-4 border-2 border-white bg-turmeric'
                          : 'h-2.5 w-2.5 bg-saffron hover:scale-125 hover:bg-turmeric'
                      }`}
                    />
                  );
                })}
              </div>

              {/* Playback / Step Controls */}
              <div className="mt-2 flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const prevIdx = Math.max(0, activeStepIndex - 1);
                      jumpToStep(data.steps[prevIdx].step_number);
                    }}
                    disabled={activeStepIndex === 0}
                    className="cursor-pointer rounded-lg bg-white/10 p-1.5 text-cream hover:bg-white/20 disabled:opacity-35"
                    aria-label="Previous step"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>

                  {!data.meta.video_url && (
                    <button
                      type="button"
                      onClick={() => setIsPlaying((p) => !p)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-saffron px-3 py-1.5 font-semibold text-white hover:bg-saffron-hover"
                    >
                      {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                      <span>{isPlaying ? 'Pause Tour' : 'Play Tour'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx = Math.min(data.steps.length - 1, activeStepIndex + 1);
                      jumpToStep(data.steps[nextIdx].step_number);
                    }}
                    disabled={activeStepIndex >= data.steps.length - 1}
                    className="cursor-pointer rounded-lg bg-white/10 p-1.5 text-cream hover:bg-white/20 disabled:opacity-35"
                    aria-label="Next step"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <span className="font-mono-ts text-[11px] text-cream/75">
                  {activeStep?.timestamp_label} / {formatClock(totalDuration)}
                </span>
              </div>
            </div>
          </div>

          {/* Synced Transcript Timeline */}
          <div className="rounded-3xl border border-border-warm bg-parchment p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between px-1">
              <div>
                <h2 className="text-sm font-semibold text-espresso">Synced Transcript Timeline</h2>
                <p className="text-[11px] text-espresso-soft">
                  Click any line to jump to its visual cue ·{' '}
                  <span className="rounded bg-turmeric-soft px-1 text-turmeric-ink">highlighted</span> = andaaz phrase
                </p>
              </div>
              <span className="font-mono-ts text-[11px] text-espresso-soft">
                {filteredTranscript.length} lines
              </span>
            </div>

            <div className="warm-scroll max-h-[400px] space-y-2 overflow-y-auto pr-1">
              {filteredTranscript.map((seg) => {
                const isSelected = seg.linked_step_number === activeStepNum;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => {
                      if (seg.linked_step_number) jumpToStep(seg.linked_step_number);
                    }}
                    className={`w-full cursor-pointer rounded-2xl border px-3 py-2.5 text-left transition-all ${
                      isSelected
                        ? 'border-saffron bg-saffron-soft/65 shadow-2xs'
                        : seg.is_andaaz_moment
                          ? 'border-turmeric/35 bg-cream/70 hover:border-saffron/45'
                          : 'border-border-warm/70 bg-white/75 hover:border-border-strong'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="font-mono-ts inline-flex items-center gap-1 rounded bg-espresso/5 px-1.5 py-0.5 text-[10px] font-semibold text-espresso">
                        {seg.timestamp_label}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {seg.is_andaaz_moment && (
                          <span className="rounded-full bg-turmeric-soft px-2 py-0.5 text-[10px] font-semibold text-turmeric-ink">
                            Andaaz Cue
                          </span>
                        )}
                        {seg.linked_step_number && (
                          <span className="text-[10px] font-medium text-espresso-soft">
                            Step {seg.linked_step_number}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs font-medium leading-relaxed text-espresso">
                      <HighlightedText text={seg.text_hinglish} phrases={seg.andaaz_phrases} />
                    </p>
                    {seg.text_english && seg.text_english !== seg.text_hinglish && (
                      <p className="mt-1 text-[11px] leading-snug text-espresso-soft">
                        {seg.text_english}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* RIGHT COLUMN: Structured Visual-Cue Recipe Cards */}
        <section className="space-y-4 lg:col-span-7">
          {/* Mode-Contextual Banner */}
          {recipeMode === 'dadi' ? (
            <div className="animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-saffron/25 bg-saffron-soft/65 px-4 py-3 text-sm leading-relaxed text-espresso">
              <p>
                <span className="font-semibold text-saffron">Dadi&apos;s Way: </span>
                Original Hinglish phrases and kitchen instinct preserved verbatim. Switch when you
                want exact ranges and timers.
              </p>
              <button
                type="button"
                onClick={() => setRecipeMode('first-timer')}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-espresso px-3 py-1.5 text-xs font-semibold text-cream transition-colors hover:bg-espresso/90"
              >
                <ChefHat className="h-3.5 w-3.5" />
                <span>Decode for First-Timers</span>
              </button>
            </div>
          ) : (
            <div className="animate-fade-up rounded-2xl border border-turmeric/30 bg-turmeric-soft/55 px-4 py-3 text-sm leading-relaxed text-espresso">
              <span className="font-semibold text-turmeric-ink">Why this works for first-timers: </span>
              {data.coach_note}
            </div>
          )}

          {filteredSteps.map((step) => {
            const isActive = step.step_number === activeStepNum;
            const vc = step.visual_checkpoint;
            const hasPair = Boolean(vc.before_frame && vc.after_frame);
            const referenceFrame = vc.cue_frame || vc.after_frame || vc.before_frame;
            const intuitionNote =
              step.andaaz_phrases.length > 0
                ? step.andaaz_phrases.map((p) => p.cue_hint).join(' · ')
                : vc.watch_for;

            return (
              <article
                key={step.step_number}
                ref={(el) => {
                  stepCardRefs.current[step.step_number] = el as HTMLDivElement | null;
                }}
                onClick={() => jumpToStep(step.step_number, false)}
                className={`cursor-pointer rounded-3xl border bg-parchment p-5 transition-all duration-300 sm:p-6 ${
                  isActive
                    ? 'border-saffron shadow-[0_14px_38px_-20px_rgba(200,75,49,0.38)] ring-1 ring-saffron/25'
                    : 'border-border-warm shadow-xs hover:border-border-strong'
                }`}
              >
                {/* Step Header Row */}
                <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className={`font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-semibold transition-colors ${
                        isActive ? 'bg-saffron text-white' : 'bg-cream-deep text-espresso'
                      }`}
                    >
                      {step.step_number}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-display text-xl font-semibold leading-snug text-espresso">
                        {step.title}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono-ts inline-flex items-center gap-1 rounded-full bg-saffron-soft px-2.5 py-0.5 font-semibold text-saffron">
                          <Clock className="h-3 w-3" />
                          {step.timestamp_label}
                        </span>
                        {recipeMode === 'dadi' ? (
                          step.is_andaaz_moment && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-turmeric-soft px-2.5 py-0.5 font-semibold text-turmeric-ink">
                              <Heart className="h-3 w-3" />
                              By Andaaz
                            </span>
                          )
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1 rounded-full border border-saffron/20 bg-cream-deep px-2.5 py-0.5 font-semibold text-espresso">
                              <Flame className="h-3 w-3 text-saffron" />
                              {step.heat_level} Flame
                            </span>
                            <span className="rounded-full border border-turmeric/35 bg-turmeric-soft/75 px-2.5 py-0.5 font-semibold text-turmeric-ink">
                              {step.estimated_quantity}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (
                          speakingStepNum === step.step_number ||
                          loadingStepNum === step.step_number
                        ) {
                          stopSpeech();
                        } else {
                          void speakStep(step);
                        }
                      }}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                        speakingStepNum === step.step_number
                          ? 'border-saffron bg-saffron text-white hover:bg-saffron-hover'
                          : loadingStepNum === step.step_number
                            ? 'border-saffron/40 bg-saffron-soft text-saffron'
                            : 'border-border-warm bg-white text-espresso hover:border-saffron/50 hover:text-saffron'
                      }`}
                      title={
                        speakingStepNum === step.step_number
                          ? 'Stop reading step aloud'
                          : loadingStepNum === step.step_number
                            ? 'Cancel voice loading'
                            : 'Read step aloud in natural Hinglish voice'
                      }
                      aria-label={
                        speakingStepNum === step.step_number
                          ? `Stop reading step ${step.step_number}`
                          : `Read step ${step.step_number} aloud`
                      }
                    >
                      {speakingStepNum === step.step_number ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          <span>Stop</span>
                        </>
                      ) : loadingStepNum === step.step_number ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>Loading…</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5 text-saffron" />
                          <span>Read aloud</span>
                        </>
                      )}
                    </button>
                    {recipeMode === 'first-timer' && (
                      <StepTimerButton minutes={step.duration_minutes} />
                    )}
                  </div>
                </div>

                {/* Mode-Specific Card Body */}
                <div key={`${step.step_number}-${recipeMode}`} className="animate-fade-up">
                  {recipeMode === 'dadi' ? (
                    <>
                      {/* Emphasized Original Hinglish Quote */}
                      <blockquote className="mt-4 rounded-2xl border-l-4 border-saffron bg-cream px-4 py-4 shadow-2xs">
                        <p className="font-mono-ts mb-1 text-[10px] font-semibold uppercase tracking-wider text-saffron">
                          {data.meta.cook_name} says
                        </p>
                        <p className="font-display text-lg italic leading-relaxed text-espresso">
                          &ldquo;
                          <HighlightedText text={step.dadi_quote} phrases={step.andaaz_phrases} />
                          &rdquo;
                        </p>
                        {step.english_meaning && step.english_meaning !== step.dadi_quote && (
                          <p className="mt-1.5 text-xs leading-relaxed text-espresso-soft">
                            {step.english_meaning}
                          </p>
                        )}
                      </blockquote>

                      {/* Intuition Note + Single Keyframe Thumbnail */}
                      <div className="mt-4 flex flex-col gap-3.5 rounded-2xl border border-border-warm bg-cream/55 p-3.5 sm:flex-row sm:items-center">
                        {referenceFrame && (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightboxFrame({
                                frame: referenceFrame,
                                label: `[${referenceFrame.timestamp_label}] · ${referenceFrame.stage_label}`,
                              });
                            }}
                            className="group relative aspect-video w-full shrink-0 overflow-hidden rounded-xl border border-border-warm bg-white sm:w-44"
                          >
                            <img
                              src={resolveApiUrl(referenceFrame.url)}
                              alt={referenceFrame.stage_label}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <span className="font-mono-ts absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white">
                              {referenceFrame.timestamp_label}
                            </span>
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-saffron">
                            <Heart className="h-3.5 w-3.5" />
                            Intuition Note
                          </p>
                          <p className="text-sm leading-relaxed text-espresso">
                            {intuitionNote}
                          </p>
                          {referenceFrame && (
                            <p className="text-xs leading-snug text-espresso-soft">
                              {referenceFrame.visual_state}
                            </p>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Compact Original Quote */}
                      <blockquote className="mt-4 rounded-2xl border-l-3 border-saffron/70 bg-cream/75 px-4 py-2.5">
                        <p className="font-display text-[0.94rem] italic leading-relaxed text-espresso">
                          &ldquo;
                          <HighlightedText text={step.dadi_quote} phrases={step.andaaz_phrases} />
                          &rdquo;
                        </p>
                        {step.english_meaning && step.english_meaning !== step.dadi_quote && (
                          <p className="mt-0.5 text-xs text-espresso-soft">{step.english_meaning}</p>
                        )}
                      </blockquote>

                      {/* Action Instruction */}
                      <p className="mt-3.5 text-sm leading-relaxed text-espresso-muted">
                        {step.action_instruction}
                      </p>

                      {/* Expanded Decoded "Andaaz" Phrases */}
                      {step.andaaz_phrases.length > 0 && (
                        <div className="mt-3.5 rounded-2xl border border-turmeric/35 bg-turmeric-soft/45 p-3.5">
                          <p className="font-mono-ts mb-2 text-[10px] font-semibold uppercase tracking-wider text-turmeric-ink">
                            Decoded Andaaz → Concrete Measurements
                          </p>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {step.andaaz_phrases.map((phrase, idx) => (
                              <div
                                key={`${phrase.phrase || phrase.matched_text}-${idx}`}
                                className="rounded-xl border border-turmeric/25 bg-white/85 px-3 py-2"
                              >
                                <div className="flex flex-wrap items-baseline justify-between gap-1">
                                  <span className="font-display text-xs font-semibold italic text-saffron">
                                    &ldquo;{phrase.matched_text}&rdquo;
                                  </span>
                                  <span className="rounded bg-turmeric-soft px-1.5 py-0.5 text-[10px] font-semibold text-turmeric-ink">
                                    {phrase.suggested_range}
                                  </span>
                                </div>
                                <p className="mt-1 text-[11px] leading-snug text-espresso-soft">
                                  {phrase.cue_hint}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Visual Checkpoint: Before -> After Pair OR Single Cue Thumbnail */}
                      <div className="mt-4 rounded-2xl border border-cardamom/30 bg-cardamom-soft/40 p-3.5 sm:p-4">
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cardamom">
                            <Eye className="h-3.5 w-3.5" />
                            {hasPair
                              ? "Don't move on until… · Before → After"
                              : "Don't move on until… · Visual Checkpoint"}
                          </span>
                          {vc.alignment_delta_sec !== null && (
                            <span className="font-mono-ts text-[10px] text-espresso-soft">
                              Δ {vc.alignment_delta_sec}s sync
                            </span>
                          )}
                        </div>

                        {hasPair && vc.before_frame && vc.after_frame ? (
                          <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                            {/* BEFORE */}
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxFrame({
                                  frame: vc.before_frame!,
                                  label: `BEFORE [${vc.before_frame!.timestamp_label}] · ${vc.before_frame!.stage_label}`,
                                });
                              }}
                              className="group overflow-hidden rounded-xl border border-border-warm bg-white shadow-2xs"
                            >
                              <div className="relative aspect-video overflow-hidden">
                                <img
                                  src={resolveApiUrl(vc.before_frame.url)}
                                  alt={vc.before_frame.stage_label}
                                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                />
                                <span className="absolute left-2 top-2 rounded-full bg-espresso/85 px-2 py-0.5 text-[10px] font-semibold text-cream">
                                  BEFORE
                                </span>
                                <span className="font-mono-ts absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                                  {vc.before_frame.timestamp_label}
                                </span>
                              </div>
                              <p className="truncate px-2.5 py-1.5 text-[11px] font-medium text-espresso-muted">
                                {vc.before_frame.stage_label}
                              </p>
                            </div>

                            <div className="hidden h-8 w-8 items-center justify-center rounded-full bg-cardamom text-white sm:flex">
                              <ArrowRight className="h-4 w-4" />
                            </div>

                            {/* AFTER */}
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxFrame({
                                  frame: vc.after_frame!,
                                  label: `AFTER [${vc.after_frame!.timestamp_label}] · ${vc.after_frame!.stage_label}`,
                                });
                              }}
                              className="group overflow-hidden rounded-xl border-2 border-cardamom/50 bg-white shadow-2xs"
                            >
                              <div className="relative aspect-video overflow-hidden">
                                <img
                                  src={resolveApiUrl(vc.after_frame.url)}
                                  alt={vc.after_frame.stage_label}
                                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                />
                                <span className="absolute left-2 top-2 rounded-full bg-cardamom px-2 py-0.5 text-[10px] font-semibold text-white">
                                  AFTER · CUE
                                </span>
                                <span className="font-mono-ts absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                                  {vc.after_frame.timestamp_label}
                                </span>
                              </div>
                              <p className="truncate px-2.5 py-1.5 text-[11px] font-semibold text-cardamom">
                                {vc.after_frame.stage_label}
                              </p>
                            </div>
                          </div>
                        ) : vc.cue_frame ? (
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                            <div
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxFrame({
                                  frame: vc.cue_frame!,
                                  label: `[${vc.cue_frame!.timestamp_label}] · ${vc.cue_frame!.stage_label}`,
                                });
                              }}
                              className="group relative aspect-video w-full shrink-0 overflow-hidden rounded-xl border border-border-warm bg-white sm:w-48"
                            >
                              <img
                                src={resolveApiUrl(vc.cue_frame.url)}
                                alt={vc.cue_frame.stage_label}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                              <span className="font-mono-ts absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white">
                                {vc.cue_frame.timestamp_label}
                              </span>
                            </div>
                            <p className="text-xs leading-relaxed text-espresso-muted">
                              {vc.cue_frame.visual_state}
                            </p>
                          </div>
                        ) : null}

                        <p className="mt-3 rounded-xl bg-white/85 px-3 py-2 text-xs leading-relaxed text-espresso">
                          <span className="font-semibold text-cardamom">Don&apos;t move on until: </span>
                          {vc.watch_for}
                        </p>
                      </div>

                      {/* First-Timer Tip */}
                      <p className="mt-3 text-xs leading-relaxed text-espresso-soft">
                        <span className="font-semibold text-espresso-muted">First-timer tip: </span>
                        {step.beginner_tip}
                      </p>
                    </>
                  )}
                </div>
              </article>
            );
          })}

          {/* Bottom Andaaz Decoder Cheat Sheet */}
          {data.andaaz_glossary.length > 0 && (
            <div className="rounded-3xl border border-border-warm bg-parchment p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="font-mono-ts text-[11px] font-semibold uppercase tracking-wider text-saffron">
                    Quick Reference
                  </p>
                  <h3 className="font-display text-xl font-semibold text-espresso">
                    Andaaz Decoder Cheat Sheet
                  </h3>
                </div>
                <span className="rounded-full bg-turmeric-soft px-2.5 py-1 text-xs font-semibold text-turmeric-ink">
                  {data.andaaz_glossary.length} phrases
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {data.andaaz_glossary.map((item) => (
                  <div
                    key={`${item.canonical}-${item.timestamp_sec}`}
                    className="rounded-2xl border border-border-warm/80 bg-cream/65 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold italic text-saffron">
                        &ldquo;{item.phrase}&rdquo;
                      </span>
                      <span className="font-mono-ts text-[10px] text-espresso-soft">
                        [{item.timestamp_label}]
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-espresso">
                      {item.suggested_range}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-espresso-soft">
                      {item.cue_hint}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Honest Disclaimer Footer */}
          {data.meta.disclaimer && (
            <p className="px-2 text-center text-[11px] text-espresso-soft">
              {data.meta.disclaimer}
            </p>
          )}
        </section>
      </div>

      {/* Keyframe Inspection Lightbox Modal */}
      {lightboxFrame && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setLightboxFrame(null)}
        >
          <div
            className="relative w-full max-w-4xl overflow-hidden rounded-3xl border border-white/15 bg-espresso shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3 text-cream">
              <div>
                <p className="text-sm font-semibold">{lightboxFrame.label}</p>
                <p className="text-xs text-cream/70">{lightboxFrame.frame.visual_state}</p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxFrame(null)}
                className="cursor-pointer rounded-full bg-white/10 p-2 text-cream hover:bg-white/20"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={resolveApiUrl(lightboxFrame.frame.url)}
              alt={lightboxFrame.label}
              className="max-h-[75vh] w-full bg-black object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
