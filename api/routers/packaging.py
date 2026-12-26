"""Packaging and return order video management endpoints."""

from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from mobile_capture import (
    close_mobile_capture_session,
    create_mobile_capture_session,
    get_mobile_capture_frame,
    get_mobile_capture_session,
    set_mobile_capture_command,
    set_mobile_capture_target,
)
from packaging_storage import (
    delete_video,
    delete_videos_for_order,
    get_packaging_settings,
    get_video_by_id,
    list_videos,
    reconcile_orders_cleanup,
    save_video,
    set_packaging_videos_dir,
)

router = APIRouter(prefix="/api/packaging", tags=["packaging"])


class OrderCleanupItem(BaseModel):
    order_id: str
    status: str | None = None
    return_status: str | None = None


class ReconcileCleanupRequest(BaseModel):
    orders: list[OrderCleanupItem]
    business_name: str | None = None


class CreateRecordSessionRequest(BaseModel):
    order_id: str = ""
    video_type: Literal["pack", "return"] = "pack"
    business_name: str = "default"
    order_title: str = ""
    sku: str = ""
    channel: str = ""


class RecordSessionTargetRequest(BaseModel):
    order_id: str
    video_type: Literal["pack", "return"] = "pack"
    business_name: str = "default"
    order_title: str = ""
    sku: str = ""
    channel: str = ""


class RecordSessionCommandRequest(BaseModel):
    action: Literal["start", "stop", "idle"]


class PackagingSettingsRequest(BaseModel):
    videos_dir: str | None = None


@router.get("/settings")
def read_packaging_settings():
    """Return the configured packaging video storage folder."""
    return get_packaging_settings()


@router.put("/settings")
def update_packaging_settings(payload: PackagingSettingsRequest):
    """Update or reset the packaging video storage folder."""
    try:
        return set_packaging_videos_dir(payload.videos_dir)
    except OSError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Could not use selected folder: {exc}",
        ) from exc


@router.get("/videos")
def get_packaging_videos(
    order_id: str | None = Query(default=None),
    video_type: Literal["pack", "return"] | None = Query(default=None),
    business_name: str | None = Query(default=None),
):
    """List saved packaging and return order videos."""
    videos = list_videos(
        order_id=order_id,
        video_type=video_type,
        business_name=business_name,
    )
    return {"videos": videos}


@router.post("/videos/upload")
async def upload_packaging_video(
    order_id: str = Form(...),
    video_type: Literal["pack", "return"] = Form("pack"),
    business_name: str = Form("default"),
    notes: str | None = Form(None),
    file: UploadFile = File(...),
):
    """Upload a packaging or return video and link it to an order."""
    data_bytes = await file.read()
    if not data_bytes:
        raise HTTPException(status_code=400, detail="Uploaded video file is empty.")

    content_type = file.content_type or "video/mp4"
    if not content_type.startswith("video/") and not (file.filename or "").lower().endswith(
        (".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v")
    ):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload a video file.",
        )

    record = save_video(
        order_id=order_id,
        video_type=video_type,
        filename=file.filename or "video.mp4",
        content_type=content_type,
        data_bytes=data_bytes,
        business_name=business_name,
        notes=notes,
    )
    return {"video": record}


@router.get("/videos/{video_id}/stream")
def stream_packaging_video(video_id: str):
    """Stream a saved packaging or return video for playback."""
    found = get_video_by_id(video_id)
    if not found:
        raise HTTPException(status_code=404, detail="Video not found.")
    record, path = found
    if not path.exists():
        raise HTTPException(status_code=404, detail="Video file missing on disk.")
    return FileResponse(
        path=path,
        media_type=record.get("content_type") or "video/mp4",
        filename=record.get("filename") or path.name,
    )


@router.delete("/videos/{video_id}")
def delete_packaging_video(video_id: str):
    """Delete a single saved video by ID."""
    deleted = delete_video(video_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Video not found.")
    return {"deleted": True, "video": deleted}


@router.delete("/orders/{order_id}/videos")
def delete_order_packaging_videos(
    order_id: str,
    business_name: str | None = Query(default=None),
):
    """Delete all saved videos linked to the given order ID."""
    return delete_videos_for_order(order_id=order_id, business_name=business_name)


@router.post("/reconcile")
def reconcile_packaging_videos(payload: ReconcileCleanupRequest):
    """Auto-delete videos for orders marked delivered, correct_return, or return_resolved."""
    return reconcile_orders_cleanup(
        orders=[item.model_dump() for item in payload.orders],
        business_name=payload.business_name,
    )


@router.post("/record-session")
def start_mobile_record_session(payload: CreateRecordSessionRequest):
    """Host a local web page for recording a packaging/return video from a phone camera."""
    return create_mobile_capture_session(
        order_id=payload.order_id,
        video_type=payload.video_type,
        business_name=payload.business_name,
        order_title=payload.order_title,
        sku=payload.sku,
        channel=payload.channel,
    )


@router.get("/record-session/{session_id}")
def get_mobile_record_session_status(session_id: str):
    """Poll whether a phone camera recording has been uploaded for this session."""
    session = get_mobile_capture_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Recording session not found.")
    return {"session": session}


@router.post("/record-session/{session_id}/command")
def send_mobile_record_command(session_id: str, payload: RecordSessionCommandRequest):
    """Trigger Start or Stop recording from the desktop application."""
    session = set_mobile_capture_command(session_id, payload.action)
    if not session:
        raise HTTPException(status_code=404, detail="Recording session not found.")
    return {"session": session}


@router.post("/record-session/{session_id}/target")
def retarget_mobile_record_session(session_id: str, payload: RecordSessionTargetRequest):
    """Switch the already-connected phone camera to a different order."""
    session = set_mobile_capture_target(
        session_id,
        order_id=payload.order_id,
        video_type=payload.video_type,
        business_name=payload.business_name,
        order_title=payload.order_title,
        sku=payload.sku,
        channel=payload.channel,
    )
    if not session:
        raise HTTPException(status_code=404, detail="Recording session not found.")
    return {"session": session}


@router.delete("/record-session/{session_id}")
def disconnect_mobile_record_session(session_id: str):
    """Disconnect a persistent phone camera session."""
    session = close_mobile_capture_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Recording session not found.")
    return {"session": session}


@router.get("/record-session/{session_id}/stream")
async def stream_mobile_live_preview(session_id: str, request: Request):
    """Stream live JPEG preview frames from the connected phone camera as MJPEG."""
    initial = get_mobile_capture_frame(session_id)
    if initial is None:
        raise HTTPException(status_code=404, detail="Recording session not found.")

    async def _mjpeg_generator():
        last_seq = -1
        while True:
            if await request.is_disconnected():
                break
            state = get_mobile_capture_frame(session_id)
            if state is None:
                break
            seq, frame_bytes, status = state
            if status in ("cancelled",):
                break
            if frame_bytes and seq != last_seq:
                last_seq = seq
                header = (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n"
                    + f"Content-Length: {len(frame_bytes)}\r\n\r\n".encode("ascii")
                )
                yield header + frame_bytes + b"\r\n"
            await asyncio.sleep(0.12)

    return StreamingResponse(
        _mjpeg_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )
