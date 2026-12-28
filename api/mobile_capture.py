"""Local HTTPS mobile camera capture server for recording packaging/return videos on a phone."""

from __future__ import annotations

import base64
import html
import io
import json
import logging
import socket
import ssl
import subprocess
import threading
import urllib.parse
import uuid
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Literal

from packaging_storage import VideoType, save_video

logger = logging.getLogger(__name__)

DEFAULT_CERTS_DIR = Path.home() / ".sellora" / "certs"
DEFAULT_CAPTURE_PORT = 8443


@dataclass
class MobileCaptureSession:
    """In-memory state for a phone camera recording session."""

    session_id: str
    order_id: str = ""
    video_type: VideoType = "pack"
    business_name: str = "default"
    order_title: str = ""
    sku: str = ""
    channel: str = ""
    status: Literal["waiting", "active", "cancelled"] = "waiting"
    phone_connected: bool = False
    recording_state: Literal[
        "waiting_phone", "ready", "recording", "uploading"
    ] = "waiting_phone"
    desired_action: Literal["idle", "start", "stop"] = "idle"
    latest_frame: bytes | None = field(default=None, repr=False)
    frame_seq: int = 0
    upload_seq: int = 0
    uploaded_video: dict[str, Any] | None = None
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data.pop("latest_frame", None)
        return data


_SESSIONS_LOCK = threading.Lock()
_SESSIONS: dict[str, MobileCaptureSession] = {}

_SERVER_LOCK = threading.Lock()
_SERVER_INSTANCE: ThreadingHTTPServer | None = None
_SERVER_THREAD: threading.Thread | None = None
_SERVER_SCHEME: str = "https"
_SERVER_PORT: int = DEFAULT_CAPTURE_PORT


def get_local_lan_ip() -> str:
    """Best-effort detection of the host machine's LAN IPv4 address."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.settimeout(0.5)
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except Exception:
        pass
    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith("127."):
            return ip
    except Exception:
        pass
    return "127.0.0.1"


def ensure_self_signed_cert(
    lan_ip: str,
    certs_dir: Path = DEFAULT_CERTS_DIR,
) -> tuple[Path, Path] | None:
    """Generate a local self-signed TLS certificate for the LAN IP if needed."""
    certs_dir.mkdir(parents=True, exist_ok=True)
    cert_path = certs_dir / "sellora-mobile.crt"
    key_path = certs_dir / "sellora-mobile.key"
    ip_marker = certs_dir / "sellora-mobile.ip"

    if (
        cert_path.exists()
        and key_path.exists()
        and ip_marker.exists()
        and ip_marker.read_text(encoding="utf-8").strip() == lan_ip
    ):
        return cert_path, key_path

    san = f"subjectAltName=IP:{lan_ip},IP:127.0.0.1,DNS:localhost"
    cmd = [
        "openssl",
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-sha256",
        "-days",
        "365",
        "-nodes",
        "-keyout",
        str(key_path),
        "-out",
        str(cert_path),
        "-subj",
        f"/CN={lan_ip}",
        "-addext",
        san,
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True)
        ip_marker.write_text(lan_ip, encoding="utf-8")
        return cert_path, key_path
    except Exception as exc:
        logger.warning("Failed to generate self-signed cert via openssl: %s", exc)
        return None


def _render_mobile_page(session: MobileCaptureSession) -> str:
    """Render a mobile-first HTML5 camera recording page for the given session."""
    order_id_esc = html.escape(session.order_id)
    title_esc = html.escape(session.order_title or "Order Item")
    sku_esc = html.escape(session.sku or "")
    channel_esc = html.escape(session.channel or "")
    mode_label = "Packing Video" if session.video_type == "pack" else "Return Unboxing Video"
    session_id_js = json.dumps(session.session_id)

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <title>Sellora Camera • {order_id_esc}</title>
  <style>
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #09090b;
      color: #fafafa;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
    }}
    header {{
      padding: 14px 16px;
      border-bottom: 1px solid #27272a;
      background: #18181b;
    }}
    .badge {{
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 3px 8px;
      border-radius: 999px;
      background: #2563eb;
      color: #fff;
    }}
    .order-id {{
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 16px;
      font-weight: 700;
      margin-top: 6px;
    }}
    .meta {{
      font-size: 12px;
      color: #a1a1aa;
      margin-top: 2px;
    }}
    main {{
      flex: 1;
      padding: 14px 16px 28px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      max-width: 560px;
      width: 100%;
      margin: 0 auto;
    }}
    .video-box {{
      position: relative;
      background: #000;
      border: 1px solid #27272a;
      border-radius: 14px;
      overflow: hidden;
      aspect-ratio: 3 / 4;
      max-height: 55vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }}
    video {{
      width: 100%;
      height: 100%;
      object-fit: cover;
      background: #000;
    }}
    .rec-pill {{
      position: absolute;
      top: 12px;
      left: 12px;
      background: rgba(220, 38, 38, 0.92);
      color: #fff;
      font-family: ui-monospace, monospace;
      font-size: 12px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      display: none;
      align-items: center;
      gap: 6px;
    }}
    .rec-dot {{
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #fff;
      animation: pulse 1s infinite;
    }}
    @keyframes pulse {{
      0%, 100% {{ opacity: 1; }}
      50% {{ opacity: 0.3; }}
    }}
    .controls {{
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }}
    button, .file-btn {{
      border: 0;
      border-radius: 12px;
      padding: 14px 16px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      text-align: center;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
    }}
    .btn-primary {{ background: #ef4444; color: #fff; grid-column: span 2; }}
    .btn-stop {{ background: #fafafa; color: #09090b; grid-column: span 2; display: none; }}
    .btn-upload {{ background: #10b981; color: #052e16; font-weight: 700; }}
    .btn-secondary {{ background: #27272a; color: #fafafa; }}
    .file-btn {{
      background: #18181b;
      color: #e4e4e7;
      border: 1px dashed #3f3f46;
      width: 100%;
    }}
    input[type="text"] {{
      width: 100%;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid #27272a;
      background: #18181b;
      color: #fafafa;
      font-size: 14px;
    }}
    .status {{
      font-size: 13px;
      padding: 10px 12px;
      border-radius: 10px;
      background: #18181b;
      border: 1px solid #27272a;
      color: #d4d4d8;
      display: none;
    }}
    .status.ok {{ border-color: #10b981; color: #6ee7b7; background: #052e16; }}
    .status.err {{ border-color: #ef4444; color: #fca5a5; background: #450a0a; }}
  </style>
</head>
<body>
  <header>
    <span id="modeBadge" class="badge">{mode_label}</span>
    <div id="orderIdLabel" class="order-id">{order_id_esc or "No order selected"}</div>
    <div id="orderMetaLabel" class="meta">{channel_esc} • {sku_esc} • {title_esc}</div>
  </header>

  <main>
    <div class="video-box">
      <video id="preview" autoplay playsinline muted></video>
      <video id="playback" controls playsinline style="display:none;"></video>
      <div id="recPill" class="rec-pill"><span class="rec-dot"></span><span id="recTimer">REC 00:00</span></div>
    </div>

    <div id="statusBox" class="status"></div>

    <input id="notesInput" type="text" placeholder="Optional note (e.g. seal intact, packed with bubble wrap)" />

    <div class="controls">
      <button id="startBtn" class="btn-primary" type="button">Start Recording</button>
      <button id="stopBtn" class="btn-stop" type="button">Stop Recording</button>
      <button id="retakeBtn" class="btn-secondary" type="button" style="display:none;">Retake</button>
      <button id="uploadBtn" class="btn-upload" type="button" style="display:none;">Upload to Order</button>
    </div>

    <label class="file-btn">
      <span>Or Record with Phone Native Camera</span>
      <input id="nativeInput" type="file" accept="video/*" capture="environment" style="display:none;" />
    </label>
  </main>

  <script>
    const SESSION_ID = {session_id_js};
    const modeBadge = document.getElementById("modeBadge");
    const orderIdLabel = document.getElementById("orderIdLabel");
    const orderMetaLabel = document.getElementById("orderMetaLabel");
    const previewEl = document.getElementById("preview");
    const playbackEl = document.getElementById("playback");
    const recPill = document.getElementById("recPill");
    const recTimer = document.getElementById("recTimer");
    const statusBox = document.getElementById("statusBox");
    const notesInput = document.getElementById("notesInput");
    const startBtn = document.getElementById("startBtn");
    const stopBtn = document.getElementById("stopBtn");
    const retakeBtn = document.getElementById("retakeBtn");
    const uploadBtn = document.getElementById("uploadBtn");
    const nativeInput = document.getElementById("nativeInput");

    let stream = null;
    let recorder = null;
    let chunks = [];
    let recordedBlob = null;
    let recordedFilename = "packaging_recording.webm";
    let timerInterval = null;
    let secondsElapsed = 0;
    let autoUploadOnStop = false;
    let frameBusy = false;
    let currentRecordingState = "waiting_phone";
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    function showStatus(msg, kind) {{
      statusBox.textContent = msg;
      statusBox.className = "status " + (kind || "");
      statusBox.style.display = "block";
    }}

    async function reportState(state, ackAction) {{
      currentRecordingState = state;
      try {{
        await fetch("/record/" + encodeURIComponent(SESSION_ID) + "/status", {{
          method: "POST",
          headers: {{ "Content-Type": "application/json" }},
          body: JSON.stringify({{ recording_state: state, ack_action: !!ackAction }})
        }});
      }} catch (e) {{}}
    }}

    function syncTargetInfo(data) {{
      if (!data) return;
      if (modeBadge) {{
        modeBadge.textContent = data.video_type === "return" ? "Return Unboxing Video" : "Packing Video";
      }}
      if (orderIdLabel) {{
        orderIdLabel.textContent = data.order_id || "Select an order on desktop";
      }}
      if (orderMetaLabel) {{
        const parts = [data.channel, data.sku, data.order_title].filter(Boolean);
        orderMetaLabel.textContent = parts.length ? parts.join(" • ") : "Waiting for order selection...";
      }}
    }}

    function handleRemoteAction(action) {{
      if (action === "start" && (!recorder || recorder.state === "inactive") && stream) {{
        autoUploadOnStop = true;
        startRecording(true);
      }} else if (action === "stop" && recorder && recorder.state === "recording") {{
        autoUploadOnStop = true;
        stopRecording(true);
      }}
    }}

    function startPreviewRelay() {{
      setInterval(() => {{
        if (frameBusy || !stream || !previewEl.videoWidth || !previewEl.videoHeight) return;
        frameBusy = true;
        const targetW = 480;
        const targetH = Math.round((previewEl.videoHeight / previewEl.videoWidth) * targetW);
        canvas.width = targetW;
        canvas.height = targetH;
        ctx.drawImage(previewEl, 0, 0, targetW, targetH);
        canvas.toBlob(async (blob) => {{
          try {{
            if (blob) {{
              const resp = await fetch("/record/" + encodeURIComponent(SESSION_ID) + "/frame", {{
                method: "POST",
                headers: {{ "Content-Type": "image/jpeg" }},
                body: blob
              }});
              if (resp.ok) {{
                const data = await resp.json();
                syncTargetInfo(data);
                handleRemoteAction(data.desired_action);
              }}
            }}
          }} catch (e) {{}} finally {{
            frameBusy = false;
          }}
        }}, "image/jpeg", 0.65);
      }}, 200);
    }}

    async function initCamera() {{
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {{
        showStatus("Live camera preview requires HTTPS. You can still use 'Or Record with Phone Native Camera' below.", "err");
        startBtn.disabled = true;
        startBtn.style.opacity = "0.5";
        return;
      }}
      try {{
        stream = await navigator.mediaDevices.getUserMedia({{
          video: {{ facingMode: {{ ideal: "environment" }}, width: {{ ideal: 1280 }}, height: {{ ideal: 720 }} }},
          audio: true
        }});
        previewEl.srcObject = stream;
        await reportState("ready", false);
        showStatus("Connected to Sellora Desktop. You can start/stop recording from desktop or phone.", "ok");
        startPreviewRelay();
      }} catch (err) {{
        showStatus("Camera permission denied or unavailable (" + err.message + "). Use the native camera button below.", "err");
        startBtn.disabled = true;
        startBtn.style.opacity = "0.5";
      }}
    }}

    function updateTimer() {{
      secondsElapsed += 1;
      const m = String(Math.floor(secondsElapsed / 60)).padStart(2, "0");
      const s = String(secondsElapsed % 60).padStart(2, "0");
      recTimer.textContent = "REC " + m + ":" + s;
    }}

    function startRecording(fromDesktop) {{
      if (!stream) return;
      chunks = [];
      recordedBlob = null;
      const candidates = ["video/mp4", "video/webm;codecs=vp8,opus", "video/webm"];
      const mimeType = candidates.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || "";
      recorder = mimeType ? new MediaRecorder(stream, {{ mimeType }}) : new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {{ if (e.data && e.data.size > 0) chunks.push(e.data); }};
      recorder.onstop = () => {{
        const finalType = recorder.mimeType || "video/webm";
        recordedBlob = new Blob(chunks, {{ type: finalType }});
        recordedFilename = finalType.includes("mp4") ? "phone_recording.mp4" : "phone_recording.webm";
        playbackEl.src = URL.createObjectURL(recordedBlob);
        previewEl.style.display = "none";
        playbackEl.style.display = "block";
        startBtn.style.display = "none";
        stopBtn.style.display = "none";
        retakeBtn.style.display = "inline-flex";
        uploadBtn.style.display = "inline-flex";
        if (autoUploadOnStop) {{
          autoUploadOnStop = false;
          uploadBlob(recordedBlob, recordedFilename);
        }}
      }};
      secondsElapsed = 0;
      recTimer.textContent = "REC 00:00";
      recPill.style.display = "inline-flex";
      timerInterval = setInterval(updateTimer, 1000);
      recorder.start(250);
      startBtn.style.display = "none";
      stopBtn.style.display = "inline-flex";
      reportState("recording", !!fromDesktop);
      showStatus(fromDesktop ? "Recording started from desktop..." : "Recording started...", "");
    }}

    function stopRecording(fromDesktop) {{
      if (timerInterval) clearInterval(timerInterval);
      recPill.style.display = "none";
      if (fromDesktop) {{
        reportState("uploading", true);
      }}
      if (recorder && recorder.state !== "inactive") recorder.stop();
    }}

    startBtn.addEventListener("click", () => {{
      autoUploadOnStop = false;
      startRecording(false);
    }});

    stopBtn.addEventListener("click", () => {{
      autoUploadOnStop = false;
      stopRecording(false);
    }});

    retakeBtn.addEventListener("click", () => {{
      recordedBlob = null;
      playbackEl.style.display = "none";
      previewEl.style.display = "block";
      retakeBtn.style.display = "none";
      uploadBtn.style.display = "none";
      startBtn.style.display = "inline-flex";
      statusBox.style.display = "none";
      reportState("ready", false);
    }});

    async function uploadBlob(blob, filename) {{
      uploadBtn.disabled = true;
      await reportState("uploading", false);
      showStatus("Uploading video to Sellora...", "");
      try {{
        const resp = await fetch("/record/" + encodeURIComponent(SESSION_ID) + "/upload", {{
          method: "POST",
          headers: {{
            "Content-Type": blob.type || "video/mp4",
            "X-Filename": filename || "phone_recording.mp4",
            "X-Notes": encodeURIComponent(notesInput.value || "")
          }},
          body: blob
        }});
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.detail || "Upload failed");
        showStatus("Saved to order " + data.video.order_id + "! Ready for next order.", "ok");
        recordedBlob = null;
        notesInput.value = "";
        playbackEl.style.display = "none";
        previewEl.style.display = "block";
        uploadBtn.style.display = "none";
        retakeBtn.style.display = "none";
        startBtn.style.display = "inline-flex";
        uploadBtn.disabled = false;
        await reportState("ready", false);
      }} catch (err) {{
        showStatus("Upload error: " + err.message, "err");
        uploadBtn.disabled = false;
        reportState("ready", false);
      }}
    }}

    uploadBtn.addEventListener("click", () => {{
      if (recordedBlob) uploadBlob(recordedBlob, recordedFilename);
    }});

    nativeInput.addEventListener("change", (e) => {{
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      recordedBlob = file;
      recordedFilename = file.name || "phone_camera.mp4";
      playbackEl.src = URL.createObjectURL(file);
      previewEl.style.display = "none";
      playbackEl.style.display = "block";
      startBtn.style.display = "none";
      stopBtn.style.display = "none";
      retakeBtn.style.display = "inline-flex";
      uploadBtn.style.display = "inline-flex";
      showStatus("Video ready (" + (file.size / 1048576).toFixed(1) + " MB). Tap 'Upload to Order'.", "");
    }});

    initCamera();
  </script>
</body>
</html>
"""


class _MobileCaptureHandler(BaseHTTPRequestHandler):
    """HTTP/HTTPS handler serving the mobile recorder page and receiving video uploads."""

    def log_message(self, format: str, *args: Any) -> None:
        logger.debug("MobileCapture: " + format, *args)

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        parts = [p for p in parsed.path.split("/") if p]
        if len(parts) == 2 and parts[0] == "record":
            session_id = parts[1]
            with _SESSIONS_LOCK:
                session = _SESSIONS.get(session_id)
            if not session:
                body = b"<h1>Recording session not found or expired.</h1>"
                self.send_response(HTTPStatus.NOT_FOUND)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            html_bytes = _render_mobile_page(session).encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html_bytes)))
            self.end_headers()
            self.wfile.write(html_bytes)
            return

        if len(parts) == 3 and parts[0] == "record" and parts[2] == "state":
            session_id = parts[1]
            with _SESSIONS_LOCK:
                session = _SESSIONS.get(session_id)
                if not session:
                    self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Session not found."})
                    return
                payload = {
                    "desired_action": session.desired_action,
                    "recording_state": session.recording_state,
                    "order_id": session.order_id,
                    "video_type": session.video_type,
                    "order_title": session.order_title,
                    "sku": session.sku,
                    "channel": session.channel,
                }
            self._send_json(HTTPStatus.OK, payload)
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Not found"})

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        parts = [p for p in parsed.path.split("/") if p]
        if len(parts) == 3 and parts[0] == "record" and parts[2] == "frame":
            session_id = parts[1]
            with _SESSIONS_LOCK:
                session = _SESSIONS.get(session_id)
            if not session:
                self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Session not found."})
                return

            try:
                content_length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                content_length = 0
            if content_length <= 0:
                self._send_json(HTTPStatus.BAD_REQUEST, {"detail": "Empty frame."})
                return

            frame_bytes = self.rfile.read(content_length)
            with _SESSIONS_LOCK:
                session.latest_frame = frame_bytes
                session.frame_seq += 1
                session.phone_connected = True
                session.status = "active"
                if session.recording_state == "waiting_phone":
                    session.recording_state = "ready"
                payload = {
                    "desired_action": session.desired_action,
                    "recording_state": session.recording_state,
                    "order_id": session.order_id,
                    "video_type": session.video_type,
                    "order_title": session.order_title,
                    "sku": session.sku,
                    "channel": session.channel,
                }

            self._send_json(HTTPStatus.OK, payload)
            return

        if len(parts) == 3 and parts[0] == "record" and parts[2] == "status":
            session_id = parts[1]
            try:
                content_length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                content_length = 0
            raw = self.rfile.read(content_length) if content_length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
            except Exception:
                body = {}

            with _SESSIONS_LOCK:
                session = _SESSIONS.get(session_id)
                if not session:
                    self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Session not found."})
                    return
                session.phone_connected = True
                new_state = body.get("recording_state")
                if new_state in ("waiting_phone", "ready", "recording", "uploading", "uploaded"):
                    session.recording_state = new_state
                if body.get("ack_action"):
                    session.desired_action = "idle"
                payload = {
                    "desired_action": session.desired_action,
                    "recording_state": session.recording_state,
                    "order_id": session.order_id,
                    "video_type": session.video_type,
                    "order_title": session.order_title,
                    "sku": session.sku,
                    "channel": session.channel,
                }
            self._send_json(HTTPStatus.OK, payload)
            return

        if len(parts) == 3 and parts[0] == "record" and parts[2] == "upload":
            session_id = parts[1]
            with _SESSIONS_LOCK:
                session = _SESSIONS.get(session_id)
            if not session:
                self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Session not found."})
                return

            try:
                content_length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                content_length = 0

            if content_length <= 0:
                self._send_json(HTTPStatus.BAD_REQUEST, {"detail": "Empty video payload."})
                return

            data_bytes = self.rfile.read(content_length)
            content_type = self.headers.get("Content-Type") or "video/mp4"
            filename = self.headers.get("X-Filename") or "phone_recording.mp4"
            raw_notes = self.headers.get("X-Notes") or ""
            notes = urllib.parse.unquote(raw_notes).strip() or "Recorded via phone camera"

            record = save_video(
                order_id=session.order_id,
                video_type=session.video_type,
                filename=filename,
                content_type=content_type,
                data_bytes=data_bytes,
                business_name=session.business_name,
                notes=notes,
            )

            with _SESSIONS_LOCK:
                session.status = "active"
                session.recording_state = "ready"
                session.desired_action = "idle"
                session.upload_seq += 1
                session.uploaded_video = record

            self._send_json(HTTPStatus.OK, {"video": record})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Not found"})


def ensure_mobile_capture_server(port: int = DEFAULT_CAPTURE_PORT) -> tuple[str, int, str]:
    """Start the local LAN mobile capture server if not already running."""
    global _SERVER_INSTANCE, _SERVER_THREAD, _SERVER_SCHEME, _SERVER_PORT

    lan_ip = get_local_lan_ip()
    with _SERVER_LOCK:
        if _SERVER_INSTANCE is not None and _SERVER_THREAD is not None and _SERVER_THREAD.is_alive():
            return _SERVER_SCHEME, _SERVER_PORT, lan_ip

        server = ThreadingHTTPServer(("0.0.0.0", port), _MobileCaptureHandler)
        scheme = "http"
        certs = ensure_self_signed_cert(lan_ip)
        if certs is not None:
            cert_path, key_path = certs
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(certfile=str(cert_path), keyfile=str(key_path))
            server.socket = ctx.wrap_socket(server.socket, server_side=True)
            scheme = "https"

        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()

        _SERVER_INSTANCE = server
        _SERVER_THREAD = thread
        _SERVER_SCHEME = scheme
        _SERVER_PORT = server.server_address[1]
        return _SERVER_SCHEME, _SERVER_PORT, lan_ip


def _generate_qr_data_uri(url: str) -> str:
    """Generate a crisp SVG QR code data URI for the given URL."""
    import qrcode
    import qrcode.image.svg

    qr = qrcode.QRCode(border=2, box_size=8)
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{b64}"


def create_mobile_capture_session(
    *,
    order_id: str,
    video_type: VideoType = "pack",
    business_name: str = "default",
    order_title: str = "",
    sku: str = "",
    channel: str = "",
) -> dict[str, Any]:
    """Create a mobile camera recording session and return its local network URL."""
    scheme, port, lan_ip = ensure_mobile_capture_server()
    session_id = uuid.uuid4().hex[:10]
    session = MobileCaptureSession(
        session_id=session_id,
        order_id=order_id.strip(),
        video_type=video_type,
        business_name=(business_name or "default").strip() or "default",
        order_title=order_title,
        sku=sku,
        channel=channel,
    )
    with _SESSIONS_LOCK:
        _SESSIONS[session_id] = session

    url = f"{scheme}://{lan_ip}:{port}/record/{session_id}"
    return {
        "session": session.to_dict(),
        "url": url,
        "local_url": f"{scheme}://127.0.0.1:{port}/record/{session_id}",
        "qr_data_uri": _generate_qr_data_uri(url),
        "scheme": scheme,
        "lan_ip": lan_ip,
        "port": port,
    }


def get_mobile_capture_session(session_id: str) -> dict[str, Any] | None:
    """Return the current state of a mobile capture session."""
    with _SESSIONS_LOCK:
        session = _SESSIONS.get(session_id)
        return session.to_dict() if session else None


def set_mobile_capture_command(
    session_id: str,
    action: Literal["idle", "start", "stop"],
) -> dict[str, Any] | None:
    """Queue a remote start/stop command from desktop for the phone camera."""
    with _SESSIONS_LOCK:
        session = _SESSIONS.get(session_id)
        if not session:
            return None
        session.desired_action = action
        return session.to_dict()


def set_mobile_capture_target(
    session_id: str,
    *,
    order_id: str,
    video_type: VideoType = "pack",
    business_name: str = "default",
    order_title: str = "",
    sku: str = "",
    channel: str = "",
) -> dict[str, Any] | None:
    """Retarget an already-connected phone camera session to another order."""
    with _SESSIONS_LOCK:
        session = _SESSIONS.get(session_id)
        if not session:
            return None
        session.order_id = order_id.strip()
        session.video_type = video_type
        session.business_name = (business_name or "default").strip() or "default"
        session.order_title = order_title
        session.sku = sku
        session.channel = channel
        return session.to_dict()


def close_mobile_capture_session(session_id: str) -> dict[str, Any] | None:
    """Disconnect and close a persistent phone camera session."""
    with _SESSIONS_LOCK:
        session = _SESSIONS.get(session_id)
        if not session:
            return None
        session.status = "cancelled"
        session.desired_action = "idle"
        return session.to_dict()


def get_mobile_capture_frame(session_id: str) -> tuple[int, bytes | None, str] | None:
    """Return (frame_seq, latest_jpeg_bytes, status) for live desktop preview."""
    with _SESSIONS_LOCK:
        session = _SESSIONS.get(session_id)
        if not session:
            return None
        return session.frame_seq, session.latest_frame, session.status
