import { useEffect, useState } from 'react';
import { Cloud, Flame } from 'lucide-react';
import { analyzeCustomRecipe, fetchHealth, runDemoPipeline } from './api';
import { AgentPipelineLog } from './components/AgentPipelineLog';
import { AwsArchitecture } from './components/AwsArchitecture';
import { SyncedRecipeView } from './components/SyncedRecipeView';
import { UploadZone } from './components/UploadZone';
import type { AnalyzeResponse, HealthResponse } from './types';

type AppStage = 'upload' | 'processing' | 'result';

export function App() {
  const [stage, setStage] = useState<AppStage>('upload');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [activeLogIndex, setActiveLogIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAwsModal, setShowAwsModal] = useState(false);

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  /** Animate through the returned Strands Agent + AWS logs for demo clarity. */
  const playPipelineAndReveal = (payload: AnalyzeResponse) => {
    setResult(payload);
    setActiveLogIndex(0);
    setStage('processing');
    setIsLoading(false);

    const total = payload.pipeline_log.length;
    if (total === 0) {
      setStage('result');
      return;
    }

    let current = 0;
    const intervalId = window.setInterval(() => {
      current += 1;
      if (current >= total) {
        window.clearInterval(intervalId);
        window.setTimeout(() => {
          setStage('result');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }, 380);
      } else {
        setActiveLogIndex(current);
      }
    }, 340);
  };

  const handleRunDemo = async () => {
    setError(null);
    setIsLoading(true);
    try {
      const data = await runDemoPipeline();
      playPipelineAndReveal(data);
    } catch (err) {
      setIsLoading(false);
      setError(
        err instanceof Error
          ? `${err.message} — ensure the FastAPI backend is running on port 8000.`
          : 'Could not reach the backend API.'
      );
    }
  };

  const handleAnalyzeCustom = async (payload: {
    video: File | null;
    transcriptText: string;
    recipeTitle: string;
    cookName: string;
  }) => {
    setError(null);
    setIsLoading(true);
    try {
      const data = await analyzeCustomRecipe(payload);
      playPipelineAndReveal(data);
    } catch (err) {
      setIsLoading(false);
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    }
  };

  const handleReset = () => {
    setStage('upload');
    setResult(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* Persistent Minimal Header */}
      <header className="sticky top-0 z-40 border-b border-border-warm/80 bg-cream/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={handleReset}
            className="flex cursor-pointer items-center gap-2.5 text-left"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-saffron text-white shadow-xs">
              <Flame className="h-5 w-5" />
            </span>
            <div>
              <span className="font-display block text-lg font-semibold leading-none text-espresso">
                Andaaz Se
              </span>
              <span className="block text-[10px] font-medium tracking-wide text-espresso-soft">
                Winter Kitchen Recipe Aligner
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowAwsModal(true)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border-strong/70 bg-parchment px-3.5 py-1.5 text-xs font-semibold text-espresso shadow-2xs transition-colors hover:border-saffron/50 hover:text-saffron"
          >
            <Cloud className="h-3.5 w-3.5 text-saffron" />
            <span>How AWS Powers This</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {stage === 'upload' && (
          <UploadZone
            onRunDemo={handleRunDemo}
            onAnalyzeCustom={handleAnalyzeCustom}
            isLoading={isLoading}
            error={error}
          />
        )}

        {stage === 'processing' && result && (
          <div className="px-4 py-14 sm:px-6">
            <AgentPipelineLog
              logs={result.pipeline_log}
              activeIndex={activeLogIndex}
              isComplete={false}
              executionMode={result.execution_mode}
            />
          </div>
        )}

        {stage === 'result' && result && (
          <SyncedRecipeView data={result} onReset={handleReset} />
        )}
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-border-warm/80 bg-cream/60 py-4 text-center text-xs text-espresso-soft">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4">
          <span>
            Built for <strong>Winter Hacks</strong> (WeMakeDevs × AWS Bharat Builds Tour)
          </span>
          <span>·</span>
          <button
            type="button"
            onClick={() => setShowAwsModal(true)}
            className="cursor-pointer font-semibold text-espresso-muted underline-offset-2 hover:text-saffron hover:underline"
          >
            S3 → Transcribe → Strands Agents
          </button>
        </div>
      </footer>

      {/* AWS Architecture Modal */}
      <AwsArchitecture
        isOpen={showAwsModal}
        onClose={() => setShowAwsModal(false)}
        health={health}
      />
    </div>
  );
}

export default App;
