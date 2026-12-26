"""Tests for packaging & return order video storage and auto-cleanup."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

import packaging_storage
from main import app


def _patch_storage(monkeypatch, tmp_path: Path):
    videos_dir = tmp_path / "packaging_videos"
    metadata_file = tmp_path / "packaging_videos.json"
    monkeypatch.setattr(packaging_storage, "DEFAULT_VIDEOS_DIR", videos_dir)
    monkeypatch.setattr(packaging_storage, "DEFAULT_METADATA_FILE", metadata_file)

    import routers.packaging as packaging_router

    # Ensure router functions use patched defaults via wrapper or module attributes
    monkeypatch.setattr(
        packaging_router,
        "list_videos",
        lambda **kw: packaging_storage.list_videos(**kw, metadata_file=metadata_file),
    )
    monkeypatch.setattr(
        packaging_router,
        "save_video",
        lambda **kw: packaging_storage.save_video(
            **kw, videos_dir=videos_dir, metadata_file=metadata_file
        ),
    )
    monkeypatch.setattr(
        packaging_router,
        "get_video_by_id",
        lambda video_id: packaging_storage.get_video_by_id(
            video_id, videos_dir=videos_dir, metadata_file=metadata_file
        ),
    )
    monkeypatch.setattr(
        packaging_router,
        "delete_video",
        lambda video_id: packaging_storage.delete_video(
            video_id, videos_dir=videos_dir, metadata_file=metadata_file
        ),
    )
    monkeypatch.setattr(
        packaging_router,
        "delete_videos_for_order",
        lambda **kw: packaging_storage.delete_videos_for_order(
            **kw, videos_dir=videos_dir, metadata_file=metadata_file
        ),
    )
    monkeypatch.setattr(
        packaging_router,
        "reconcile_orders_cleanup",
        lambda **kw: packaging_storage.reconcile_orders_cleanup(
            **kw, videos_dir=videos_dir, metadata_file=metadata_file
        ),
    )
    return videos_dir, metadata_file


def test_upload_list_stream_and_delete_packaging_video(monkeypatch, tmp_path):
    videos_dir, _ = _patch_storage(monkeypatch, tmp_path)
    client = TestClient(app)

    fake_mp4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    resp = client.post(
        "/api/packaging/videos/upload",
        data={
            "order_id": "MEE-77412098",
            "video_type": "pack",
            "business_name": "TestBiz",
            "notes": "Packed securely",
        },
        files={"file": ("pack_clip.mp4", fake_mp4, "video/mp4")},
    )
    assert resp.status_code == 200
    video = resp.json()["video"]
    assert video["order_id"] == "MEE-77412098"
    assert video["video_type"] == "pack"
    assert video["notes"] == "Packed securely"
    assert (videos_dir / video["stored_filename"]).exists()

    # List filtered by order_id
    list_resp = client.get("/api/packaging/videos", params={"order_id": "MEE-77412098"})
    assert list_resp.status_code == 200
    assert len(list_resp.json()["videos"]) == 1

    # Stream video
    stream_resp = client.get(f"/api/packaging/videos/{video['id']}/stream")
    assert stream_resp.status_code == 200
    assert stream_resp.content == fake_mp4

    # Delete video
    del_resp = client.delete(f"/api/packaging/videos/{video['id']}")
    assert del_resp.status_code == 200
    assert not (videos_dir / video["stored_filename"]).exists()


def test_auto_delete_on_delivered_correct_return_and_return_resolved(monkeypatch, tmp_path):
    videos_dir, _ = _patch_storage(monkeypatch, tmp_path)
    client = TestClient(app)
    fake_mp4 = b"\x00\x00\x00\x18ftypmp42"

    orders_to_seed = [
        ("ORD-DELIVERED", "pack"),
        ("ORD-CORRECT-RET", "return"),
        ("ORD-RESOLVED-RET", "return"),
        ("ORD-ACTIVE-PACK", "pack"),
        ("ORD-ACTIVE-RET", "return"),
    ]
    created = {}
    for order_id, vtype in orders_to_seed:
        r = client.post(
            "/api/packaging/videos/upload",
            data={"order_id": order_id, "video_type": vtype, "business_name": "TestBiz"},
            files={"file": (f"{order_id}.mp4", fake_mp4, "video/mp4")},
        )
        assert r.status_code == 200
        created[order_id] = r.json()["video"]

    reconcile_resp = client.post(
        "/api/packaging/reconcile",
        json={
            "business_name": "TestBiz",
            "orders": [
                {"order_id": "ORD-DELIVERED", "status": "delivered", "return_status": None},
                {
                    "order_id": "ORD-CORRECT-RET",
                    "status": "customer_return",
                    "return_status": "correct_return",
                },
                {
                    "order_id": "ORD-RESOLVED-RET",
                    "status": "rto",
                    "return_status": "return_resolved",
                },
                {"order_id": "ORD-ACTIVE-PACK", "status": "shipped", "return_status": None},
                {
                    "order_id": "ORD-ACTIVE-RET",
                    "status": "customer_return",
                    "return_status": "in_transit",
                },
            ],
        },
    )
    assert reconcile_resp.status_code == 200
    body = reconcile_resp.json()
    assert body["deleted_count"] == 3
    assert set(body["deleted_order_ids"]) == {
        "ORD-DELIVERED",
        "ORD-CORRECT-RET",
        "ORD-RESOLVED-RET",
    }

    # Verify files for resolved/delivered orders are deleted on disk
    for oid in ("ORD-DELIVERED", "ORD-CORRECT-RET", "ORD-RESOLVED-RET"):
        assert not (videos_dir / created[oid]["stored_filename"]).exists()

    # Verify active orders still retain their videos
    for oid in ("ORD-ACTIVE-PACK", "ORD-ACTIVE-RET"):
        assert (videos_dir / created[oid]["stored_filename"]).exists()

    remaining = client.get("/api/packaging/videos", params={"business_name": "TestBiz"}).json()[
        "videos"
    ]
    assert {v["order_id"] for v in remaining} == {"ORD-ACTIVE-PACK", "ORD-ACTIVE-RET"}


def test_rejects_non_video_upload(monkeypatch, tmp_path):
    _patch_storage(monkeypatch, tmp_path)
    client = TestClient(app)

    resp = client.post(
        "/api/packaging/videos/upload",
        data={"order_id": "ORD-1", "video_type": "pack"},
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert resp.status_code == 400


def test_mobile_capture_session_page_and_upload(monkeypatch, tmp_path):
    import ssl
    import urllib.request

    videos_dir, metadata_file = _patch_storage(monkeypatch, tmp_path)
    import mobile_capture

    monkeypatch.setattr(mobile_capture, "DEFAULT_CERTS_DIR", tmp_path / "certs")
    monkeypatch.setattr(
        mobile_capture,
        "save_video",
        lambda **kw: packaging_storage.save_video(
            **kw, videos_dir=videos_dir, metadata_file=metadata_file
        ),
    )

    # Start server on an ephemeral port (0) so it never conflicts with a running instance
    monkeypatch.setattr(mobile_capture, "_SERVER_INSTANCE", None)
    monkeypatch.setattr(mobile_capture, "_SERVER_THREAD", None)
    scheme, port, _ = mobile_capture.ensure_mobile_capture_server(port=0)

    client = TestClient(app)
    sess_resp = client.post(
        "/api/packaging/record-session",
        json={
            "order_id": "MEE-MOBILE-1",
            "video_type": "pack",
            "business_name": "TestBiz",
            "order_title": "Test Saree",
            "sku": "SKU-1",
            "channel": "Meesho",
        },
    )
    assert sess_resp.status_code == 200
    sess_data = sess_resp.json()
    assert sess_data["qr_data_uri"].startswith("data:image/svg+xml;base64,")
    session_id = sess_data["session"]["session_id"]
    local_url = f"{scheme}://127.0.0.1:{port}/record/{session_id}"

    ssl_ctx = ssl._create_unverified_context() if scheme == "https" else None

    # Fetch hosted mobile camera web page
    with urllib.request.urlopen(local_url, context=ssl_ctx) as r:
        assert r.status == 200
        page_html = r.read().decode("utf-8")
        assert "MEE-MOBILE-1" in page_html
        assert "Start Recording" in page_html

    # Desktop sends 'start' command
    cmd_resp = client.post(
        f"/api/packaging/record-session/{session_id}/command",
        json={"action": "start"},
    )
    assert cmd_resp.status_code == 200
    assert cmd_resp.json()["session"]["desired_action"] == "start"

    # Phone posts a preview frame and receives the 'start' command
    frame_req = urllib.request.Request(
        f"{local_url}/frame",
        data=b"\xff\xd8\xff\xe0fake-jpeg",
        method="POST",
        headers={"Content-Type": "image/jpeg"},
    )
    with urllib.request.urlopen(frame_req, context=ssl_ctx) as r:
        assert r.status == 200
        import json

        frame_ack = json.loads(r.read().decode("utf-8"))
        assert frame_ack["desired_action"] == "start"

    # Verify phone_connected and latest_frame are tracked
    seq, frame_bytes, _ = mobile_capture.get_mobile_capture_frame(session_id)
    assert seq == 1
    assert frame_bytes == b"\xff\xd8\xff\xe0fake-jpeg"
    assert client.get(f"/api/packaging/record-session/{session_id}").json()["session"][
        "phone_connected"
    ] is True

    # Upload recorded video from mobile page
    fake_video = b"\x1a\x45\xdf\xa3fake-webm-video"
    req = urllib.request.Request(
        f"{local_url}/upload",
        data=fake_video,
        method="POST",
        headers={
            "Content-Type": "video/webm",
            "X-Filename": "phone_clip.webm",
            "X-Notes": "Recorded%20on%20phone",
        },
    )
    with urllib.request.urlopen(req, context=ssl_ctx) as r:
        assert r.status == 200

    # Verify desktop polling endpoint sees the uploaded video and session stays active
    poll_resp = client.get(f"/api/packaging/record-session/{session_id}")
    assert poll_resp.status_code == 200
    poll_sess = poll_resp.json()["session"]
    assert poll_sess["status"] == "active"
    assert poll_sess["recording_state"] == "ready"
    assert poll_sess["upload_seq"] == 1
    assert poll_sess["uploaded_video"]["order_id"] == "MEE-MOBILE-1"
    assert (videos_dir / poll_sess["uploaded_video"]["stored_filename"]).exists()

    # Retarget the same connected phone session to a second order (Return Video)
    retarget_resp = client.post(
        f"/api/packaging/record-session/{session_id}/target",
        json={
            "order_id": "ORD-MOBILE-2",
            "video_type": "return",
            "business_name": "TestBiz",
            "order_title": "Return Shoes",
            "sku": "SKU-2",
            "channel": "Flipkart",
        },
    )
    assert retarget_resp.status_code == 200
    assert retarget_resp.json()["session"]["order_id"] == "ORD-MOBILE-2"
    assert retarget_resp.json()["session"]["video_type"] == "return"

    # Upload second video on the same phone session
    req2 = urllib.request.Request(
        f"{local_url}/upload",
        data=fake_video,
        method="POST",
        headers={"Content-Type": "video/webm", "X-Filename": "phone_clip_2.webm"},
    )
    with urllib.request.urlopen(req2, context=ssl_ctx) as r:
        assert r.status == 200

    poll2 = client.get(f"/api/packaging/record-session/{session_id}").json()["session"]
    assert poll2["upload_seq"] == 2
    assert poll2["uploaded_video"]["order_id"] == "ORD-MOBILE-2"
    assert poll2["uploaded_video"]["video_type"] == "return"

    # Disconnect session
    del_sess = client.delete(f"/api/packaging/record-session/{session_id}")
    assert del_sess.status_code == 200
    assert del_sess.json()["session"]["status"] == "cancelled"


def test_custom_folder_and_order_id_subfolders(monkeypatch, tmp_path: Path):
    custom_dir = tmp_path / "CustomPackagingVideos"
    settings_file = tmp_path / "packaging_settings.json"
    metadata_file = tmp_path / "packaging_videos.json"

    monkeypatch.setattr(packaging_storage, "DEFAULT_SETTINGS_FILE", settings_file)
    monkeypatch.setattr(packaging_storage, "DEFAULT_METADATA_FILE", metadata_file)

    import routers.packaging as packaging_router

    monkeypatch.setattr(
        packaging_router,
        "get_packaging_settings",
        lambda: packaging_storage.get_packaging_settings(settings_file=settings_file),
    )
    monkeypatch.setattr(
        packaging_router,
        "set_packaging_videos_dir",
        lambda d: packaging_storage.set_packaging_videos_dir(d, settings_file=settings_file),
    )

    client = TestClient(app)

    # Set custom folder via API
    put_resp = client.put("/api/packaging/settings", json={"videos_dir": str(custom_dir)})
    assert put_resp.status_code == 200
    assert put_resp.json()["videos_dir"] == str(custom_dir)
    assert put_resp.json()["is_custom"] is True

    # Save a video using resolved settings (without passing videos_dir explicitly)
    rec = packaging_storage.save_video(
        order_id="ORD-9988",
        video_type="pack",
        filename="clip.mp4",
        content_type="video/mp4",
        data_bytes=b"fake-mp4-bytes",
        videos_dir=Path(
            packaging_storage.get_packaging_settings(settings_file=settings_file)["videos_dir"]
        ),
        metadata_file=metadata_file,
    )

    expected_order_dir = custom_dir / "ORD-9988"
    assert expected_order_dir.is_dir()
    saved_file = Path(rec["stored_path"])
    assert saved_file.parent == expected_order_dir
    assert saved_file.exists()

    # Deleting the video cleans up the empty order subfolder
    deleted = packaging_storage.delete_video(
        rec["id"], videos_dir=custom_dir, metadata_file=metadata_file
    )
    assert deleted is not None
    assert not saved_file.exists()
    assert not expected_order_dir.exists()

