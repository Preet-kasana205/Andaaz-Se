import { CheckCircle2, Cpu, Database, FileAudio, Image as ImageIcon, Loader2, ShieldAlert } from 'lucide-react';
import type { PipelineLogEntry } from '../types';

interface AgentPipelineLogProps {
  logs: PipelineLogEntry[];
  activeIndex: number;
  isComplete: boolean;
  executionMode: string;
  compact?: boolean;
}

const DEFAULT_STEPS = [
  { stage: 's3_ingest', label: 'Amazon S3', desc: 'Store video & frame index', icon: Database },
  { stage: 'transcribe', label: 'Amazon Transcribe', desc: 'Timestamped Hinglish text', icon: FileAudio },
  { stage: 'frame_extract', label: 'Keyframe Alignment', desc: 'Extract visual stills', icon: ImageIcon },
  { stage: 'agent_detect', label: 'Strands Agents', desc: 'Detect andaaz + align recipe', icon: Cpu },
];

function getStageIcon(stage: string) {
  if (stage.includes('s3')) return Database;
  if (stage.includes('transcribe')) return FileAudio;
  if (stage.includes('frame')) return ImageIcon;
  return Cpu;
}

function getModeBadge(mode: string, status: string) {
  if (status === 'fallback') {
    return {
      text: 'Fallback',
      classes: 'bg-turmeric-soft text-turmeric-ink border-turmeric/30',
    };
  }
  if (mode === 'aws_live') {
    return {
      text: 'AWS Live',
      classes: 'bg-cardamom-soft text-cardamom border-cardamom/30',
    };
  }
  if (mode === 'demo') {
    return {
      text: 'Demo Snapshot',
      classes: 'bg-saffron-soft text-saffron border-saffron/25',
    };
  }
  return {
    text: 'Strands @tool',
    classes: 'bg-cream-deep text-espresso-muted border-border-strong/50',
  };
}

export function AgentPipelineLog({
  logs,
  activeIndex,
  isComplete,
  executionMode,
  compact = false,
}: AgentPipelineLogProps) {
  const modeLabel =
    executionMode === 'aws_live'
      ? 'Live AWS + Strands'
      : executionMode === 'demo'
        ? 'Instant Demo · Strands @tools'
        : 'Local OpenCV + Strands @tools';

  // Determine high-level 4-stage stepper progress
  const activeStage = logs[Math.min(activeIndex, Math.max(logs.length - 1, 0))]?.stage || '';
  const stageProgress = isComplete
    ? 4
    : activeStage.startsWith('agent') || activeStage.startsWith('bedrock')
      ? 3
      : activeStage.includes('frame')
        ? 2
        : activeStage.includes('transcribe')
          ? 1
          : 0;

  return (
    <div
      className={`rounded-3xl border border-border-warm bg-parchment ${
        compact ? 'p-4 sm:p-5' : 'mx-auto max-w-4xl p-6 shadow-[0_18px_50px_-28px_rgba(38,24,16,0.3)] sm:p-8'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono-ts text-[11px] font-semibold uppercase tracking-wider text-saffron">
            {isComplete ? 'Pipeline Execution Trace' : 'Processing Recipe…'}
          </p>
          <h3 className={`font-display font-semibold text-espresso ${compact ? 'text-lg' : 'text-2xl'}`}>
            {isComplete
              ? 'S3 → Transcribe → Keyframes → Strands Agents'
              : 'Aligning audio commentary with visual keyframes'}
          </h3>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border-warm bg-cream px-3 py-1 text-xs font-medium text-espresso-muted">
          <span
            className={`h-2 w-2 rounded-full ${
              isComplete ? 'bg-cardamom' : 'animate-pulse bg-saffron'
            }`}
          />
          {modeLabel}
        </span>
      </div>

      {/* 4-Stage Visual Stepper */}
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {DEFAULT_STEPS.map((step, idx) => {
          const Icon = step.icon;
          const done = isComplete || idx < stageProgress;
          const running = !isComplete && idx === stageProgress;
          return (
            <div
              key={step.stage}
              className={`relative rounded-2xl border px-3.5 py-3 transition-all ${
                done
                  ? 'border-cardamom/35 bg-cardamom-soft/45'
                  : running
                    ? 'border-saffron/45 bg-saffron-soft/60 shadow-xs'
                    : 'border-border-warm/70 bg-cream/40 opacity-65'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon
                  className={`h-4 w-4 ${
                    done ? 'text-cardamom' : running ? 'text-saffron' : 'text-espresso-soft'
                  }`}
                />
                {done ? (
                  <CheckCircle2 className="h-4 w-4 text-cardamom" />
                ) : running ? (
                  <Loader2 className="h-4 w-4 animate-spin text-saffron" />
                ) : (
                  <span className="font-mono-ts text-[10px] text-espresso-soft">0{idx + 1}</span>
                )}
              </div>
              <p className="mt-2 text-xs font-semibold text-espresso">{step.label}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-espresso-soft">{step.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Live Step-by-Step Agent Log */}
      <div className="mt-5 space-y-2">
        {logs.map((entry, idx) => {
          const visible = isComplete || idx <= activeIndex;
          if (!visible && !isComplete) return null;
          const Icon = getStageIcon(entry.stage);
          const badge = getModeBadge(entry.mode, entry.status);
          const isFallback = entry.status === 'fallback';
          const isCurrent = !isComplete && idx === activeIndex;

          return (
            <div
              key={`${entry.stage}-${idx}`}
              className={`animate-fade-up flex items-start gap-3 rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                isCurrent
                  ? 'border-saffron/40 bg-saffron-soft/40'
                  : 'border-border-warm/80 bg-cream/55'
              }`}
            >
              <div
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                  isFallback ? 'bg-turmeric-soft text-turmeric-ink' : 'bg-white text-espresso-muted shadow-2xs'
                }`}
              >
                {isFallback ? <ShieldAlert className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-espresso">{entry.title}</span>
                  <span className="font-mono-ts text-[11px] text-espresso-soft">
                    {entry.tool_name}()
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.classes}`}
                  >
                    {badge.text}
                  </span>
                  {entry.duration_ms > 0 && (
                    <span className="font-mono-ts ml-auto text-[10px] text-espresso-soft">
                      {entry.duration_ms} ms
                    </span>
                  )}
                </div>
                <p className="mt-1 leading-relaxed text-espresso-muted">{entry.summary}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
