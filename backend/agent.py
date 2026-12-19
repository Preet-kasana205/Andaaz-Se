"""Strands Agents workflow orchestrator for Andaaz Se.

Coordinates three @tool functions:
1. detect_andaaz_phrases    - Detects instinctive Hinglish/Hindi/English cooking phrases.
2. align_visual_keyframes   - Maps timestamped phrases to extracted video keyframes (+ Before -> After pairs).
3. build_structured_recipe  - Produces structured recipe steps, visual checkpoints, and an andaaz glossary.

Uses AWS open-source `strands-agents` (Agent + @tool). When USE_AWS_BEDROCK=true and AWS credentials are
available, a live Strands Agent powered by Amazon Bedrock orchestrates the tools. In Instant Demo Mode or
when Bedrock is not configured, the same Strands @tool functions execute locally with zero-fail reliability.
"""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any

from tools.frame_align import align_detections_to_frames, format_timestamp

try:
    from strands import Agent, tool

    STRANDS_AVAILABLE = True
except Exception:  # pragma: no cover - fallback only if SDK fails to import
    STRANDS_AVAILABLE = False

    def tool(fn):  # type: ignore[misc]
        return fn

    Agent = None  # type: ignore[assignment]


# Curated bilingual lexicon of instinctive Indian cooking phrases (Hinglish + English)
ANDAAZ_LEXICON: list[dict[str, str]] = [
    {
        "pattern": r"\bthoda\s+sa\s+desi\s+ghee\b",
        "phrase": "thoda sa desi ghee",
        "category": "quantity_instinct",
        "english_meaning": "a little clarified butter",
        "suggested_range": "2–3 tbsp (30–45 g)",
        "cue_hint": "Thin shimmering pool coating the base of the kadhai",
    },
    {
        "pattern": r"\bhalka\s+sa\s+ek\s+chammach\s+ghee\b",
        "phrase": "halka sa ek chammach ghee",
        "category": "quantity_instinct",
        "english_meaning": "a light spoonful of finishing ghee",
        "suggested_range": "1 level tbsp (15 g)",
        "cue_hint": "Adds a glossy aroma right before turning off the gas",
    },
    {
        "pattern": r"\bthoda\s+sa\b|\bthodi\s+si\b|\bthoda\b",
        "phrase": "thoda sa",
        "category": "quantity_instinct",
        "english_meaning": "a small amount / pinch-to-spoonful",
        "suggested_range": "1–2 tbsp (or ½ tsp for spices)",
        "cue_hint": "Start smaller, taste, and adjust upward",
    },
    {
        "pattern": r"\bhalka\s+sa\b|\bhalki\s+si\b",
        "phrase": "halka sa",
        "category": "quantity_instinct",
        "english_meaning": "lightly / gently",
        "suggested_range": "½–1 tbsp or low simmer",
        "cue_hint": "Subtle touch — stop before deep browning",
    },
    {
        "pattern": r"\bandaaz\s+se\b|\bandaze\s+se\b",
        "phrase": "andaaz se",
        "category": "quantity_instinct",
        "english_meaning": "by instinct / eyeball it",
        "suggested_range": "¾–1 cup (adjust to taste)",
        "cue_hint": "Taste after dissolving before adding more",
    },
    {
        "pattern": r"\bitna\s+doodh\s+kaafi\s+hai\b",
        "phrase": "itna doodh kaafi hai",
        "category": "visual_doneness_cue",
        "english_meaning": "this much milk is enough",
        "suggested_range": "Add gradually until level / shade matches",
        "cue_hint": "Stop pouring once the milk meets the reference level or target color",
    },
    {
        "pattern": r"\bkaafi\s+hai\b|\bitna\b",
        "phrase": "itna / kaafi hai",
        "category": "quantity_instinct",
        "english_meaning": "this much is enough",
        "suggested_range": "Match the reference frame level",
        "cue_hint": "Judge height relative to the ingredients in the pan",
    },
    {
        "pattern": r"\bjab\s+tak\s+rang\s+badal\s+na\s+jaye\b|\brang\s+badal\b",
        "phrase": "jab tak rang badal na jaye",
        "category": "visual_doneness_cue",
        "english_meaning": "until the color transforms",
        "suggested_range": "Check color shift on medium-low heat",
        "cue_hint": "Pause when the ingredient deepens noticeably from its raw/starting shade",
    },
    {
        "pattern": r"\bjab\s+tak\s+khushboo\s+na\s+aa\s+jaye\b|\bkhushboo\b",
        "phrase": "jab tak khushboo na aa jaye",
        "category": "visual_doneness_cue",
        "english_meaning": "until fragrant",
        "suggested_range": "30–60 sec gentle heat",
        "cue_hint": "Stop as soon as warm spice aroma rises — before anything browns or burns",
    },
    {
        "pattern": r"\bdoodh\s+bilkul\s+sookh\s+ke\s+daanedaar\s+ho\s+jaye\b|\bdaanedaar\b",
        "phrase": "doodh bilkul sookh ke daanedaar ho jaye",
        "category": "visual_doneness_cue",
        "english_meaning": "until milk reduces into grainy khoya curds",
        "suggested_range": "18–22 min simmering",
        "cue_hint": "No free liquid left; soft white milk solids cling to orange strands",
    },
    {
        "pattern": r"\bgeela\s+aur\s+chamakdaar\b|\bchamakdaar\b",
        "phrase": "geela aur chamakdaar",
        "category": "visual_doneness_cue",
        "english_meaning": "glossy and slightly loosened",
        "suggested_range": "1–2 min after sugar melts",
        "cue_hint": "Syrupy ruby-amber shine — normal temporary stage after sugar",
    },
    {
        "pattern": r"\bkadhai\s+chhodne\s+lage\b|\bkinare\s+se\s+halka\s+ghee\b",
        "phrase": "kadhai chhodne lage",
        "category": "visual_doneness_cue",
        "english_meaning": "mixture cleanly releases from the pan sides",
        "suggested_range": "4–6 min final bhunai",
        "cue_hint": "Halwa gathers into a cohesive mound with faint ghee glistening on the edge",
    },
    {
        "pattern": r"\bchutki\s+bhar\b|\ba\s+pinch\b",
        "phrase": "chutki bhar / a pinch",
        "category": "quantity_instinct",
        "english_meaning": "a pinch between thumb and index finger",
        "suggested_range": "⅛–¼ tsp",
        "cue_hint": "Light dusting evenly across the surface",
    },
    {
        "pattern": r"\bmutthi\s+bhar\b|\ba\s+handful\b",
        "phrase": "mutthi bhar / a handful",
        "category": "quantity_instinct",
        "english_meaning": "one loose handful",
        "suggested_range": "¼–⅓ cup (25–40 g)",
        "cue_hint": "A single cupped palm of nuts or leaves",
    },
    {
        "pattern": r"\bswaad\s+anusaar\b|\bto\s+taste\b",
        "phrase": "swaad anusaar / to taste",
        "category": "quantity_instinct",
        "english_meaning": "season to taste",
        "suggested_range": "Start light, taste warm, then adjust",
        "cue_hint": "Add ~75% first and fine-tune the final 25% after tasting",
    },
    {
        "pattern": r"\buntil\s+it\s+(?:changes\s+color|thickens|turns\s+golden|leaves\s+the\s+pan)\b",
        "phrase": "visual doneness cue",
        "category": "visual_doneness_cue",
        "english_meaning": "stop when the texture/color matches",
        "suggested_range": "Check visual frame before advancing",
        "cue_hint": "Compare side-by-side against the reference keyframe",
    },
]


def _scan_segment_phrases(text: str) -> list[dict[str, str]]:
    """Detect all instinctive andaaz phrases inside a single transcript line."""
    found: list[dict[str, str]] = []
    seen_spans: list[tuple[int, int]] = []

    for rule in ANDAAZ_LEXICON:
        match = re.search(rule["pattern"], text, flags=re.IGNORECASE)
        if not match:
            continue
        span = match.span()
        # Avoid double-counting overlapping substrings (prefer longer specific rules first)
        if any(not (span[1] <= s[0] or span[0] >= s[1]) for s in seen_spans):
            continue
        seen_spans.append(span)
        found.append(
            {
                "matched_text": match.group(0),
                "phrase": rule["phrase"],
                "category": rule["category"],
                "english_meaning": rule["english_meaning"],
                "suggested_range": rule["suggested_range"],
                "cue_hint": rule["cue_hint"],
            }
        )
    return found


@tool
def detect_andaaz_phrases(transcript_json: str) -> str:
    """Scan timestamped Hinglish/Hindi/English transcript segments for instinctive cooking phrases.

    Args:
        transcript_json: JSON list of timestamped transcript segments.
    Returns:
        JSON string containing annotated detections and phrase summary counts.
    """
    segments: list[dict[str, Any]] = json.loads(transcript_json)
    detections: list[dict[str, Any]] = []
    total_phrases = 0

    for seg in segments:
        text = str(seg.get("text_hinglish") or seg.get("text_english") or "")
        phrases = _scan_segment_phrases(text)
        total_phrases += len(phrases)
        detections.append(
            {
                "segment_id": seg.get("id"),
                "timestamp_sec": float(seg.get("start_sec", 0.0)),
                "timestamp_label": seg.get("timestamp_label") or format_timestamp(float(seg.get("start_sec", 0.0))),
                "speaker": seg.get("speaker", "Cook"),
                "text_hinglish": seg.get("text_hinglish", text),
                "text_english": seg.get("text_english", text),
                "phrases": phrases,
            }
        )

    return json.dumps(
        {
            "total_segments": len(segments),
            "total_andaaz_phrases": total_phrases,
            "detections": detections,
        },
        ensure_ascii=False,
    )


@tool
def align_visual_keyframes(detections_json: str, keyframes_json: str) -> str:
    """Align detected andaaz transcript timestamps with extracted video keyframes and Before->After pairs.

    Args:
        detections_json: JSON output list of detections from detect_andaaz_phrases.
        keyframes_json: JSON list of keyframe metadata dicts with timestamp_sec and url.
    Returns:
        JSON string with aligned keyframe and Before->After visual checkpoint mappings.
    """
    parsed = json.loads(detections_json)
    detections = parsed["detections"] if isinstance(parsed, dict) and "detections" in parsed else parsed
    keyframes: list[dict[str, Any]] = json.loads(keyframes_json)

    # Keep only moments that carry andaaz phrases or represent major visual keyframes
    key_ts = {round(float(kf.get("timestamp_sec", 0.0)), 1) for kf in keyframes}
    anchor_detections = [
        det
        for det in detections
        if det.get("phrases") or round(float(det.get("timestamp_sec", -1)), 1) in key_ts
    ]
    if not anchor_detections:
        anchor_detections = detections[:6]

    alignments = align_detections_to_frames(anchor_detections, keyframes)
    return json.dumps({"alignments": alignments}, ensure_ascii=False)


def _derive_step_title(text: str, idx: int) -> str:
    """Create a concise readable title for custom non-demo transcripts."""
    cleaned = re.sub(r"\s+", " ", text).strip().rstrip(".,!")
    words = cleaned.split()
    if not words:
        return f"Cooking Step {idx}"
    snippet = " ".join(words[:6])
    return snippet + ("…" if len(words) > 6 else "")


@tool
def build_structured_recipe(meta_json: str, alignments_json: str, demo_steps_meta_json: str = "[]") -> str:
    """Build the final structured recipe JSON with visual checkpoints and an andaaz glossary.

    Args:
        meta_json: JSON recipe metadata object.
        alignments_json: JSON output from align_visual_keyframes.
        demo_steps_meta_json: Optional JSON list of rich curated step hints for the built-in demo.
    Returns:
        JSON string with ordered recipe steps and decoded andaaz glossary entries.
    """
    meta: dict[str, Any] = json.loads(meta_json)
    parsed_align = json.loads(alignments_json)
    alignments = (
        parsed_align["alignments"]
        if isinstance(parsed_align, dict) and "alignments" in parsed_align
        else parsed_align
    )
    demo_steps_meta: list[dict[str, Any]] = json.loads(demo_steps_meta_json or "[]")
    curated_by_ts = {int(round(float(s["timestamp_sec"]))): s for s in demo_steps_meta}

    steps: list[dict[str, Any]] = []
    glossary_seen: set[str] = set()
    andaaz_glossary: list[dict[str, Any]] = []

    # When demo curated metadata is available, select the 7 exact anchor moments cleanly
    if curated_by_ts:
        chosen: list[dict[str, Any]] = []
        used_ts: set[int] = set()
        for al in alignments:
            ts_int = int(round(float(al.get("timestamp_sec", 0))))
            if ts_int in curated_by_ts and ts_int not in used_ts:
                chosen.append(al)
                used_ts.add(ts_int)
        # Ensure we didn't drop any curated anchor that had no phrase match
        for ts_int, c_meta in sorted(curated_by_ts.items()):
            if ts_int not in used_ts:
                chosen.append(
                    {
                        "segment_id": f"curated-{ts_int}",
                        "timestamp_sec": float(ts_int),
                        "timestamp_label": format_timestamp(ts_int),
                        "speaker": meta.get("cook_name", "Dadi"),
                        "text_hinglish": c_meta.get("action_instruction", ""),
                        "text_english": c_meta.get("action_instruction", ""),
                        "phrases": [],
                        "cue_frame": None,
                        "before_frame": None,
                        "after_frame": None,
                        "alignment_delta_sec": None,
                    }
                )
        chosen.sort(key=lambda item: float(item.get("timestamp_sec", 0.0)))
    else:
        chosen = alignments

    for idx, item in enumerate(chosen, start=1):
        ts_sec = float(item.get("timestamp_sec", 0.0))
        ts_int = int(round(ts_sec))
        curated = curated_by_ts.get(ts_int, {})
        phrases = item.get("phrases", [])

        first_phrase = phrases[0] if phrases else None
        estimated_qty = curated.get("estimated_quantity") or (
            first_phrase["suggested_range"] if first_phrase else "Follow cook's visual cue"
        )
        watch_for = curated.get("watch_for") or (
            first_phrase["cue_hint"]
            if first_phrase
            else "Match the color, steam, and pan consistency shown in the aligned frame."
        )

        # Pair explicit Before -> After for key visual transformation moments
        cue_frame = item.get("cue_frame")
        before_frame = item.get("before_frame")
        after_frame = item.get("after_frame")

        if curated and cue_frame and not (before_frame and after_frame):
            if cue_frame.get("role") == "after":
                after_frame = cue_frame

        steps.append(
            {
                "step_number": idx,
                "title": curated.get("title") or _derive_step_title(item.get("text_hinglish", ""), idx),
                "timestamp_sec": ts_sec,
                "timestamp_label": item.get("timestamp_label") or format_timestamp(ts_sec),
                "dadi_quote": item.get("text_hinglish", ""),
                "english_meaning": item.get("text_english", item.get("text_hinglish", "")),
                "andaaz_phrases": phrases,
                "estimated_quantity": estimated_qty,
                "duration_minutes": int(curated.get("duration_minutes", max(2, 2 + (idx % 4)))),
                "heat_level": curated.get("heat_level", "Medium-Low"),
                "action_instruction": curated.get("action_instruction")
                or item.get("text_english")
                or item.get("text_hinglish", ""),
                "visual_checkpoint": {
                    "watch_for": watch_for,
                    "cue_frame": cue_frame,
                    "before_frame": before_frame,
                    "after_frame": after_frame,
                    "alignment_delta_sec": item.get("alignment_delta_sec"),
                },
                "beginner_tip": curated.get("beginner_tip")
                or "Pause at this timestamp and compare texture before moving to the next ingredient.",
                "is_andaaz_moment": bool(phrases) or bool(before_frame and after_frame),
            }
        )

        for phrase in phrases:
            key = phrase["phrase"].lower()
            if key in glossary_seen:
                continue
            glossary_seen.add(key)
            andaaz_glossary.append(
                {
                    "phrase": phrase["matched_text"],
                    "canonical": phrase["phrase"],
                    "category": phrase["category"],
                    "english_meaning": phrase["english_meaning"],
                    "suggested_range": phrase["suggested_range"],
                    "cue_hint": phrase["cue_hint"],
                    "timestamp_sec": ts_sec,
                    "timestamp_label": item.get("timestamp_label") or format_timestamp(ts_sec),
                }
            )

    return json.dumps(
        {
            "steps": steps,
            "andaaz_glossary": andaaz_glossary,
            "stats": {
                "step_count": len(steps),
                "andaaz_phrases_decoded": len(andaaz_glossary),
                "visual_pairs_count": sum(
                    1
                    for s in steps
                    if s["visual_checkpoint"].get("before_frame")
                    and s["visual_checkpoint"].get("after_frame")
                ),
            },
        },
        ensure_ascii=False,
    )


def _attach_transcript_highlights(
    transcript: list[dict[str, Any]],
    detections: list[dict[str, Any]],
    steps: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Enrich every transcript segment with matched andaaz phrases and its linked recipe step number."""
    det_by_id = {d.get("segment_id"): d for d in detections}
    enriched: list[dict[str, Any]] = []

    for seg in transcript:
        seg_ts = float(seg.get("start_sec", 0.0))
        det = det_by_id.get(seg.get("id"))
        phrases = det.get("phrases", []) if det else []

        # Link to closest recipe step at or before this timestamp
        linked_step = None
        if steps:
            candidates = [s for s in steps if s["timestamp_sec"] <= seg_ts + 2.0]
            target = candidates[-1] if candidates else steps[0]
            linked_step = target["step_number"]

        enriched.append(
            {
                **seg,
                "andaaz_phrases": phrases,
                "is_andaaz_moment": bool(phrases),
                "linked_step_number": linked_step,
            }
        )

    return enriched


def _maybe_run_bedrock_strands_agent(
    meta: dict[str, Any],
    transcript: list[dict[str, Any]],
    keyframes: list[dict[str, Any]],
) -> tuple[str | None, str | None]:
    """Optionally invoke a real Strands Agent backed by Amazon Bedrock when enabled."""
    use_bedrock = os.getenv("USE_AWS_BEDROCK", "false").lower() in {"1", "true", "yes"}
    if not use_bedrock or not STRANDS_AVAILABLE or Agent is None:
        return None, None

    model_id = os.getenv("BEDROCK_MODEL_ID", "anthropic.claude-3-5-sonnet-20241022-v2:0")
    try:
        agent = Agent(
            model=model_id,
            system_prompt=(
                "You are Andaaz Se, a compassionate culinary assistant that converts a grandmother's "
                "instinctive Hinglish cooking instructions into clear visual-checkpoint recipes. "
                "Call detect_andaaz_phrases, align_visual_keyframes, and build_structured_recipe, "
                "then write a warm 2-sentence summary note for a first-time student cook."
            ),
            tools=[detect_andaaz_phrases, align_visual_keyframes, build_structured_recipe],
        )
        prompt = (
            f"Analyze recipe '{meta.get('title', 'Home Recipe')}' with "
            f"{len(transcript)} timestamped segments and {len(keyframes)} keyframes. "
            f"Transcript sample: {json.dumps(transcript[:4], ensure_ascii=False)}"
        )
        result = agent(prompt)
        return str(result).strip(), None
    except Exception as exc:
        return None, str(exc)


def run_andaaz_pipeline(
    meta: dict[str, Any],
    transcript: list[dict[str, Any]],
    keyframes: list[dict[str, Any]],
    ingest_logs: list[dict[str, Any]] | None = None,
    demo_steps_meta: list[dict[str, Any]] | None = None,
    execution_mode: str = "demo",
) -> dict[str, Any]:
    """Execute the complete Strands Agents tool pipeline and return UI-ready recipe JSON."""
    pipeline_log: list[dict[str, Any]] = list(ingest_logs or [])

    # Tool 1: Detect instinctive andaaz phrases
    t0 = time.perf_counter()
    detect_json = detect_andaaz_phrases(json.dumps(transcript, ensure_ascii=False))
    detect_data = json.loads(detect_json)
    dt1 = max(1, int((time.perf_counter() - t0) * 1000))
    pipeline_log.append(
        {
            "stage": "agent_detect",
            "title": "Detect Instinctive 'Andaaz' Phrases",
            "aws_service": "Strands Agents (@tool)",
            "tool_name": "detect_andaaz_phrases",
            "status": "completed",
            "duration_ms": dt1,
            "mode": "local_tool",
            "summary": (
                f"Scanned {detect_data['total_segments']} Hinglish/English segments and flagged "
                f"{detect_data['total_andaaz_phrases']} instinctive quantity & visual-doneness cues."
            ),
        }
    )

    # Tool 2: Align detections with extracted video keyframes
    t1 = time.perf_counter()
    align_json = align_visual_keyframes(detect_json, json.dumps(keyframes, ensure_ascii=False))
    align_data = json.loads(align_json)
    dt2 = max(1, int((time.perf_counter() - t1) * 1000))
    pipeline_log.append(
        {
            "stage": "agent_align",
            "title": "Align Transcript Timestamps to Video Keyframes",
            "aws_service": "Strands Agents (@tool)",
            "tool_name": "align_visual_keyframes",
            "status": "completed",
            "duration_ms": dt2,
            "mode": "local_tool",
            "summary": (
                f"Aligned {len(align_data['alignments'])} anchor moments against "
                f"{len(keyframes)} timestamped keyframes with Before -> After state pairing."
            ),
        }
    )

    # Tool 3: Build structured recipe JSON
    t2 = time.perf_counter()
    recipe_json = build_structured_recipe(
        json.dumps(meta, ensure_ascii=False),
        align_json,
        json.dumps(demo_steps_meta or [], ensure_ascii=False),
    )
    recipe_data = json.loads(recipe_json)
    dt3 = max(1, int((time.perf_counter() - t2) * 1000))
    pipeline_log.append(
        {
            "stage": "agent_build",
            "title": "Generate Visual-Checkpoint Recipe JSON",
            "aws_service": "Strands Agents (@tool)",
            "tool_name": "build_structured_recipe",
            "status": "completed",
            "duration_ms": dt3,
            "mode": "local_tool",
            "summary": (
                f"Built {recipe_data['stats']['step_count']} structured cooking steps, "
                f"{recipe_data['stats']['visual_pairs_count']} Before -> After visual comparisons, "
                f"and {recipe_data['stats']['andaaz_phrases_decoded']} decoded glossary cues."
            ),
        }
    )

    # Optional Bedrock Strands Agent reasoning note (only when USE_AWS_BEDROCK=true)
    bedrock_note, bedrock_err = _maybe_run_bedrock_strands_agent(meta, transcript, keyframes)
    if bedrock_note:
        pipeline_log.append(
            {
                "stage": "bedrock_refine",
                "title": "Amazon Bedrock Strands Summary",
                "aws_service": "Amazon Bedrock + Strands Agent",
                "tool_name": "Agent(tools=[...])",
                "status": "completed",
                "duration_ms": 0,
                "mode": "aws_live",
                "summary": "Generated warm beginner coaching note via live Amazon Bedrock Strands Agent.",
            }
        )
    elif bedrock_err:
        pipeline_log.append(
            {
                "stage": "bedrock_refine",
                "title": "Amazon Bedrock Optional Pass Skipped",
                "aws_service": "Amazon Bedrock",
                "tool_name": "Agent(tools=[...])",
                "status": "fallback",
                "duration_ms": 0,
                "mode": "local_tool",
                "summary": f"Bedrock unavailable ({bedrock_err[:120]}); returned deterministic Strands @tool output cleanly.",
            }
        )

    enriched_transcript = _attach_transcript_highlights(
        transcript, detect_data["detections"], recipe_data["steps"]
    )

    # Strip internal local paths before sending over HTTP
    public_keyframes = [
        {k: v for k, v in kf.items() if k != "local_path"} for kf in keyframes
    ]

    default_coach_note = (
        "Focus on the visual checkpoints before pouring milk or adding sugar — Dadi cooks by color, sheen, and pan release rather than the clock."
        if execution_mode == "demo"
        else f"Focus on the highlighted andaaz cues from {meta.get('cook_name', 'the cook')} — match color, aroma, and consistency visually before advancing each step."
    )

    return {
        "execution_mode": execution_mode,
        "strands_sdk_installed": STRANDS_AVAILABLE,
        "meta": meta,
        "coach_note": bedrock_note or default_coach_note,
        "transcript": enriched_transcript,
        "keyframes": public_keyframes,
        "steps": recipe_data["steps"],
        "andaaz_glossary": recipe_data["andaaz_glossary"],
        "stats": recipe_data["stats"],
        "pipeline_log": pipeline_log,
    }
