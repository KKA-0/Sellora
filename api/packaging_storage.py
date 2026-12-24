"""Persistent storage and auto-cleanup for packaging & return order videos."""

from __future__ import annotations

import json
import re
import threading
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

VideoType = Literal["pack", "return"]

DEFAULT_VIDEOS_DIR = Path.home() / ".sellora" / "data" / "packaging_videos"
DEFAULT_METADATA_FILE = Path.home() / ".sellora" / "data" / "packaging_videos.json"

AUTO_DELETE_ORDER_STATUSES = {"delivered"}
AUTO_DELETE_RETURN_STATUSES = {"correct_return", "return_resolved"}

_LOCK = threading.Lock()


def _sanitize_filename(filename: str) -> str:
    """Keep a safe basename for display and extension extraction."""
    name = Path(filename or "video.mp4").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._")
    return cleaned or "video.mp4"


def should_auto_delete(
    order_status: str | None = None,
    return_status: str | None = None,
) -> bool:
    """Return True when an order's state requires deleting its saved videos."""
    norm_order = (order_status or "").strip().lower()
    norm_return = (return_status or "").strip().lower()
    return norm_order in AUTO_DELETE_ORDER_STATUSES or norm_return in AUTO_DELETE_RETURN_STATUSES


def load_videos_metadata(
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> list[dict[str, Any]]:
    """Load saved packaging video metadata records from disk."""
    if not metadata_file.exists():
        return []
    try:
        data = json.loads(metadata_file.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return data
    except Exception:
        return []
    return []


def save_videos_metadata(
    records: list[dict[str, Any]],
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> None:
    """Persist packaging video metadata records to disk."""
    metadata_file.parent.mkdir(parents=True, exist_ok=True)
    metadata_file.write_text(json.dumps(records, indent=2), encoding="utf-8")


def list_videos(
    order_id: str | None = None,
    video_type: str | None = None,
    business_name: str | None = None,
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> list[dict[str, Any]]:
    """List video records filtered by optional order_id, video_type, or business_name."""
    with _LOCK:
        records = load_videos_metadata(metadata_file)

    filtered = []
    for rec in records:
        if order_id and rec.get("order_id") != order_id:
            continue
        if video_type and rec.get("video_type") != video_type:
            continue
        if business_name and rec.get("business_name") != business_name:
            continue
        filtered.append(rec)
    return filtered


def save_video(
    *,
    order_id: str,
    video_type: VideoType,
    filename: str,
    content_type: str,
    data_bytes: bytes,
    business_name: str = "default",
    notes: str | None = None,
    videos_dir: Path = DEFAULT_VIDEOS_DIR,
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> dict[str, Any]:
    """Save an uploaded video file to disk and link it to an order."""
    if not order_id.strip():
        raise ValueError("order_id is required")
    if not data_bytes:
        raise ValueError("Uploaded video file is empty")

    video_id = str(uuid.uuid4())
    safe_name = _sanitize_filename(filename)
    ext = Path(safe_name).suffix or ".mp4"
    stored_filename = f"{video_id}{ext}"

    videos_dir.mkdir(parents=True, exist_ok=True)
    target_path = videos_dir / stored_filename
    target_path.write_bytes(data_bytes)

    record: dict[str, Any] = {
        "id": video_id,
        "order_id": order_id.strip(),
        "business_name": (business_name or "default").strip() or "default",
        "video_type": video_type,
        "filename": safe_name,
        "stored_filename": stored_filename,
        "content_type": content_type or "video/mp4",
        "size_bytes": len(data_bytes),
        "notes": notes.strip() if notes and notes.strip() else None,
        "uploaded_at": datetime.now(UTC).isoformat(),
    }

    with _LOCK:
        records = load_videos_metadata(metadata_file)
        records.insert(0, record)
        save_videos_metadata(records, metadata_file)

    return record


def get_video_by_id(
    video_id: str,
    videos_dir: Path = DEFAULT_VIDEOS_DIR,
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> tuple[dict[str, Any], Path] | None:
    """Look up a video record and its on-disk path by video_id."""
    with _LOCK:
        records = load_videos_metadata(metadata_file)

    for rec in records:
        if rec.get("id") == video_id:
            path = videos_dir / rec.get("stored_filename", "")
            return rec, path
    return None


def _unlink_video_file(record: dict[str, Any], videos_dir: Path) -> None:
    """Remove the video file from disk if present."""
    stored = record.get("stored_filename")
    if not stored:
        return
    file_path = videos_dir / stored
    if file_path.exists():
        file_path.unlink()


def delete_video(
    video_id: str,
    videos_dir: Path = DEFAULT_VIDEOS_DIR,
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> dict[str, Any] | None:
    """Delete a single saved video by ID."""
    with _LOCK:
        records = load_videos_metadata(metadata_file)
        target: dict[str, Any] | None = None
        remaining: list[dict[str, Any]] = []
        for rec in records:
            if rec.get("id") == video_id:
                target = rec
            else:
                remaining.append(rec)

        if target is None:
            return None

        _unlink_video_file(target, videos_dir)
        save_videos_metadata(remaining, metadata_file)
        return target


def delete_videos_for_order(
    order_id: str,
    business_name: str | None = None,
    videos_dir: Path = DEFAULT_VIDEOS_DIR,
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> dict[str, Any]:
    """Delete all saved videos linked to a specific order_id."""
    with _LOCK:
        records = load_videos_metadata(metadata_file)
        deleted_ids: list[str] = []
        remaining: list[dict[str, Any]] = []

        for rec in records:
            matches_order = rec.get("order_id") == order_id
            matches_biz = not business_name or rec.get("business_name") == business_name
            if matches_order and matches_biz:
                _unlink_video_file(rec, videos_dir)
                if rec.get("id"):
                    deleted_ids.append(rec["id"])
            else:
                remaining.append(rec)

        if deleted_ids:
            save_videos_metadata(remaining, metadata_file)

    return {
        "order_id": order_id,
        "deleted_count": len(deleted_ids),
        "deleted_ids": deleted_ids,
    }


def reconcile_orders_cleanup(
    orders: list[dict[str, Any]],
    business_name: str | None = None,
    videos_dir: Path = DEFAULT_VIDEOS_DIR,
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> dict[str, Any]:
    """Auto-delete saved videos for orders marked delivered, correct_return, or return_resolved."""
    order_ids_to_clean = {
        str(o.get("order_id") or "").strip()
        for o in orders
        if o.get("order_id")
        and should_auto_delete(o.get("status"), o.get("return_status"))
    }
    if not order_ids_to_clean:
        return {"deleted_count": 0, "deleted_order_ids": [], "deleted_ids": []}

    with _LOCK:
        records = load_videos_metadata(metadata_file)
        deleted_ids: list[str] = []
        deleted_order_ids: set[str] = set()
        remaining: list[dict[str, Any]] = []

        for rec in records:
            rec_order_id = rec.get("order_id")
            matches_biz = not business_name or rec.get("business_name") == business_name
            if rec_order_id in order_ids_to_clean and matches_biz:
                _unlink_video_file(rec, videos_dir)
                if rec.get("id"):
                    deleted_ids.append(rec["id"])
                if rec_order_id:
                    deleted_order_ids.add(rec_order_id)
            else:
                remaining.append(rec)

        if deleted_ids:
            save_videos_metadata(remaining, metadata_file)

    return {
        "deleted_count": len(deleted_ids),
        "deleted_order_ids": sorted(deleted_order_ids),
        "deleted_ids": deleted_ids,
    }
