# Andaaz Se

> **Preserving the exact visual cues behind a grandmother's instinctive cooking.**  
> Built for **Winter Hacks (WeMakeDevs × AWS Bharat Builds Tour)** · Deadline: Dec 20, 2026

---

## The Story & Problem

Every Indian student living away from home knows the exact moment a family recipe falls apart over a phone call:

> *"Beta, kadhai mein **thoda sa ghee** daal do, bhoono **jab tak rang badal na jaye**, aur **itna doodh kaafi hai**…"*

**Speech alone loses the visual cue.** Standard recipe blogs give rigid numbers, and raw video players force you to scrub back and forth trying to guess what *"daanedaar"* or *"kadhai chhodne lage"* actually looks like.

**Andaaz Se** converts a raw Hinglish/Hindi/English cooking video + commentary into a structured, step-by-step recipe aligned to the **exact video keyframes** that matter — complete with **Before → After visual checkpoints**, practical beginner quantity ranges, and built-in step timers.

---

## Hybrid AWS Architecture

Designed to run cleanly on a **student AWS account / Free Tier** — with a zero-fail **Instant Demo Mode** so judges can run the full Strands Agents workflow immediately.

```mermaid
flowchart LR
    UI["Frontend (React + Vite + Tailwind)<br/>Hosted on AWS Amplify"]
    API["FastAPI Backend<br/>(/api/demo, /api/analyze, /health)"]
    S3["Amazon S3<br/>Cooking Videos & Extracted Keyframes"]
    TR["Amazon Transcribe<br/>hi-IN / en-IN Timestamped Segments"]
    CV["OpenCV Frame Extractor<br/>(ffmpeg fallback)"]
    SA["AWS Strands Agents (Python)<br/>detect_andaaz_phrases → align_visual_keyframes → build_structured_recipe"]
    BR["Amazon Bedrock (Optional)<br/>Live Agent Coaching Summary"]

    UI --> API
    API --> S3
    S3 --> TR
    API --> CV
    TR --> SA
    CV --> SA
    SA -. optional .-> BR
    SA --> UI
```

### How Strands Agents Orchestrates the Pipeline (`backend/agent.py`)
1. **`detect_andaaz_phrases(transcript_json)`** — Scans timestamped Hinglish/Hindi/English segments against instinctive quantity & visual-doneness cues (*"thoda sa"*, *"halka sa"*, *"andaaz se"*, *"itna doodh kaafi hai"*, *"jab tak rang badal na jaye"*, *"daanedaar"*, *"kadhai chhodne lage"*).
2. **`align_visual_keyframes(detections_json, keyframes_json)`** — Pairs each spoken timestamp with its closest extracted video keyframe and links **Before → After** transformation states (e.g., Raw carrots `[00:48]` → Bhuna carrots `[01:42]`).
3. **`build_structured_recipe(meta_json, alignments_json)`** — Produces ordered recipe cards with visual checkpoints, beginner quantity ranges, timers, and a quick-reference **Andaaz Decoder Cheat Sheet**.

> **Honest Execution Transparency:** Instant Demo Mode uses pre-synced Hinglish transcript + curated keyframe stills processed through the real `strands-agents` `@tool` functions. When AWS credentials are configured (`AWS_S3_BUCKET`, optional `USE_AWS_BEDROCK=true`), the exact same backend executes live Amazon S3 uploads, Amazon Transcribe (`hi-IN`/`en-IN`) jobs, and optional Amazon Bedrock agent reasoning. It does **not** fabricate accuracy scores or claim real-time video understanding beyond timestamped transcript + keyframe alignment.

---

## Project Structure

```text
andaaz-se/
├── backend/
│   ├── agent.py                     # Strands Agents (@tool + optional Bedrock Agent)
│   ├── server.py                    # FastAPI server (/health, /api/demo, /api/analyze)
│   ├── requirements.txt             # strands-agents, fastapi, boto3, opencv-python-headless
│   ├── .env.example                 # Optional AWS S3 / Bedrock environment template
│   ├── tools/
│   │   ├── s3_transcribe.py         # Amazon S3 upload + Transcribe (hi-IN/en-IN) + parser
│   │   └── frame_align.py           # OpenCV/ffmpeg keyframe extractor + timestamp aligner
│   └── sample_data/
│       ├── gajar_halwa_demo.json    # Pre-synced Dadi's Gajar ka Halwa Hinglish transcript
│       └── frames/                  # 7 cohesive winter-kitchen kadhai keyframes
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── UploadZone.tsx       # Instant Demo CTA + Video upload / transcript paste
│   │   │   ├── AgentPipelineLog.tsx # Live S3 → Transcribe → Keyframes → Strands stepper
│   │   │   ├── SyncedRecipeView.tsx # Side-by-side timeline + Before→After visual cards
│   │   │   └── AwsArchitecture.tsx  # "How AWS Powers This" modal with live /health pills
│   │   ├── App.tsx
│   │   ├── api.ts
│   │   ├── types.ts
│   │   └── index.css                # Warm winter-kitchen design system (cream/saffron/espresso)
│   ├── vite.config.ts
│   └── package.json
└── README.md
```

---

## Run Locally

### 1. Backend (FastAPI + Strands Agents)

**Windows PowerShell:**
```powershell
python -m venv backend\.venv
backend\.venv\Scripts\pip.exe install -r backend\requirements.txt
backend\.venv\Scripts\uvicorn.exe server:app --app-dir backend --reload --port 8000
```

**macOS / Linux:**
```bash
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
backend/.venv/bin/uvicorn server:app --app-dir backend --reload --port 8000
```

Health check: `http://127.0.0.1:8000/health`

### 2. Frontend (Vite + React + Tailwind CSS)

```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:5173`** and click **"Launch Dadi's Gajar ka Halwa Demo"**!

---

## Optional: Enable Live AWS Services

Copy `backend/.env.example` to `backend/.env` and set your credentials (`aws configure` or environment variables):

```env
AWS_REGION=ap-south-1
AWS_S3_BUCKET=your-andaaz-se-bucket
USE_AWS_BEDROCK=false
BEDROCK_MODEL_ID=anthropic.claude-3-5-sonnet-20241022-v2:0
```

- With `AWS_S3_BUCKET` + credentials set: uploading a video uploads media & extracted keyframes to **Amazon S3** and launches an **Amazon Transcribe** multi-language (`hi-IN`, `en-IN`) job when no transcript is pasted.
- With `USE_AWS_BEDROCK=true` (and Bedrock model access enabled): invokes a live **Strands `Agent`** on Amazon Bedrock to write the beginner coaching summary.

---

## Deploy Frontend to AWS Amplify

1. Push this repo to GitHub.
2. In **AWS Amplify Console**, choose **Create new app → GitHub**, select the repository, and set the app root directory to `frontend`.
3. Build settings (auto-detected for Vite):
   - Build command: `npm run build`
   - Output directory: `dist`
4. Point API calls (`/api`, `/health`) to your deployed FastAPI backend URL (e.g., AWS App Runner, EC2, or Lambda + Mangum).

---

## Suggested 3-Minute Demo Script

- **0:00 – 0:30 (Story):** Open the landing screen. Explain Dadi's *"thoda sa ghee"* and *"jab tak rang badal na jaye"* problem for students away from home in winter.
- **0:30 – 0:55 (Launch):** Click **Launch Dadi's Gajar ka Halwa Demo**. Narrate the live `S3 → Transcribe → Keyframes → Strands Agents` stepper.
- **0:55 – 2:00 (Synced Core Feature):** Click `[01:42]` in the Hinglish transcript — highlight how **Before `[00:48]` (Raw Matte)** → **After `[01:42]` (Glossy Bhuna)** jumps into view. Toggle **"Only Andaaz Moments"**, inspect a keyframe lightbox, start a step countdown timer, and click **Play Tour**.
- **2:00 – 2:35 (Custom Live Flow & AWS Panel):** Open **How AWS Powers This** to show the S3/Transcribe/Strands architecture + live `/health` status, then briefly mention custom video upload (OpenCV keyframe extraction + optional S3/Transcribe) and the **Masala Chai** one-click sample.
- **2:35 – 2:55 (Close):** Scroll to the **Andaaz Decoder Cheat Sheet** — preserving family kitchen wisdom for first-time cooks.
