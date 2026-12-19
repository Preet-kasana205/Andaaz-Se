"""FastAPI backend for Andaaz Se (Winter Hacks — WeMakeDevs x AWS Bharat Builds Tour)."""

from __future__ import annotations

import json
import os
import re
import time
import uuid
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from agent import run_andaaz_pipeline
from tools.frame_align import extract_keyframes_from_video, format_timestamp, probe_video_duration
from tools.s3_transcribe import (
    get_aws_status,
    parse_user_transcript,
    transcribe_video_s3,
    upload_file_to_s3,
)
from tools.voice_tts import synthesize_hinglish_speech

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

SAMPLE_DATA_PATH = BASE_DIR / "sample_data" / "gajar_halwa_demo.json"
DEMO_FRAMES_DIR = BASE_DIR / "sample_data" / "frames"
UPLOADS_DIR = BASE_DIR / "uploads"
UPLOAD_FRAMES_DIR = UPLOADS_DIR / "frames"

# Ensure static directories exist on boot
DEMO_FRAMES_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_FRAMES_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(
    title="Andaaz Se API",
    description="Converts instinctive Hinglish cooking videos & transcripts into visual-checkpoint recipes using Strands Agents.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Voice-Engine", "X-Voice-Name"],
)

# Serve demo keyframes, uploaded videos, and extracted frames
app.mount("/api/frames/demo", StaticFiles(directory=str(DEMO_FRAMES_DIR)), name="demo-frames")
app.mount("/api/frames/uploads", StaticFiles(directory=str(UPLOAD_FRAMES_DIR)), name="upload-frames")
app.mount("/api/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")


def _safe_filename(name: str) -> str:
    base = Path(name).name
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", base)
    return cleaned or "cooking_video.mp4"


def _load_demo_payload() -> dict[str, Any]:
    if not SAMPLE_DATA_PATH.exists():
        raise HTTPException(status_code=500, detail="Demo dataset missing in backend/sample_data/.")
    with SAMPLE_DATA_PATH.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def _fallback_hinglish_transcript_for_duration(duration_sec: float, cook_name: str) -> list[dict[str, Any]]:
    """Transparent placeholder timeline when a video is uploaded without AWS Transcribe or pasted transcript."""
    total = max(duration_sec, 60.0)
    anchors = [0.0, 0.18, 0.40, 0.65, 0.85]
    lines = [
        "Sabse pehle kadhai garam karke thoda sa desi ghee daal do jab tak khushboo na aa jaye.",
        "Ab main ingredient daal ke ghee mein bhoono jab tak rang badal na jaye.",
        "Itna doodh ya paani kaafi hai ki ingredients bas halka sa doob jayein.",
        "Beech-beech mein chalate raho jab tak daanedaar ya gaadha na ho jaye.",
        "Aakhir mein swaad anusaar season karo aur jab kadhai chhodne lage toh gas band kar do.",
    ]
    segments: list[dict[str, Any]] = []
    for idx, (ratio, line) in enumerate(zip(anchors, lines), start=1):
        ts = round(total * ratio, 1)
        end_ts = round(total * anchors[idx], 1) - 0.5 if idx < len(anchors) else round(total, 1)
        segments.append(
            {
                "id": f"seg-{idx:02d}",
                "start_sec": ts,
                "end_sec": max(ts + 2.0, end_ts),
                "timestamp_label": format_timestamp(ts),
                "speaker": cook_name,
                "text_hinglish": line,
                "text_english": "(Placeholder prompt — configure AWS Transcribe or paste your transcript for exact speech text.)",
            }
        )
    return segments


@app.get("/health")
def health() -> dict[str, Any]:
    aws = get_aws_status()
    return {
        "status": "ok",
        "service": "andaaz-se-backend",
        "demo_ready": SAMPLE_DATA_PATH.exists(),
        "demo_frames_count": len(list(DEMO_FRAMES_DIR.glob("*.png"))),
        "aws": aws,
    }


def _execute_demo() -> dict[str, Any]:
    demo = _load_demo_payload()
    meta = demo["meta"]
    transcript = demo["transcript"]
    keyframes = demo["keyframes"]
    demo_steps_meta = demo.get("demo_steps_meta", [])

    ingest_logs = [
        {
            "stage": "s3_ingest",
            "title": "Load Cooking Media & Frame Index",
            "aws_service": "Amazon S3 (Demo Snapshot)",
            "tool_name": "s3_demo_snapshot",
            "status": "completed",
            "duration_ms": 14,
            "mode": "demo",
            "summary": (
                f"Loaded Dadi's Gajar ka Halwa package ({len(keyframes)} curated keyframes, "
                f"{format_timestamp(meta['duration_sec'])} timeline) mirroring {meta['s3_video_uri']}."
            ),
        },
        {
            "stage": "transcribe",
            "title": "Load Timestamped Hinglish Transcript",
            "aws_service": "Amazon Transcribe (Pre-synced Sample)",
            "tool_name": "transcribe_hi_en_sample",
            "status": "completed",
            "duration_ms": 19,
            "mode": "demo",
            "summary": (
                f"Loaded {len(transcript)} pre-synced Hindi/English (hi-IN/en-IN) segments "
                "ready for instant Strands Agent alignment."
            ),
        },
        {
            "stage": "frame_extract",
            "title": "Index Keyframe Visual Checkpoints",
            "aws_service": "OpenCV / Frame Index",
            "tool_name": "frame_index",
            "status": "completed",
            "duration_ms": 22,
            "mode": "demo",
            "summary": f"Prepared {len(keyframes)} keyframe stills covering ghee bloom → bhuna → khoya → final pan release.",
        },
    ]

    return run_andaaz_pipeline(
        meta=meta,
        transcript=transcript,
        keyframes=keyframes,
        ingest_logs=ingest_logs,
        demo_steps_meta=demo_steps_meta,
        execution_mode="demo",
    )


@app.get("/api/demo")
def get_demo() -> dict[str, Any]:
    return _execute_demo()


@app.post("/api/demo")
def post_demo() -> dict[str, Any]:
    return _execute_demo()


class SpeakRequest(BaseModel):
    text: str
    voice_style: str = "neerja"


@app.post("/api/speak")
async def speak_step(req: SpeakRequest) -> Response:
    """Synthesize natural Hinglish step narration via Polly Kajal Neural or free edge-tts neural voices."""
    if not req.text or not req.text.strip():
        raise HTTPException(status_code=400, detail="Speech text cannot be empty.")

    try:
        mp3_bytes, engine, voice_name = await synthesize_hinglish_speech(
            text=req.text,
            voice_style=req.voice_style,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Neural TTS unavailable ({str(exc)[:140]}). Frontend should fall back to browser speech.",
        ) from exc

    return Response(
        content=mp3_bytes,
        media_type="audio/mpeg",
        headers={
            "X-Voice-Engine": engine,
            "X-Voice-Name": voice_name,
            "Cache-Control": "public, max-age=3600",
        },
    )


@app.post("/api/analyze")
async def analyze_recipe(
    video: UploadFile | None = File(default=None),
    transcript_text: str = Form(default=""),
    recipe_title: str = Form(default="Family Kitchen Recipe"),
    cook_name: str = Form(default="Home Cook"),
) -> dict[str, Any]:
    """Analyze a real uploaded cooking video and/or pasted Hinglish/English transcript."""
    has_video = bool(video and video.filename)
    cleaned_transcript = transcript_text.strip()

    if not has_video and not cleaned_transcript:
        raise HTTPException(
            status_code=400,
            detail="Please upload a cooking video file or paste a Hinglish/English transcript to analyze.",
        )

    aws = get_aws_status()
    run_id = uuid.uuid4().hex[:8]
    ingest_logs: list[dict[str, Any]] = []
    video_url: str | None = None
    s3_video_uri: str | None = None
    duration_sec = 0.0
    transcript: list[dict[str, Any]] = []
    keyframes: list[dict[str, Any]] = []
    execution_mode = "local_analysis"

    # Save uploaded video locally (for OpenCV extraction + HTML5 playback + optional S3 upload)
    local_video_path: Path | None = None
    if has_video and video and video.filename:
        safe_name = f"{run_id}_{_safe_filename(video.filename)}"
        local_video_path = UPLOADS_DIR / safe_name
        content = await video.read()
        if not content:
            raise HTTPException(status_code=400, detail="Uploaded video file is empty.")
        local_video_path.write_bytes(content)
        video_url = f"/api/uploads/{safe_name}"
        duration_sec = probe_video_duration(str(local_video_path))

        # Step 1: S3 upload (live if configured, otherwise transparent local staging)
        if aws["aws_s3_configured"]:
            t0 = time.perf_counter()
            try:
                s3_key = f"uploads/{run_id}/{safe_name}"
                s3_info = upload_file_to_s3(
                    str(local_video_path),
                    s3_key=s3_key,
                    content_type=video.content_type or "video/mp4",
                )
                s3_video_uri = s3_info["s3_uri"]
                execution_mode = "aws_live"
                ingest_logs.append(
                    {
                        "stage": "s3_ingest",
                        "title": "Upload Video to Amazon S3",
                        "aws_service": "Amazon S3",
                        "tool_name": "upload_file_to_s3",
                        "status": "completed",
                        "duration_ms": max(1, int((time.perf_counter() - t0) * 1000)),
                        "mode": "aws_live",
                        "summary": f"Uploaded {len(content) // 1024} KB video to {s3_video_uri}.",
                    }
                )
            except Exception as exc:
                ingest_logs.append(
                    {
                        "stage": "s3_ingest",
                        "title": "S3 Upload Failed — Using Local Copy",
                        "aws_service": "Amazon S3",
                        "tool_name": "upload_file_to_s3",
                        "status": "fallback",
                        "duration_ms": max(1, int((time.perf_counter() - t0) * 1000)),
                        "mode": "local_tool",
                        "summary": f"S3 upload failed ({str(exc)[:100]}); continued with local video.",
                    }
                )
        else:
            ingest_logs.append(
                {
                    "stage": "s3_ingest",
                    "title": "Stage Video Locally (S3 Not Configured)",
                    "aws_service": "Amazon S3 (Optional)",
                    "tool_name": "local_upload_stage",
                    "status": "completed",
                    "duration_ms": 12,
                    "mode": "local_tool",
                    "summary": f"Saved {len(content) // 1024} KB video locally for OpenCV keyframe extraction. Set AWS_S3_BUCKET to enable S3.",
                }
            )
    else:
        ingest_logs.append(
            {
                "stage": "s3_ingest",
                "title": "Transcript-Only Input Received",
                "aws_service": "Direct Input",
                "tool_name": "text_ingest",
                "status": "completed",
                "duration_ms": 4,
                "mode": "local_tool",
                "summary": "No video uploaded — processing pasted Hinglish/English transcript directly.",
            }
        )

    # Step 2: Transcript acquisition (User pasted > AWS Transcribe > transparent duration anchors)
    if cleaned_transcript:
        t_tr = time.perf_counter()
        transcript = parse_user_transcript(cleaned_transcript, duration_hint_sec=duration_sec or None, speaker=cook_name)
        ingest_logs.append(
            {
                "stage": "transcribe",
                "title": "Parse Timestamped Transcript",
                "aws_service": "Transcript Parser",
                "tool_name": "parse_user_transcript",
                "status": "completed",
                "duration_ms": max(1, int((time.perf_counter() - t_tr) * 1000)),
                "mode": "local_tool",
                "summary": f"Parsed {len(transcript)} Hinglish/English segments from your submitted transcript.",
            }
        )
    elif s3_video_uri and aws["aws_transcribe_configured"]:
        t_tr = time.perf_counter()
        try:
            job_name = f"andaaz-se-{run_id}"
            transcript = transcribe_video_s3(s3_video_uri, job_name=job_name)
            execution_mode = "aws_live"
            ingest_logs.append(
                {
                    "stage": "transcribe",
                    "title": "Transcribe Speech (hi-IN / en-IN)",
                    "aws_service": "Amazon Transcribe",
                    "tool_name": "transcribe_video_s3",
                    "status": "completed",
                    "duration_ms": max(1, int((time.perf_counter() - t_tr) * 1000)),
                    "mode": "aws_live",
                    "summary": f"Amazon Transcribe generated {len(transcript)} timestamped segments.",
                }
            )
        except Exception as exc:
            transcript = _fallback_hinglish_transcript_for_duration(duration_sec, cook_name)
            ingest_logs.append(
                {
                    "stage": "transcribe",
                    "title": "Transcribe Fallback Applied",
                    "aws_service": "Amazon Transcribe",
                    "tool_name": "transcribe_video_s3",
                    "status": "fallback",
                    "duration_ms": max(1, int((time.perf_counter() - t_tr) * 1000)),
                    "mode": "local_tool",
                    "summary": f"Transcribe error ({str(exc)[:100]}); using duration-mapped starter prompts.",
                }
            )
    else:
        transcript = _fallback_hinglish_transcript_for_duration(duration_sec, cook_name)
        ingest_logs.append(
            {
                "stage": "transcribe",
                "title": "Mapped Starter Hinglish Timeline",
                "aws_service": "Amazon Transcribe (Not Configured)",
                "tool_name": "duration_anchor_prompts",
                "status": "fallback",
                "duration_ms": 6,
                "mode": "local_tool",
                "summary": "No transcript pasted and AWS Transcribe not configured; mapped 5 starter Hinglish cue timestamps to your video's duration.",
            }
        )

    # Step 3: Extract real keyframes from uploaded video (if provided)
    target_timestamps = [float(seg["start_sec"]) for seg in transcript]
    if local_video_path is not None:
        t_kf = time.perf_counter()
        run_frame_dir = UPLOAD_FRAMES_DIR / run_id
        keyframes, kf_meta = extract_keyframes_from_video(
            video_path=str(local_video_path),
            timestamps_sec=target_timestamps,
            output_dir=str(run_frame_dir),
            url_prefix=f"/api/frames/uploads/{run_id}",
            s3_prefix=f"uploads/{run_id}/frames" if aws["aws_s3_configured"] else None,
        )
        if kf_meta.get("duration_sec", 0) > 0:
            duration_sec = float(kf_meta["duration_sec"])

        # Mirror extracted frames to S3 when live AWS is configured
        if aws["aws_s3_configured"] and keyframes:
            uploaded_frames = 0
            for kf in keyframes:
                if kf.get("local_path") and kf.get("s3_key"):
                    try:
                        s3_f = upload_file_to_s3(kf["local_path"], kf["s3_key"], content_type="image/jpeg")
                        kf["s3_key"] = s3_f["s3_uri"]
                        uploaded_frames += 1
                    except Exception:
                        pass
            if uploaded_frames:
                kf_meta["note"] += f" Uploaded {uploaded_frames} frames to S3."

        ingest_logs.append(
            {
                "stage": "frame_extract",
                "title": "Extract Keyframes at Transcript Timestamps",
                "aws_service": f"OpenCV / {kf_meta['method'].upper()}",
                "tool_name": "extract_keyframes_from_video",
                "status": "completed" if keyframes else "fallback",
                "duration_ms": max(1, int((time.perf_counter() - t_kf) * 1000)),
                "mode": "aws_live" if aws["aws_s3_configured"] and keyframes else "local_tool",
                "summary": kf_meta["note"],
            }
        )
    else:
        ingest_logs.append(
            {
                "stage": "frame_extract",
                "title": "Keyframe Extraction Skipped (No Video)",
                "aws_service": "OpenCV (Idle)",
                "tool_name": "extract_keyframes_from_video",
                "status": "completed",
                "duration_ms": 2,
                "mode": "local_tool",
                "summary": "Upload an MP4/MOV/WebM alongside the transcript to extract visual cue thumbnails automatically.",
            }
        )

    if not duration_sec:
        duration_sec = max((float(s["end_sec"]) for s in transcript), default=60.0)

    meta = {
        "id": f"custom-{run_id}",
        "title": recipe_title.strip() or "Family Kitchen Recipe",
        "subtitle": "Structured from submitted cooking commentary & video timestamps",
        "cook_name": cook_name.strip() or "Home Cook",
        "location": "Your Kitchen",
        "season": "Winter Edition",
        "servings": "Family batch",
        "total_time_minutes": max(10, int(round(duration_sec / 60)) + 10),
        "duration_sec": round(duration_sec, 1),
        "source_type": "upload" if has_video else "transcript",
        "video_url": video_url,
        "s3_video_uri": s3_video_uri,
        "disclaimer": (
            "Live AWS S3 + Transcribe pipeline executed."
            if execution_mode == "aws_live"
            else "Analyzed locally using Strands Agents @tool pipeline (and OpenCV keyframe extraction when video was uploaded). Configure AWS credentials to enable S3/Transcribe/Bedrock."
        ),
    }

    return run_andaaz_pipeline(
        meta=meta,
        transcript=transcript,
        keyframes=keyframes,
        ingest_logs=ingest_logs,
        execution_mode=execution_mode,
    )
