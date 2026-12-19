"""Amazon S3 upload, Amazon Transcribe (hi-IN / en-IN), and local transcript parsing helpers."""

from __future__ import annotations

import importlib.util
import json
import os
import re
import time
import urllib.request
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from .frame_align import format_timestamp


def get_aws_status() -> dict[str, Any]:
    """Report transparent AWS & Strands SDK readiness without guessing credentials."""
    region = os.getenv("AWS_REGION", "ap-south-1")
    bucket = os.getenv("AWS_S3_BUCKET", "").strip()
    use_bedrock = os.getenv("USE_AWS_BEDROCK", "false").lower() in {"1", "true", "yes"}
    bedrock_model = os.getenv("BEDROCK_MODEL_ID", "anthropic.claude-3-5-sonnet-20241022-v2:0")
    has_creds = bool(
        (os.getenv("AWS_ACCESS_KEY_ID") and os.getenv("AWS_SECRET_ACCESS_KEY"))
        or os.getenv("AWS_PROFILE")
        or os.getenv("AWS_WEB_IDENTITY_TOKEN_FILE")
    )
    strands_installed = importlib.util.find_spec("strands") is not None
    neural_tts_available = importlib.util.find_spec("edge_tts") is not None
    use_polly = os.getenv("USE_AWS_POLLY", "true").lower() not in {"0", "false", "no"}

    return {
        "region": region,
        "s3_bucket": bucket or None,
        "aws_credentials_detected": has_creds,
        "aws_s3_configured": bool(bucket and has_creds),
        "aws_transcribe_configured": bool(bucket and has_creds),
        "aws_bedrock_enabled": bool(use_bedrock and has_creds),
        "aws_polly_configured": bool(has_creds and use_polly),
        "neural_tts_available": neural_tts_available,
        "bedrock_model_id": bedrock_model,
        "strands_sdk_installed": strands_installed,
    }


def upload_file_to_s3(local_path: str, s3_key: str, content_type: str = "video/mp4") -> dict[str, str]:
    """Upload a local cooking video or extracted keyframe image to Amazon S3."""
    bucket = os.getenv("AWS_S3_BUCKET", "").strip()
    region = os.getenv("AWS_REGION", "ap-south-1")
    if not bucket:
        raise ValueError("AWS_S3_BUCKET is not configured.")

    s3 = boto3.client("s3", region_name=region)
    s3.upload_file(
        Filename=local_path,
        Bucket=bucket,
        Key=s3_key,
        ExtraArgs={"ContentType": content_type},
    )
    s3_uri = f"s3://{bucket}/{s3_key}"
    return {
        "bucket": bucket,
        "key": s3_key,
        "region": region,
        "s3_uri": s3_uri,
    }


def _normalize_transcribe_payload(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Convert Amazon Transcribe JSON output into timestamped segments."""
    results = payload.get("results", {})
    audio_segments = results.get("audio_segments", [])
    segments: list[dict[str, Any]] = []

    if audio_segments:
        for idx, seg in enumerate(audio_segments, start=1):
            start_sec = float(seg.get("start_time", 0.0))
            end_sec = float(seg.get("end_time", start_sec + 5.0))
            text = str(seg.get("transcript", "")).strip()
            if not text:
                continue
            segments.append(
                {
                    "id": f"seg-{idx:02d}",
                    "start_sec": round(start_sec, 1),
                    "end_sec": round(end_sec, 1),
                    "timestamp_label": format_timestamp(start_sec),
                    "speaker": seg.get("speaker_label") or "Cook",
                    "text_hinglish": text,
                    "text_english": text,
                }
            )
        return segments

    # Fallback: group word-level items into ~8-second chunks
    items = results.get("items", [])
    chunk_words: list[str] = []
    chunk_start: float | None = None
    chunk_end: float = 0.0
    idx = 1

    for item in items:
        alts = item.get("alternatives", [])
        if not alts:
            continue
        content = alts[0].get("content", "")
        if item.get("type") == "punctuation":
            if chunk_words:
                chunk_words[-1] += content
            continue
        start_time = float(item.get("start_time", chunk_end))
        end_time = float(item.get("end_time", start_time + 0.5))
        if chunk_start is None:
            chunk_start = start_time
        chunk_words.append(content)
        chunk_end = end_time
        if chunk_end - chunk_start >= 8.0 or content.endswith("."):
            segments.append(
                {
                    "id": f"seg-{idx:02d}",
                    "start_sec": round(chunk_start, 1),
                    "end_sec": round(chunk_end, 1),
                    "timestamp_label": format_timestamp(chunk_start),
                    "speaker": "Cook",
                    "text_hinglish": " ".join(chunk_words).strip(),
                    "text_english": " ".join(chunk_words).strip(),
                }
            )
            idx += 1
            chunk_words = []
            chunk_start = None

    if chunk_words and chunk_start is not None:
        segments.append(
            {
                "id": f"seg-{idx:02d}",
                "start_sec": round(chunk_start, 1),
                "end_sec": round(chunk_end, 1),
                "timestamp_label": format_timestamp(chunk_start),
                "speaker": "Cook",
                "text_hinglish": " ".join(chunk_words).strip(),
                "text_english": " ".join(chunk_words).strip(),
            }
        )

    return segments


def transcribe_video_s3(
    s3_uri: str,
    job_name: str,
    max_wait_sec: int = 180,
    poll_interval_sec: int = 4,
) -> list[dict[str, Any]]:
    """Run an Amazon Transcribe job supporting Hindi + Indian English code-switching."""
    region = os.getenv("AWS_REGION", "ap-south-1")
    transcribe = boto3.client("transcribe", region_name=region)

    ext = s3_uri.lower().rsplit(".", 1)[-1]
    media_format = ext if ext in {"mp4", "mov", "webm", "wav", "mp3", "m4a"} else "mp4"

    try:
        transcribe.start_transcription_job(
            TranscriptionJobName=job_name,
            Media={"MediaFileUri": s3_uri},
            MediaFormat=media_format,
            IdentifyMultipleLanguages=True,
            LanguageOptions=["hi-IN", "en-IN"],
        )

        elapsed = 0
        while elapsed < max_wait_sec:
            resp = transcribe.get_transcription_job(TranscriptionJobName=job_name)
            job = resp["TranscriptionJob"]
            status = job["TranscriptionJobStatus"]
            if status == "COMPLETED":
                transcript_uri = job["Transcript"]["TranscriptFileUri"]
                with urllib.request.urlopen(transcript_uri, timeout=20) as handle:
                    payload = json.loads(handle.read().decode("utf-8"))
                return _normalize_transcribe_payload(payload)
            if status == "FAILED":
                reason = job.get("FailureReason", "Unknown Transcribe error")
                raise RuntimeError(f"Amazon Transcribe failed: {reason}")
            time.sleep(poll_interval_sec)
            elapsed += poll_interval_sec

        raise TimeoutError(f"Amazon Transcribe job '{job_name}' exceeded {max_wait_sec}s.")
    except (ClientError, BotoCoreError) as exc:
        raise RuntimeError(f"AWS Transcribe error: {exc}") from exc


_TS_LINE_RE = re.compile(
    r"^\s*[\[\(]?(\d{1,2}):(\d{2})(?::(\d{2}))?[\]\)]?\s*(?:[-–—:]\s*)?(.*)$"
)


def parse_user_transcript(raw_text: str, duration_hint_sec: float | None = None, speaker: str = "Cook") -> list[dict[str, Any]]:
    """Parse pasted timestamped Hinglish/English transcript lines (or plain sentences)."""
    lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
    if not lines:
        return []

    parsed: list[dict[str, Any]] = []
    matched_any_ts = any(_TS_LINE_RE.match(line) for line in lines)

    if matched_any_ts:
        last_sec = 0.0
        for idx, line in enumerate(lines, start=1):
            match = _TS_LINE_RE.match(line)
            if match:
                g1, g2, g3, rest = match.groups()
                if g3 is not None:
                    start_sec = int(g1) * 3600 + int(g2) * 60 + int(g3)
                else:
                    start_sec = int(g1) * 60 + int(g2)
                text = rest.strip()
                last_sec = float(start_sec)
            else:
                start_sec = int(last_sec + 18)
                last_sec = float(start_sec)
                text = line
            if not text:
                continue
            parsed.append(
                {
                    "id": f"seg-{idx:02d}",
                    "start_sec": float(start_sec),
                    "end_sec": float(start_sec + 15),
                    "timestamp_label": format_timestamp(start_sec),
                    "speaker": speaker,
                    "text_hinglish": text,
                    "text_english": text,
                }
            )
    else:
        # Spread plain sentences evenly across video duration (or 20s increments)
        total = duration_hint_sec if duration_hint_sec and duration_hint_sec > 10 else max(len(lines) * 20, 60)
        step = max(total / max(len(lines), 1), 6.0)
        for idx, line in enumerate(lines, start=1):
            start_sec = round((idx - 1) * step, 1)
            parsed.append(
                {
                    "id": f"seg-{idx:02d}",
                    "start_sec": start_sec,
                    "end_sec": round(start_sec + min(step, 18.0), 1),
                    "timestamp_label": format_timestamp(start_sec),
                    "speaker": speaker,
                    "text_hinglish": line,
                    "text_english": line,
                }
            )

    # Fix end_sec cleanly to precede the next segment
    for i in range(len(parsed) - 1):
        parsed[i]["end_sec"] = max(parsed[i]["start_sec"] + 2.0, parsed[i + 1]["start_sec"] - 1.0)

    return parsed
