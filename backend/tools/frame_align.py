"""Extract video keyframes via OpenCV (with ffmpeg fallback) and align them to transcript timestamps."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path
from typing import Any


def format_timestamp(seconds: float) -> str:
    """Format seconds as zero-padded MM:SS."""
    total = max(0, int(round(seconds)))
    mins, secs = divmod(total, 60)
    return f"{mins:02d}:{secs:02d}"


def _mean_center_hex(frame_bgr: Any) -> str:
    """Compute dominant average color hex from the center cooking region of a BGR frame."""
    h, w = frame_bgr.shape[:2]
    y0, y1 = int(h * 0.25), int(h * 0.75)
    x0, x1 = int(w * 0.25), int(w * 0.75)
    crop = frame_bgr[y0:y1, x0:x1]
    mean_bgr = crop.mean(axis=(0, 1))
    b, g, r = int(mean_bgr[0]), int(mean_bgr[1]), int(mean_bgr[2])
    return f"#{r:02X}{g:02X}{b:02X}"


def probe_video_duration(video_path: str) -> float:
    """Best-effort video duration detection using OpenCV."""
    try:
        import cv2

        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            return 0.0
        fps = cap.get(cv2.CAP_PROP_FPS) or 0.0
        frame_count = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0
        cap.release()
        if fps > 0 and frame_count > 0:
            return round(frame_count / fps, 2)
    except Exception:
        pass
    return 0.0


def extract_keyframes_from_video(
    video_path: str,
    timestamps_sec: list[float],
    output_dir: str,
    url_prefix: str,
    s3_prefix: str | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Extract real JPEG keyframes at exact transcript timestamps using OpenCV (ffmpeg fallback)."""
    os.makedirs(output_dir, exist_ok=True)
    keyframes: list[dict[str, Any]] = []
    meta: dict[str, Any] = {
        "method": "none",
        "duration_sec": 0.0,
        "extracted_count": 0,
        "note": "",
    }

    unique_ts = sorted({max(0.0, round(float(t), 1)) for t in timestamps_sec})
    if not unique_ts:
        unique_ts = [0.0]

    # Primary: OpenCV (no system ffmpeg required)
    try:
        import cv2

        cap = cv2.VideoCapture(video_path)
        if cap.isOpened():
            fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
            total_frames = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0
            duration = (total_frames / fps) if fps > 0 and total_frames > 0 else 0.0
            meta["duration_sec"] = round(duration, 1)

            for idx, ts in enumerate(unique_ts, start=1):
                target_sec = min(ts, max(duration - 0.25, 0.0)) if duration > 0.5 else ts
                cap.set(cv2.CAP_PROP_POS_MSEC, target_sec * 1000.0)
                ok, frame = cap.read()
                if not ok or frame is None:
                    continue

                # Keep thumbnails crisp and fast to serve
                h, w = frame.shape[:2]
                if w > 960:
                    scale = 960.0 / w
                    frame = cv2.resize(frame, (960, int(h * scale)), interpolation=cv2.INTER_AREA)

                filename = f"frame_{idx:02d}_{int(round(target_sec)):03d}s.jpg"
                out_path = str(Path(output_dir) / filename)
                cv2.imwrite(out_path, frame, [int(cv2.IMWRITE_JPEG_QUALITY), 86])

                s3_key = f"{s3_prefix}/{filename}" if s3_prefix else None
                keyframes.append(
                    {
                        "id": f"kf-{idx:02d}",
                        "timestamp_sec": round(target_sec, 1),
                        "timestamp_label": format_timestamp(target_sec),
                        "stage_label": f"Extracted Frame @ {format_timestamp(target_sec)}",
                        "visual_state": f"Real video frame captured at {format_timestamp(target_sec)} via OpenCV for visual cue verification.",
                        "dominant_color": _mean_center_hex(frame),
                        "url": f"{url_prefix.rstrip('/')}/{filename}",
                        "local_path": out_path,
                        "s3_key": s3_key,
                        "role": "cue",
                    }
                )
            cap.release()
            if keyframes:
                meta["method"] = "opencv"
                meta["extracted_count"] = len(keyframes)
                meta["note"] = f"Extracted {len(keyframes)} keyframes directly from the uploaded video using OpenCV."
                return keyframes, meta
    except Exception as exc:
        meta["note"] = f"OpenCV extraction skipped: {exc}"

    # Secondary fallback: ffmpeg CLI if installed on PATH
    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin:
        for idx, ts in enumerate(unique_ts, start=1):
            filename = f"frame_{idx:02d}_{int(round(ts)):03d}s.jpg"
            out_path = str(Path(output_dir) / filename)
            cmd = [
                ffmpeg_bin,
                "-y",
                "-ss",
                str(ts),
                "-i",
                video_path,
                "-frames:v",
                "1",
                "-q:v",
                "3",
                out_path,
            ]
            res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
            if res.returncode == 0 and os.path.exists(out_path):
                keyframes.append(
                    {
                        "id": f"kf-{idx:02d}",
                        "timestamp_sec": round(ts, 1),
                        "timestamp_label": format_timestamp(ts),
                        "stage_label": f"Extracted Frame @ {format_timestamp(ts)}",
                        "visual_state": f"Video frame captured at {format_timestamp(ts)} via ffmpeg.",
                        "dominant_color": "#C86B32",
                        "url": f"{url_prefix.rstrip('/')}/{filename}",
                        "local_path": out_path,
                        "s3_key": f"{s3_prefix}/{filename}" if s3_prefix else None,
                        "role": "cue",
                    }
                )
        if keyframes:
            meta["method"] = "ffmpeg"
            meta["extracted_count"] = len(keyframes)
            meta["note"] = f"Extracted {len(keyframes)} keyframes using ffmpeg."
            return keyframes, meta

    meta["note"] = meta["note"] or "No decodable video stream found; using transcript-only timeline markers."
    return keyframes, meta


def _strip_local_path(frame: dict[str, Any] | None) -> dict[str, Any] | None:
    if not frame:
        return None
    return {k: v for k, v in frame.items() if k != "local_path"}


def align_detections_to_frames(
    detections: list[dict[str, Any]],
    keyframes: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Map each detected andaaz segment to its closest keyframe + optional Before -> After state pair."""
    sorted_frames = sorted(keyframes, key=lambda f: float(f.get("timestamp_sec", 0.0)))
    alignments: list[dict[str, Any]] = []

    for idx, det in enumerate(detections):
        target_ts = float(det.get("timestamp_sec", 0.0))
        if not sorted_frames:
            alignments.append(
                {
                    **det,
                    "cue_frame": None,
                    "before_frame": None,
                    "after_frame": None,
                    "alignment_delta_sec": None,
                }
            )
            continue

        closest_pos = min(
            range(len(sorted_frames)),
            key=lambda i: abs(float(sorted_frames[i]["timestamp_sec"]) - target_ts),
        )
        closest = sorted_frames[closest_pos]
        delta = round(abs(float(closest["timestamp_sec"]) - target_ts), 1)

        has_visual_cue = any(
            phrase.get("category") == "visual_doneness_cue"
            for phrase in det.get("phrases", [])
        ) or closest.get("role") == "after"

        before_frame: dict[str, Any] | None = None
        after_frame: dict[str, Any] | None = None

        if has_visual_cue and closest_pos > 0:
            prev_frame = sorted_frames[closest_pos - 1]
            # Link Before -> After pairs for genuine visual transitions
            if prev_frame.get("id") != closest.get("id"):
                before_frame = prev_frame
                after_frame = closest

        alignments.append(
            {
                **det,
                "cue_frame": _strip_local_path(closest),
                "before_frame": _strip_local_path(before_frame),
                "after_frame": _strip_local_path(after_frame),
                "alignment_delta_sec": delta,
            }
        )

    return alignments
