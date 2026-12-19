import { useRef, useState, type DragEvent } from 'react';
import {
  ArrowRight,
  Clock,
  FileVideo,
  Flame,
  Play,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { resolveApiUrl } from '../api';

interface UploadZoneProps {
  onRunDemo: () => void;
  onAnalyzeCustom: (payload: {
    video: File | null;
    transcriptText: string;
    recipeTitle: string;
    cookName: string;
  }) => void;
  isLoading: boolean;
  error: string | null;
}

const SAMPLE_CHAI_TRANSCRIPT = `[00:00] Aaj sardiyon ki adrak-elaichi masala chai banate hain, bilkul ghar wali.
[00:14] Sabse pehle ek cup paani mein thoda sa kuta hua adrak aur do elaichi daal do jab tak khushboo na aa jaye.
[00:38] Ab andaaz se chai patti daalo — do chhote chammach kaafi hai — aur ubalne do jab tak rang badal na jaye.
[01:05] Ab itna doodh kaafi hai ki rang halka badami lagne lage, phir dheemi aanch pe 3 minute pakao.
[01:42] Aakhir mein swaad anusaar cheeni daalo aur jab kinare se halka jhaag upar aaye toh gas band karke chhaan lo.`;

const DEMO_PREVIEW_FRAMES = [
  {
    url: '/api/frames/demo/frame_00_48_raw_gajar.png',
    ts: '00:48',
    label: 'Before · Raw',
  },
  {
    url: '/api/frames/demo/frame_01_42_bhuna_gajar.png',
    ts: '01:42',
    label: 'After · Bhuna',
  },
  {
    url: '/api/frames/demo/frame_06_15_final_halwa.png',
    ts: '06:15',
    label: 'Final · Ready',
  },
];

export function UploadZone({
  onRunDemo,
  onAnalyzeCustom,
  isLoading,
  error,
}: UploadZoneProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [transcriptText, setTranscriptText] = useState('');
  const [recipeTitle, setRecipeTitle] = useState('');
  const [cookName, setCookName] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('video/')) {
      setSelectedFile(file);
    }
  };

  const handleSubmit = () => {
    if (!selectedFile && !transcriptText.trim()) return;
    onAnalyzeCustom({
      video: selectedFile,
      transcriptText,
      recipeTitle: recipeTitle.trim() || 'Family Kitchen Recipe',
      cookName: cookName.trim() || 'Home Cook',
    });
  };

  const canSubmit = Boolean(selectedFile || transcriptText.trim()) && !isLoading;

  return (
    <section className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 lg:pt-12">
      {/* Crisp Hero Header */}
      <div className="mx-auto mb-10 max-w-3xl text-center">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-border-warm bg-parchment px-3.5 py-1.5 text-xs font-medium text-espresso-muted shadow-xs">
          <Sparkles className="h-3.5 w-3.5 text-saffron" />
          <span>Winter Hacks · WeMakeDevs × AWS Bharat Builds Tour</span>
        </div>

        <h1 className="font-display text-4xl font-semibold tracking-tight text-espresso sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08]">
          Dadi cooks by <span className="italic text-saffron">andaaz</span>.
          <br />
          Now you can too.
        </h1>

        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-espresso-muted sm:text-lg">
          Turn raw Hinglish cooking videos and commentary like{' '}
          <span className="rounded bg-turmeric-soft px-1.5 py-0.5 font-medium text-turmeric-ink">
            &ldquo;thoda sa ghee&rdquo;
          </span>{' '}
          or{' '}
          <span className="rounded bg-turmeric-soft px-1.5 py-0.5 font-medium text-turmeric-ink">
            &ldquo;jab tak rang badal na jaye&rdquo;
          </span>{' '}
          into structured recipes with the exact visual frame she meant.
        </p>
      </div>

      {error && (
        <div className="mx-auto mb-6 max-w-4xl rounded-xl border border-saffron/30 bg-saffron-soft px-4 py-3 text-sm text-saffron">
          {error}
        </div>
      )}

      {/* Two-Column Action Grid */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Card 1: Instant Zero-Fail Demo */}
        <div className="relative flex flex-col justify-between overflow-hidden rounded-3xl border border-border-strong/70 bg-parchment p-6 shadow-[0_14px_45px_-24px_rgba(38,24,16,0.28)] sm:p-8 lg:col-span-7">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-saffron-soft px-3 py-1 text-xs font-semibold text-saffron">
                <Flame className="h-3.5 w-3.5" />
                Instant Demo · Zero Setup
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-espresso-soft">
                <Clock className="h-3.5 w-3.5" />
                06:45 Hinglish Timeline · 7 Keyframes
              </span>
            </div>

            <h2 className="font-display text-2xl font-semibold text-espresso sm:text-3xl">
              Try Dadi&apos;s Gajar ka Halwa Demo
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-espresso-muted sm:text-[0.95rem]">
              Experience the full <strong>Strands Agents</strong> pipeline immediately: see how
              pre-synced Hinglish cues align with exact kadhai frames so first-time cooks know
              when to pour milk, add sugar, and turn off the flame.
            </p>

            {/* 3-Frame Visual Strip Preview */}
            <div className="mt-5 grid grid-cols-3 gap-2.5 sm:gap-3">
              {DEMO_PREVIEW_FRAMES.map((frame, i) => (
                <div
                  key={frame.ts}
                  className="group relative overflow-hidden rounded-xl border border-border-warm bg-espresso/5"
                >
                  <img
                    src={resolveApiUrl(frame.url)}
                    alt={frame.label}
                    className="aspect-video w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-espresso/85 via-espresso/40 to-transparent px-2 py-1.5 text-[11px] font-medium text-white">
                    <span className="truncate">{frame.label}</span>
                    <span className="font-mono-ts rounded bg-black/45 px-1 py-0.5 text-[10px]">
                      {frame.ts}
                    </span>
                  </div>
                  {i === 0 && (
                    <span className="absolute left-2 top-2 rounded-full bg-cream/95 px-2 py-0.5 text-[10px] font-semibold text-espresso shadow-xs">
                      Before
                    </span>
                  )}
                  {i === 1 && (
                    <span className="absolute left-2 top-2 rounded-full bg-cardamom px-2 py-0.5 text-[10px] font-semibold text-white shadow-xs">
                      Cue
                    </span>
                  )}
                </div>
              ))}
            </div>

            {/* Quoted Andaaz Chips */}
            <div className="mt-4 flex flex-wrap gap-2">
              {[
                '“thoda sa desi ghee”',
                '“jab tak rang badal na jaye”',
                '“itna doodh kaafi hai”',
                '“kadhai chhodne lage”',
              ].map((quote) => (
                <span
                  key={quote}
                  className="rounded-full border border-turmeric/30 bg-turmeric-soft/75 px-2.5 py-1 text-xs font-medium text-turmeric-ink"
                >
                  {quote}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={onRunDemo}
              disabled={isLoading}
              className="group inline-flex cursor-pointer items-center justify-center gap-2.5 rounded-xl bg-saffron px-6 py-3.5 text-sm font-semibold text-white shadow-[0_8px_22px_-8px_rgba(200,75,49,0.65)] transition-all hover:bg-saffron-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>{isLoading ? 'Running Strands Agent…' : "Launch Dadi's Gajar ka Halwa Demo"}</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </button>

            <span className="text-center text-xs text-espresso-soft sm:text-right">
              No AWS login needed
              <br className="hidden sm:inline" /> · runs in &lt; 2 seconds
            </span>
          </div>
        </div>

        {/* Card 2: Upload Video or Paste Transcript */}
        <div className="flex flex-col justify-between rounded-3xl border border-border-warm bg-parchment/90 p-6 shadow-[0_10px_35px_-24px_rgba(38,24,16,0.2)] sm:p-7 lg:col-span-5">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-espresso-soft">
                Your Own Kitchen Video
              </span>
              <button
                type="button"
                onClick={() => {
                  setRecipeTitle('Winter Adrak Masala Chai');
                  setCookName('Mummy');
                  setTranscriptText(SAMPLE_CHAI_TRANSCRIPT);
                }}
                className="cursor-pointer text-xs font-semibold text-saffron underline-offset-2 hover:underline"
              >
                Load Masala Chai sample
              </button>
            </div>

            <h3 className="font-display text-xl font-semibold text-espresso">
              Upload video or paste transcript
            </h3>

            {/* Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-5 text-center transition-colors ${
                isDragging
                  ? 'border-saffron bg-saffron-soft/60'
                  : selectedFile
                    ? 'border-cardamom/50 bg-cardamom-soft/45'
                    : 'border-border-strong/70 bg-cream/60 hover:border-saffron/60 hover:bg-cream'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setSelectedFile(file);
                }}
              />
              {selectedFile ? (
                <div className="flex w-full items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2.5 text-left">
                    <FileVideo className="h-5 w-5 shrink-0 text-cardamom" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-espresso">
                        {selectedFile.name}
                      </p>
                      <p className="text-xs text-espresso-soft">
                        {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Ready for OpenCV / S3
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedFile(null);
                    }}
                    className="cursor-pointer rounded-full p-1 text-espresso-soft hover:bg-espresso/10 hover:text-espresso"
                    aria-label="Remove file"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-cream-deep text-saffron">
                    <Upload className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-medium text-espresso">
                    Drop a cooking video <span className="text-espresso-soft">(MP4, MOV, WebM)</span>
                  </p>
                  <p className="mt-0.5 text-xs text-espresso-soft">
                    Extracts real keyframes locally via OpenCV (or S3 + Transcribe when configured)
                  </p>
                </>
              )}
            </div>

            {/* Metadata Inputs */}
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <input
                id="recipe-title"
                name="recipeTitle"
                type="text"
                placeholder="e.g. Masala Chai"
                value={recipeTitle}
                onChange={(e) => setRecipeTitle(e.target.value)}
                className="rounded-xl border border-border-warm bg-white px-3 py-2 text-xs text-espresso placeholder:text-espresso-soft/70 focus:border-saffron focus:outline-none"
              />
              <input
                id="cook-name"
                name="cookName"
                type="text"
                placeholder="Cook (e.g. Dadi / Nani)"
                value={cookName}
                onChange={(e) => setCookName(e.target.value)}
                className="rounded-xl border border-border-warm bg-white px-3 py-2 text-xs text-espresso placeholder:text-espresso-soft/70 focus:border-saffron focus:outline-none"
              />
            </div>

            {/* Transcript Input */}
            <textarea
              id="transcript-text"
              name="transcriptText"
              rows={4}
              value={transcriptText}
              onChange={(e) => setTranscriptText(e.target.value)}
              placeholder={`Optional: Paste Hinglish/English transcript with timestamps…\n[00:18] Thoda sa desi ghee daal do jab tak khushboo na aa jaye.`}
              className="mt-2.5 w-full resize-none rounded-xl border border-border-warm bg-white px-3 py-2.5 font-mono-ts text-xs leading-relaxed text-espresso placeholder:font-sans placeholder:text-espresso-soft/70 focus:border-saffron focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-espresso bg-espresso px-5 py-3 text-sm font-semibold text-cream transition-all hover:bg-espresso/90 disabled:cursor-not-allowed disabled:border-border-warm disabled:bg-cream-deep disabled:text-espresso-soft"
          >
            <Sparkles className="h-4 w-4" />
            <span>Analyze Recipe with Strands Agent</span>
          </button>
        </div>
      </div>

      {/* Compact Value Proposition Strip */}
      <div className="mx-auto mt-8 grid max-w-4xl grid-cols-1 gap-3 text-center sm:grid-cols-3">
        {[
          {
            step: '01 · Listen',
            title: 'Timestamped Hinglish',
            desc: 'Preserves natural code-switched phrases from Amazon Transcribe or pasted notes.',
          },
          {
            step: '02 · Align',
            title: 'Exact Visual Keyframes',
            desc: 'Pairs each instinctive phrase to its exact frame — Before vs After doneness.',
          },
          {
            step: '03 · Cook',
            title: 'First-Timer Ready',
            desc: 'Practical quantity ranges, timers, and visual cues instead of guesswork.',
          },
        ].map((item) => (
          <div
            key={item.step}
            className="rounded-2xl border border-border-warm/80 bg-parchment/70 px-4 py-3.5"
          >
            <p className="font-mono-ts text-[11px] font-semibold uppercase tracking-wider text-saffron">
              {item.step}
            </p>
            <p className="mt-1 text-sm font-semibold text-espresso">{item.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-espresso-soft">{item.desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
