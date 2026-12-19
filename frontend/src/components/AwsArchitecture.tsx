import {
  ArrowRight,
  Cloud,
  Cpu,
  Database,
  FileAudio,
  Globe,
  X,
} from 'lucide-react';
import type { HealthResponse } from '../types';

interface AwsArchitectureProps {
  isOpen: boolean;
  onClose: () => void;
  health: HealthResponse | null;
}

const ARCH_NODES = [
  {
    icon: Globe,
    title: 'AWS Amplify',
    subtitle: 'Vite + React UI',
    detail: 'Hosts the responsive winter-kitchen web app with synced transcript & visual-cue cards.',
  },
  {
    icon: Database,
    title: 'Amazon S3',
    subtitle: 'Media & Keyframes',
    detail: 'Stores uploaded cooking videos and timestamped JPEG keyframes for fast playback.',
  },
  {
    icon: FileAudio,
    title: 'Amazon Transcribe',
    subtitle: 'hi-IN / en-IN',
    detail: 'Produces segment-level timestamped Hindi, Hinglish, and Indian English transcripts.',
  },
  {
    icon: Cpu,
    title: 'Strands Agents',
    subtitle: 'Python SDK + Bedrock',
    detail: 'Orchestrates 3 @tool functions to detect andaaz cues, align frames, and emit recipe JSON.',
  },
];

const STRANDS_TOOLS = [
  {
    name: 'detect_andaaz_phrases(transcript_json)',
    desc: 'Flags vague Hinglish/English quantities & visual cues ("thoda sa", "jab tak rang badal na jaye").',
  },
  {
    name: 'align_visual_keyframes(detections_json, keyframes_json)',
    desc: 'Maps spoken timestamps to closest extracted video keyframes and pairs Before → After states.',
  },
  {
    name: 'build_structured_recipe(meta_json, alignments_json)',
    desc: 'Builds ordered step cards, timer suggestions, estimated ranges, and the Andaaz Decoder glossary.',
  },
];

export function AwsArchitecture({ isOpen, onClose, health }: AwsArchitectureProps) {
  if (!isOpen) return null;

  const aws = health?.aws;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="animate-fade-up max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-border-strong bg-parchment p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-saffron-soft px-3 py-1 text-xs font-semibold text-saffron">
              <Cloud className="h-3.5 w-3.5" />
              Hybrid AWS Cloud + AWS Open Source
            </div>
            <h2 className="font-display text-2xl font-semibold text-espresso">
              How AWS Powers Andaaz Se
            </h2>
            <p className="mt-1 text-sm text-espresso-muted">
              Built to run cleanly on a student AWS Free Tier account — with zero-fail local demo fallback.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full border border-border-warm bg-cream p-2 text-espresso-muted hover:text-espresso"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Visual Flow Diagram */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-4">
          {ARCH_NODES.map((node, idx) => {
            const Icon = node.icon;
            return (
              <div key={node.title} className="relative flex flex-col">
                <div className="flex-1 rounded-2xl border border-border-warm bg-cream/70 p-3">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-white text-saffron shadow-2xs">
                    <Icon className="h-4 w-4" />
                  </div>
                  <p className="text-sm font-semibold text-espresso">{node.title}</p>
                  <p className="font-mono-ts text-[10px] font-medium text-saffron">
                    {node.subtitle}
                  </p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-espresso-soft">
                    {node.detail}
                  </p>
                </div>
                {idx < ARCH_NODES.length - 1 && (
                  <ArrowRight className="absolute -right-3 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 rounded-full bg-parchment text-border-strong sm:block" />
                )}
              </div>
            );
          })}
        </div>

        {/* Strands Agent Tools Box */}
        <div className="mt-4 rounded-2xl border border-border-warm bg-white p-3.5">
          <p className="font-mono-ts text-[11px] font-semibold uppercase tracking-wider text-espresso-soft">
            backend/agent.py · Strands Agents @tool Definitions
          </p>
          <div className="mt-2.5 space-y-2">
            {STRANDS_TOOLS.map((tool) => (
              <div
                key={tool.name}
                className="rounded-xl border border-border-warm/70 bg-cream/55 px-3 py-2"
              >
                <p className="font-mono-ts text-xs font-semibold text-espresso">{tool.name}</p>
                <p className="mt-0.5 text-xs text-espresso-soft">{tool.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Live Backend Status Pills */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border-warm pt-3 text-xs">
          <span className="font-semibold text-espresso-muted">Live Status:</span>
          <StatusPill
            label="Strands SDK"
            ok={Boolean(aws?.strands_sdk_installed)}
            okText="Installed"
            offText="Shim"
          />
          <StatusPill
            label="Amazon S3"
            ok={Boolean(aws?.aws_s3_configured)}
            okText={aws?.s3_bucket ? `Bucket: ${aws.s3_bucket}` : 'Configured'}
            offText="Local Staging"
          />
          <StatusPill
            label="Bedrock Agent"
            ok={Boolean(aws?.aws_bedrock_enabled)}
            okText="Active"
            offText="Optional (Off)"
          />
          <StatusPill
            label="Voice TTS"
            ok={Boolean(aws?.aws_polly_configured || aws?.neural_tts_available)}
            okText={aws?.aws_polly_configured ? 'Polly Kajal' : 'Neural Hinglish'}
            offText="Browser"
          />
          <span className="font-mono-ts rounded-full border border-border-warm bg-cream px-2.5 py-1 text-[11px] text-espresso-soft">
            Region: {aws?.region || 'ap-south-1'}
          </span>
        </div>
      </div>
    </div>
  );
}

function StatusPill({
  label,
  ok,
  okText,
  offText,
}: {
  label: string;
  ok: boolean;
  okText: string;
  offText: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
        ok
          ? 'border-cardamom/30 bg-cardamom-soft text-cardamom'
          : 'border-border-warm bg-cream text-espresso-soft'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? 'bg-cardamom' : 'bg-espresso-soft/50'}`} />
      <span>
        {label}: {ok ? okText : offText}
      </span>
    </span>
  );
}
