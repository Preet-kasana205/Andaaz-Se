"""Hybrid Neural Hinglish TTS helper for Andaaz Se.

Tier 1: Amazon Polly (Kajal Neural — bilingual en-IN/hi-IN) when AWS credentials allow it.
Tier 2: Free neural Indian voices via edge-tts (en-IN-NeerjaExpressiveNeural -> en-IN-NeerjaNeural,
        hi-IN-SwaraNeural, en-IN-PrabhatNeural) with zero AWS keys required.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
from collections import OrderedDict
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

# LRU in-memory MP3 cache keyed by sha256(cleaned_text + voice_style)
_MAX_CACHE_ENTRIES = 64
_AUDIO_CACHE: OrderedDict[str, tuple[bytes, str, str]] = OrderedDict()

VOICE_CANDIDATES: dict[str, list[str]] = {
    "neerja": ["en-IN-NeerjaExpressiveNeural", "en-IN-NeerjaNeural"],
    "swara": ["hi-IN-SwaraNeural", "en-IN-NeerjaNeural"],
    "prabhat": ["en-IN-PrabhatNeural", "en-IN-NeerjaNeural"],
}


def _clean_text_for_hinglish_tts(text: str) -> str:
    """Expand cooking symbols and abbreviations so neural voices read them smoothly."""
    cleaned = text.strip()
    replacements: list[tuple[str, str]] = [
        ("→", " to "),
        ("–", " to "),
        ("—", ", "),
        ("~", "about "),
        ("¾", "three quarters "),
        ("⅔", "two thirds "),
        ("⅓", "one third "),
        ("½", "half "),
        ("¼", "one quarter "),
        ("⅛", "one eighth "),
        ("°C", " degrees Celsius"),
        ("°F", " degrees Fahrenheit"),
    ]
    for src, dst in replacements:
        cleaned = cleaned.replace(src, dst)

    # Expand common unit abbreviations
    cleaned = re.sub(r"\btbsp\b\.?", "tablespoons", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\btsp\b\.?", "teaspoons", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\bml\b", "milliliters", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\bkg\b", "kilogram", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\bmin\b\.?", "minutes", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"(\d)\s*g\b", r"\1 grams", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:1200]


def _cache_get(key: str) -> tuple[bytes, str, str] | None:
    item = _AUDIO_CACHE.get(key)
    if item is not None:
        _AUDIO_CACHE.move_to_end(key)
    return item


def _cache_set(key: str, value: tuple[bytes, str, str]) -> None:
    _AUDIO_CACHE[key] = value
    _AUDIO_CACHE.move_to_end(key)
    while len(_AUDIO_CACHE) > _MAX_CACHE_ENTRIES:
        _AUDIO_CACHE.popitem(last=False)


def _has_aws_credentials() -> bool:
    return bool(
        (os.getenv("AWS_ACCESS_KEY_ID") and os.getenv("AWS_SECRET_ACCESS_KEY"))
        or os.getenv("AWS_PROFILE")
        or os.getenv("AWS_WEB_IDENTITY_TOKEN_FILE")
    )


def _try_polly_sync(cleaned_text: str) -> bytes | None:
    """Attempt Amazon Polly Kajal Neural synthesis; return None on missing creds/IAM errors."""
    if not _has_aws_credentials():
        return None
    if os.getenv("USE_AWS_POLLY", "true").lower() in {"0", "false", "no"}:
        return None

    region = os.getenv("AWS_REGION", "ap-south-1")
    try:
        polly = boto3.client("polly", region_name=region)
        resp: dict[str, Any] = polly.synthesize_speech(
            Engine="neural",
            VoiceId="Kajal",
            LanguageCode="en-IN",
            OutputFormat="mp3",
            Text=cleaned_text,
        )
        stream = resp.get("AudioStream")
        if stream is None:
            return None
        audio_bytes = stream.read()
        return audio_bytes if audio_bytes and len(audio_bytes) > 500 else None
    except (ClientError, BotoCoreError, Exception):
        return None


async def _synthesize_with_edge_tts(cleaned_text: str, voice_id: str) -> bytes:
    """Stream neural MP3 chunks in memory via edge-tts."""
    import edge_tts

    communicate = edge_tts.Communicate(cleaned_text, voice_id, rate="-2%")
    buf = bytearray()
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            buf.extend(chunk["data"])
    return bytes(buf)


async def synthesize_hinglish_speech(
    text: str,
    voice_style: str = "neerja",
) -> tuple[bytes, str, str]:
    """Synthesize warm Hinglish MP3 bytes using Polly Kajal -> edge-tts neural voices."""
    cleaned = _clean_text_for_hinglish_tts(text)
    if not cleaned:
        raise ValueError("Text to synthesize cannot be empty.")

    style = voice_style.strip().lower()
    if style not in VOICE_CANDIDATES:
        style = "neerja"

    cache_key = hashlib.sha256(f"{style}:{cleaned}".encode("utf-8")).hexdigest()
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    # Tier 1: Amazon Polly Kajal Neural (only when AWS creds are present and enabled)
    polly_bytes = await asyncio.to_thread(_try_polly_sync, cleaned)
    if polly_bytes:
        result = (polly_bytes, "aws_polly", "Kajal (Neural)")
        _cache_set(cache_key, result)
        return result

    # Tier 2: Free Microsoft Neural Indian voices via edge-tts
    last_err: Exception | None = None
    for candidate_voice in VOICE_CANDIDATES[style]:
        try:
            mp3_bytes = await _synthesize_with_edge_tts(cleaned, candidate_voice)
            if len(mp3_bytes) > 500:
                result = (mp3_bytes, "edge_tts_neural", candidate_voice)
                _cache_set(cache_key, result)
                return result
        except Exception as exc:
            last_err = exc
            continue

    raise RuntimeError(f"Neural TTS synthesis failed for style '{style}': {last_err}")
