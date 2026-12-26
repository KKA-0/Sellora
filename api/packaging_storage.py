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
DEFAULT_SETTINGS_FILE = Path.home() / ".sellora" / "data" / "packaging_settings.json"

AUTO_DELETE_ORDER_STATUSES = {"delivered"}
AUTO_DELETE_RETURN_STATUSES = {"correct_return", "return_resolved"}

_LOCK = threading.Lock()


def _sanitize_filename(filename: str) -> str:
    """Keep a safe basename for display and extension extraction."""
    name = Path(filename or "video.mp4").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._")
    return cleaned or "video.mp4"


def _sanitize_order_dir(order_id: str) -> str:
    """Return a safe folder name for an order ID."""
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", (order_id or "").strip()).strip("._")
    return cleaned or "unknown_order"


def get_packaging_settings(
    settings_file: Path = DEFAULT_SETTINGS_FILE,
) -> dict[str, Any]:
    """Return the active packaging video storage settings."""
    configured_dir: str | None = None
    if settings_file.exists():
        try:
            data = json.loads(settings_file.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                raw_dir = data.get("videos_dir")
                if isinstance(raw_dir, str) and raw_dir.strip():
                    configured_dir = raw_dir.strip()
        except Exception:
            configured_dir = None

    active_dir = (
        Path(configured_dir).expanduser() if configured_dir else DEFAULT_VIDEOS_DIR
    )
    return {
        "videos_dir": str(active_dir),
        "is_custom": configured_dir is not None,
        "default_dir": str(DEFAULT_VIDEOS_DIR),
    }


def set_packaging_videos_dir(
    videos_dir: str | None,
    settings_file: Path = DEFAULT_SETTINGS_FILE,
) -> dict[str, Any]:
    """Persist or reset the custom packaging video storage directory."""
    cleaned = (videos_dir or "").strip()
    if cleaned:
        target = Path(cleaned).expanduser()
        target.mkdir(parents=True, exist_ok=True)
        settings_file.parent.mkdir(parents=True, exist_ok=True)
        settings_file.write_text(
            json.dumps({"videos_dir": str(target)}, indent=2),
            encoding="utf-8",
        )
    elif settings_file.exists():
        settings_file.unlink()

    return get_packaging_settings(settings_file=settings_file)


def resolve_videos_dir(
    videos_dir: Path | None = None,
    settings_file: Path = DEFAULT_SETTINGS_FILE,
) -> Path:
    """Resolve the target base directory for packaging videos."""
    if videos_dir is not None:
        return videos_dir
    return Path(get_packaging_settings(settings_file=settings_file)["videos_dir"])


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
    videos_dir: Path | None = None,
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> dict[str, Any]:
    """Save an uploaded video file to <videos_dir>/<order_id>/ and link it to an order."""
    if not order_id.strip():
        raise ValueError("order_id is required")
    if not data_bytes:
        raise ValueError("Uploaded video file is empty")

    base_dir = resolve_videos_dir(videos_dir)
    order_folder = _sanitize_order_dir(order_id)

    video_id = str(uuid.uuid4())
    safe_name = _sanitize_filename(filename)
    ext = Path(safe_name).suffix or ".mp4"
    file_name = f"{video_id}{ext}"
    stored_relpath = f"{order_folder}/{file_name}"

    order_dir = base_dir / order_folder
    order_dir.mkdir(parents=True, exist_ok=True)
    target_path = order_dir / file_name
    target_path.write_bytes(data_bytes)

    record: dict[str, Any] = {
        "id": video_id,
        "order_id": order_id.strip(),
        "business_name": (business_name or "default").strip() or "default",
        "video_type": video_type,
        "filename": safe_name,
        "stored_filename": stored_relpath,
        "stored_path": str(target_path),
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


def _resolve_record_path(record: dict[str, Any], base_dir: Path) -> Path | None:
    """Resolve the on-disk path for a saved video record."""
    stored_path_raw = record.get("stored_path")
    if isinstance(stored_path_raw, str) and stored_path_raw.strip():
        p = Path(stored_path_raw)
        if p.exists():
            return p

    stored = record.get("stored_filename")
    if isinstance(stored, str) and stored.strip():
        candidate = base_dir / stored
        if candidate.exists():
            return candidate
        return candidate
    return None


def get_video_by_id(
    video_id: str,
    videos_dir: Path | None = None,
    metadata_file: Path = DEFAULT_METADATA_FILE,
) -> tuple[dict[str, Any], Path] | None:
    """Look up a video record and its on-disk path by video_id."""
    with _LOCK:
        records = load_videos_metadata(metadata_file)

    base_dir = resolve_videos_dir(videos_dir)
    for rec in records:
        if rec.get("id") == video_id:
            path = _resolve_record_path(rec, base_dir)
            if path is not None:
                return rec, path
    return None


def _unlink_video_file(record: dict[str, Any], videos_dir: Path | None) -> None:
    """Remove the video file from disk if present, and prune empty order subfolder."""
    base_dir = resolve_videos_dir(videos_dir)
    file_path = _resolve_record_path(record, base_dir)
    if file_path is None:
        return
    if file_path.exists():
        file_path.unlink()
        parent = file_path.parent
        # Clean up empty <order_id> folder without removing the base videos directory
        if parent != base_dir and parent.exists():
            try:
                if not any(parent.iterdir()):
                    parent.rmdir()
            except OSError:
                pass


def delete_video(
    video_id: str,
    videos_dir: Path | None = None,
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
    videos_dir: Path | None = None,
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
    videos_dir: Path | None = None,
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
