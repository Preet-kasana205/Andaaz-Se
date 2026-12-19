export interface AwsStatus {
  region: string;
  s3_bucket: string | null;
  aws_credentials_detected: boolean;
  aws_s3_configured: boolean;
  aws_transcribe_configured: boolean;
  aws_bedrock_enabled: boolean;
  aws_polly_configured?: boolean;
  neural_tts_available?: boolean;
  bedrock_model_id: string;
  strands_sdk_installed: boolean;
}

export interface HealthResponse {
  status: string;
  service: string;
  demo_ready: boolean;
  demo_frames_count: number;
  aws: AwsStatus;
}

export interface AndaazPhraseMatch {
  matched_text: string;
  phrase: string;
  category: 'quantity_instinct' | 'visual_doneness_cue' | string;
  english_meaning: string;
  suggested_range: string;
  cue_hint: string;
}

export interface Keyframe {
  id: string;
  timestamp_sec: number;
  timestamp_label: string;
  stage_label: string;
  visual_state: string;
  dominant_color?: string;
  url: string;
  s3_key?: string | null;
  role?: 'before' | 'after' | 'cue' | string;
}

export interface TranscriptSegment {
  id: string;
  start_sec: number;
  end_sec: number;
  timestamp_label: string;
  speaker: string;
  text_hinglish: string;
  text_english: string;
  andaaz_phrases: AndaazPhraseMatch[];
  is_andaaz_moment: boolean;
  linked_step_number: number | null;
}

export interface VisualCheckpoint {
  watch_for: string;
  cue_frame: Keyframe | null;
  before_frame: Keyframe | null;
  after_frame: Keyframe | null;
  alignment_delta_sec: number | null;
}

export interface RecipeStep {
  step_number: number;
  title: string;
  timestamp_sec: number;
  timestamp_label: string;
  dadi_quote: string;
  english_meaning: string;
  andaaz_phrases: AndaazPhraseMatch[];
  estimated_quantity: string;
  duration_minutes: number;
  heat_level: string;
  action_instruction: string;
  visual_checkpoint: VisualCheckpoint;
  beginner_tip: string;
  is_andaaz_moment: boolean;
}

export interface AndaazGlossaryItem {
  phrase: string;
  canonical: string;
  category: string;
  english_meaning: string;
  suggested_range: string;
  cue_hint: string;
  timestamp_sec: number;
  timestamp_label: string;
}

export interface PipelineLogEntry {
  stage: string;
  title: string;
  aws_service: string;
  tool_name: string;
  status: 'completed' | 'fallback' | string;
  duration_ms: number;
  mode: 'demo' | 'local_tool' | 'aws_live' | string;
  summary: string;
}

export interface RecipeMeta {
  id: string;
  title: string;
  subtitle: string;
  cook_name: string;
  location: string;
  season: string;
  servings: string;
  total_time_minutes: number;
  duration_sec: number;
  source_type: 'demo' | 'upload' | 'transcript' | string;
  video_url?: string | null;
  s3_video_uri?: string | null;
  disclaimer?: string;
}

export interface RecipeStats {
  step_count: number;
  andaaz_phrases_decoded: number;
  visual_pairs_count: number;
}

export interface AnalyzeResponse {
  execution_mode: 'demo' | 'local_analysis' | 'aws_live' | string;
  strands_sdk_installed: boolean;
  meta: RecipeMeta;
  coach_note: string;
  transcript: TranscriptSegment[];
  keyframes: Keyframe[];
  steps: RecipeStep[];
  andaaz_glossary: AndaazGlossaryItem[];
  stats: RecipeStats;
  pipeline_log: PipelineLogEntry[];
}
