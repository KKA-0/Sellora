"""Meesho Supplier Panel headed-browser scraper & sync orchestrator."""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

logger = logging.getLogger(__name__)

MeeshoSection = Literal["orders", "payments", "returns", "inventory"]
VALID_SECTIONS: tuple[MeeshoSection, ...] = ("orders", "payments", "returns", "inventory")

MEESHO_SUPPLIER_URL = "https://supplier.meesho.com"
MEESHO_PREVIOUS_PAYMENTS_URL = (
    "https://supplier.meesho.com/panel/v3/new/payouts/ftk5o/payments/previous-payments"
)
MEESHO_SECTION_URLS: dict[MeeshoSection, str] = {
    "orders": "https://supplier.meesho.com/panel/v3/new/orders",
    "payments": MEESHO_PREVIOUS_PAYMENTS_URL,
    "returns": "https://supplier.meesho.com/panel/v3/new/returns",
    "inventory": "https://supplier.meesho.com/panel/v3/new/inventory",
}

DEFAULT_PROFILE_DIR = Path.home() / ".sellora" / "browser-profiles" / "meesho"
DEFAULT_PAYMENTS_FILE = Path.home() / ".sellora" / "data" / "meesho_payments.json"
DEFAULT_CREDS_FILE = Path.home() / ".sellora" / "data" / "meesho_creds.json"


@dataclass
class SyncJobState:
    """In-memory state for a Meesho sync job."""

    job_id: str
    channel: str = "Meesho"
    sections: list[MeeshoSection] = field(default_factory=list)
    status: Literal["queued", "running", "awaiting_login", "completed", "failed"] = "queued"
    login_required: bool = False
    current_step: str = "Queued"
    results: dict[str, Any] = field(default_factory=dict)
    error: str | None = None
    started_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    finished_at: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "channel": self.channel,
            "sections": list(self.sections),
            "status": self.status,
            "login_required": self.login_required,
            "current_step": self.current_step,
            "results": self.results,
            "error": self.error,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
        }


_JOBS_LOCK = threading.Lock()
_SYNC_JOBS: dict[str, SyncJobState] = {}
_JOB_EVENTS: dict[str, dict[str, threading.Event]] = {}
_JOB_PENDING_CREDS: dict[str, tuple[str, str]] = {}


def _ensure_job_events(job_id: str) -> dict[str, threading.Event]:
    with _JOBS_LOCK:
        if job_id not in _JOB_EVENTS:
            _JOB_EVENTS[job_id] = {
                "confirm_login": threading.Event(),
                "submit_creds": threading.Event(),
                "cancel": threading.Event(),
            }
        return _JOB_EVENTS[job_id]


def load_saved_credentials(creds_file: Path = DEFAULT_CREDS_FILE) -> dict[str, str] | None:
    """Load saved Meesho login credentials from disk if available."""
    if not creds_file.exists():
        return None
    try:
        data = json.loads(creds_file.read_text(encoding="utf-8"))
        if isinstance(data, dict) and data.get("username") and data.get("password"):
            return {"username": str(data["username"]), "password": str(data["password"])}
    except Exception:
        logger.warning("Failed to read saved Meesho credentials from %s", creds_file)
    return None


def save_credentials(
    username: str,
    password: str,
    creds_file: Path = DEFAULT_CREDS_FILE,
) -> dict[str, Any]:
    """Persist Meesho login credentials locally with owner-only file permissions."""
    cleaned_user = username.strip()
    creds_file.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "username": cleaned_user,
        "password": password,
        "updated_at": datetime.now(UTC).isoformat(),
    }
    creds_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    try:
        os.chmod(creds_file, 0o600)
    except OSError:
        pass
    return {"has_credentials": True, "username": cleaned_user}


def clear_credentials(creds_file: Path = DEFAULT_CREDS_FILE) -> None:
    """Remove saved Meesho credentials from disk."""
    if creds_file.exists():
        creds_file.unlink()


def get_credentials_summary(creds_file: Path = DEFAULT_CREDS_FILE) -> dict[str, Any]:
    """Return whether Meesho credentials are saved without exposing the password."""
    creds = load_saved_credentials(creds_file)
    if not creds:
        return {"has_credentials": False, "username": None}
    return {"has_credentials": True, "username": creds["username"]}


def submit_meesho_credentials(
    job_id: str,
    username: str,
    password: str,
    save_creds: bool = True,
    creds_file: Path = DEFAULT_CREDS_FILE,
) -> dict[str, Any] | None:
    """Save optional credentials and queue them for an awaiting_login job."""
    if save_creds:
        save_credentials(username, password, creds_file)

    with _JOBS_LOCK:
        job = _SYNC_JOBS.get(job_id)
        if not job:
            return None
        _JOB_PENDING_CREDS[job_id] = (username.strip(), password)
        events = _JOB_EVENTS.get(job_id)
        if events:
            events["submit_creds"].set()
        return job.to_dict()


def confirm_meesho_login(job_id: str) -> dict[str, Any] | None:
    """Signal that the user has completed Meesho login in the headed browser."""
    with _JOBS_LOCK:
        job = _SYNC_JOBS.get(job_id)
        if not job:
            return None
        events = _JOB_EVENTS.get(job_id)
        if events:
            events["confirm_login"].set()
        return job.to_dict()


def cancel_meesho_sync(job_id: str) -> dict[str, Any] | None:
    """Signal cancellation for an active Meesho sync/login job."""
    with _JOBS_LOCK:
        job = _SYNC_JOBS.get(job_id)
        if not job:
            return None
        events = _JOB_EVENTS.get(job_id)
        if events:
            events["cancel"].set()
        return job.to_dict()


def get_sync_job(job_id: str) -> dict[str, Any] | None:
    """Return serialized state for a sync job, or None if not found."""
    with _JOBS_LOCK:
        job = _SYNC_JOBS.get(job_id)
        return job.to_dict() if job else None


def _update_job(job_id: str, **updates: Any) -> None:
    with _JOBS_LOCK:
        job = _SYNC_JOBS.get(job_id)
        if not job:
            return
        for key, value in updates.items():
            setattr(job, key, value)


def load_saved_payments(payments_file: Path = DEFAULT_PAYMENTS_FILE) -> dict[str, Any]:
    """Load previously captured Meesho payment details keyed by normalized date."""
    if not payments_file.exists():
        return {}
    try:
        data = json.loads(payments_file.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        logger.warning("Failed to read saved Meesho payments from %s", payments_file)
        return {}


def save_saved_payments(
    data: dict[str, Any],
    payments_file: Path = DEFAULT_PAYMENTS_FILE,
) -> None:
    """Persist captured Meesho payment details to disk."""
    payments_file.parent.mkdir(parents=True, exist_ok=True)
    payments_file.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


_DATE_PATTERNS: tuple[tuple[str, str], ...] = (
    (r"\b\d{4}-\d{2}-\d{2}\b", "%Y-%m-%d"),
    (r"\b\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4}\b", "%d %b %Y"),
    (r"\b\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2}\b", "%d %b %y"),
    (r"\b\d{1,2}[/-]\d{1,2}[/-]\d{4}\b", "%d/%m/%Y"),
    (r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2}\b", "%d/%m/%y"),
)


def normalize_payment_date(raw_text: str) -> str:
    """Normalize a payment date string into YYYY-MM-DD when possible."""
    cleaned = " ".join(raw_text.strip().split())
    if not cleaned:
        return ""

    for pattern, fmt in _DATE_PATTERNS:
        match = re.search(pattern, cleaned)
        if not match:
            continue
        candidate = match.group(0).replace(",", "").replace("-", "/") if "/" in fmt else match.group(0).replace(",", "")
        for parse_fmt in (fmt, fmt.replace("%b", "%B")):
            try:
                return datetime.strptime(candidate, parse_fmt).strftime("%Y-%m-%d")
            except ValueError:
                continue

    return cleaned


def _extract_previous_payments_rows(page: Any) -> list[dict[str, Any]]:
    """Extract date rows and 'View Details' metadata from the Meesho previous-payments page."""
    return page.evaluate(
        """() => {
            const results = [];
            const rowNodes = Array.from(document.querySelectorAll('table tbody tr, [role="row"]'));
            rowNodes.forEach((row, index) => {
                const cells = Array.from(row.querySelectorAll('td, [role="cell"], [role="gridcell"]'))
                    .map(c => (c.innerText || c.textContent || '').trim())
                    .filter(Boolean);
                const actionEl = Array.from(row.querySelectorAll('button, a'))
                    .find(el => /view\\s*details/i.test((el.innerText || el.textContent || '').trim()));
                if (!cells.length && !actionEl) return;
                results.push({
                    rowIndex: index,
                    cells,
                    rawDate: cells[0] || '',
                    hasViewDetails: Boolean(actionEl),
                });
            });

            if (results.length > 0) return results;

            // Fallback for card/div-based layouts with "View Details" buttons
            const buttons = Array.from(document.querySelectorAll('button, a'))
                .filter(el => /view\\s*details/i.test((el.innerText || el.textContent || '').trim()));
            buttons.forEach((btn, idx) => {
                const container = btn.closest('[class*="row"], [class*="card"], [class*="item"], li, div') || btn.parentElement;
                const text = (container?.innerText || '').trim();
                const lines = text.split(/\\n+/).map(s => s.trim()).filter(Boolean);
                results.push({
                    rowIndex: idx,
                    cells: lines,
                    rawDate: lines[0] || '',
                    hasViewDetails: true,
                });
            });
            return results;
        }"""
    )


def _extract_payment_detail_view(page: Any) -> dict[str, Any]:
    """Capture structured payment details from the opened detail page or modal."""
    extracted = page.evaluate(
        """() => {
            const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4'))
                .map(el => (el.innerText || el.textContent || '').trim())
                .filter(Boolean)
                .slice(0, 8);

            const tables = Array.from(document.querySelectorAll('table')).map(table => {
                const headers = Array.from(table.querySelectorAll('thead th, thead [role="columnheader"]'))
                    .map(th => (th.innerText || th.textContent || '').trim());
                const rows = Array.from(table.querySelectorAll('tbody tr')).map(tr =>
                    Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || td.textContent || '').trim())
                ).filter(r => r.length > 0);
                return { headers, rows };
            }).filter(t => t.headers.length > 0 || t.rows.length > 0);

            const dialog = document.querySelector('[role="dialog"], [class*="modal"], [class*="drawer"]');
            const scope = dialog || document.querySelector('main') || document.body;
            const rawText = ((scope && scope.innerText) || '').trim().slice(0, 4000);

            return { headings, tables, rawText };
        }"""
    )
    return {
        "detail_url": page.url,
        "headings": extracted.get("headings", []),
        "tables": extracted.get("tables", []),
        "raw_text": extracted.get("rawText", ""),
    }


def _open_payment_row_details(page: Any, raw_date: str, row_index: int) -> bool:
    """Click the 'View Details' action for a specific payment date row."""
    clicked = page.evaluate(
        """({ rawDate, rowIndex }) => {
            const rows = Array.from(document.querySelectorAll('table tbody tr, [role="row"]'));
            let targetRow = rows.find(r => (r.innerText || '').includes(rawDate)) || rows[rowIndex];
            if (targetRow) {
                const btn = Array.from(targetRow.querySelectorAll('button, a'))
                    .find(el => /view\\s*details/i.test((el.innerText || el.textContent || '').trim()));
                if (btn) {
                    btn.click();
                    return true;
                }
            }
            const buttons = Array.from(document.querySelectorAll('button, a'))
                .filter(el => /view\\s*details/i.test((el.innerText || el.textContent || '').trim()));
            const fallback = buttons[rowIndex];
            if (fallback) {
                fallback.click();
                return true;
            }
            return false;
        }""",
        {"rawDate": raw_date, "rowIndex": row_index},
    )
    return bool(clicked)


def _return_to_previous_payments(page: Any, before_url: str) -> None:
    """Return to the previous-payments list after inspecting a date's details."""
    if page.url != before_url:
        page.goto(MEESHO_PREVIOUS_PAYMENTS_URL, wait_until="domcontentloaded", timeout=45_000)
        page.wait_for_timeout(2_000)
        return

    # Close modal/drawer if details opened inline
    closed = page.evaluate(
        """() => {
            const closeBtn = document.querySelector(
                '[role="dialog"] button[aria-label*="close" i], [role="dialog"] button:has(svg), [class*="modal"] button[aria-label*="close" i]'
            );
            if (closeBtn) {
                closeBtn.click();
                return true;
            }
            return false;
        }"""
    )
    if not closed:
        page.keyboard.press("Escape")
    page.wait_for_timeout(800)


def _scrape_payments_previous_page(
    page: Any,
    job_id: str | None = None,
    payments_file: Path = DEFAULT_PAYMENTS_FILE,
) -> dict[str, Any]:
    """Open Meesho previous-payments, check missing dates, and capture View Details for each."""
    page.goto(MEESHO_PREVIOUS_PAYMENTS_URL, wait_until="domcontentloaded", timeout=45_000)
    page.wait_for_timeout(3_000)

    try:
        page.wait_for_selector(
            'table tbody tr, [role="row"], button:has-text("View Details"), a:has-text("View Details")',
            timeout=10_000,
        )
    except Exception:
        logger.info("No payment rows detected immediately on previous-payments page.")

    saved_payments = load_saved_payments(payments_file)
    rows = _extract_previous_payments_rows(page)

    skipped_dates: list[str] = []
    newly_captured_dates: list[str] = []
    failed_dates: list[dict[str, str]] = []
    seen_in_run: set[str] = set()

    for row in rows:
        raw_date = str(row.get("rawDate") or "").strip()
        date_key = normalize_payment_date(raw_date)
        if not date_key or date_key in seen_in_run:
            continue
        seen_in_run.add(date_key)

        if date_key in saved_payments:
            skipped_dates.append(date_key)
            continue

        if not row.get("hasViewDetails"):
            saved_payments[date_key] = {
                "date": date_key,
                "raw_date": raw_date,
                "row_summary": row.get("cells", []),
                "details": None,
                "captured_at": datetime.now(UTC).isoformat(),
            }
            save_saved_payments(saved_payments, payments_file)
            newly_captured_dates.append(date_key)
            continue

        if job_id:
            _update_job(job_id, current_step=f"Capturing Meesho payment details for {date_key}...")

        before_url = page.url
        try:
            opened = _open_payment_row_details(page, raw_date, int(row.get("rowIndex", 0)))
            if not opened:
                failed_dates.append({"date": date_key, "error": "Could not locate View Details button"})
                continue

            page.wait_for_timeout(2_500)
            details = _extract_payment_detail_view(page)

            saved_payments[date_key] = {
                "date": date_key,
                "raw_date": raw_date,
                "row_summary": row.get("cells", []),
                "details": details,
                "captured_at": datetime.now(UTC).isoformat(),
            }
            save_saved_payments(saved_payments, payments_file)
            newly_captured_dates.append(date_key)
        except Exception as exc:
            logger.exception("Failed capturing Meesho payment details for %s", date_key)
            failed_dates.append({"date": date_key, "error": str(exc)})
        finally:
            _return_to_previous_payments(page, before_url)

    return {
        "section": "payments",
        "url": MEESHO_PREVIOUS_PAYMENTS_URL,
        "requires_login": "login" in page.url.lower(),
        "total_dates_found": len(seen_in_run),
        "skipped_dates": skipped_dates,
        "newly_captured_dates": newly_captured_dates,
        "failed_dates": failed_dates,
        "storage_path": str(payments_file),
        "synced_at": datetime.now(UTC).isoformat(),
    }


def _scrape_section_page(
    page: Any,
    section: MeeshoSection,
    job_id: str | None = None,
    payments_file: Path = DEFAULT_PAYMENTS_FILE,
) -> dict[str, Any]:
    """Navigate to a Meesho Supplier Panel section and extract data."""
    if section == "payments":
        return _scrape_payments_previous_page(page, job_id=job_id, payments_file=payments_file)

    target_url = MEESHO_SECTION_URLS[section]
    page.goto(target_url, wait_until="domcontentloaded", timeout=45_000)

    # Give client-side React bundles a moment to hydrate
    page.wait_for_timeout(2_500)

    current_url = page.url
    title = page.title()
    requires_login = "login" in current_url.lower()

    # Extract lightweight table/row counts and visible heading text without failing on empty tables
    summary = page.evaluate(
        """() => {
            const rows = document.querySelectorAll('table tbody tr, [role="row"]').length;
            const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
                .map(el => (el.textContent || '').trim())
                .filter(Boolean)
                .slice(0, 5);
            return { rowCount: rows, headings };
        }"""
    )

    return {
        "section": section,
        "url": current_url,
        "title": title,
        "requires_login": requires_login,
        "row_count": summary.get("rowCount", 0),
        "headings": summary.get("headings", []),
        "synced_at": datetime.now(UTC).isoformat(),
    }


def is_meesho_logged_in(page: Any) -> bool:
    """Return True if the Meesho Supplier Panel session appears authenticated."""
    current_url = (getattr(page, "url", "") or "").lower()
    if any(token in current_url for token in ("/login", "/signin", "/auth", "login?")):
        return False

    try:
        has_login_form = page.evaluate(
            """() => {
                const pwd = document.querySelector('input[type="password"]');
                if (pwd && pwd.offsetParent !== null) return true;
                const bodyText = (document.body?.innerText || '').toLowerCase();
                if (
                    bodyText.includes('log in to your supplier account') ||
                    bodyText.includes('enter your email or phone') ||
                    bodyText.includes('forgot password')
                ) {
                    return true;
                }
                return false;
            }"""
        )
        return not bool(has_login_form)
    except Exception:
        return "login" not in current_url


def _attempt_meesho_form_login(page: Any, username: str, password: str) -> bool:
    """Fill and submit the Meesho Supplier login form in the headed browser."""
    try:
        user_selector = (
            'input[name="emailOrPhone"], input[type="email"], input[type="tel"], '
            'input[name*="email" i], input[name*="phone" i], input[type="text"]'
        )
        pwd_selector = 'input[type="password"]'

        user_input = page.locator(user_selector).first
        pwd_input = page.locator(pwd_selector).first
        if user_input.count() == 0 or pwd_input.count() == 0:
            return False

        user_input.fill(username)
        pwd_input.fill(password)

        submit_btn = page.locator('button[type="submit"]').first
        if submit_btn.count() > 0:
            submit_btn.click()
        else:
            page.locator("button").filter(has_text=re.compile(r"log\s*in|sign\s*in", re.I)).first.click()

        page.wait_for_timeout(3_500)
        return is_meesho_logged_in(page)
    except Exception:
        logger.exception("Failed attempting Meesho form login")
        return False


def _wait_for_meesho_login(
    page: Any,
    job_id: str,
    timeout_seconds: int = 300,
) -> bool:
    """Pause and prompt the user to log in inside the headed browser, then save session."""
    events = _ensure_job_events(job_id)
    confirm_event = events["confirm_login"]
    submit_creds_event = events["submit_creds"]
    cancel_event = events["cancel"]

    _update_job(
        job_id,
        status="awaiting_login",
        login_required=True,
        current_step=(
            "Meesho login required — enter credentials in Sellora or sign in inside the "
            "browser window."
        ),
    )

    deadline = datetime.now(UTC).timestamp() + timeout_seconds
    while datetime.now(UTC).timestamp() < deadline:
        if cancel_event.is_set():
            return False

        if is_meesho_logged_in(page):
            page.wait_for_timeout(1_200)
            _update_job(
                job_id,
                status="running",
                login_required=False,
                current_step="Login detected and session saved. Continuing sync...",
            )
            return True

        if submit_creds_event.is_set():
            submit_creds_event.clear()
            with _JOBS_LOCK:
                creds = _JOB_PENDING_CREDS.pop(job_id, None)
            if creds:
                _update_job(
                    job_id,
                    status="running",
                    login_required=True,
                    current_step="Submitting Meesho login credentials in browser...",
                )
                if _attempt_meesho_form_login(page, creds[0], creds[1]):
                    _update_job(
                        job_id,
                        status="running",
                        login_required=False,
                        current_step="Login succeeded & credentials saved. Continuing sync...",
                    )
                    return True
                _update_job(
                    job_id,
                    status="awaiting_login",
                    login_required=True,
                    current_step=(
                        "Login still pending (check credentials or complete OTP in browser), "
                        "then click \"I've Logged In & Save\"."
                    ),
                )

        if confirm_event.is_set():
            confirm_event.clear()
            page.wait_for_timeout(1_000)
            if is_meesho_logged_in(page):
                _update_job(
                    job_id,
                    status="running",
                    login_required=False,
                    current_step="Login saved! Continuing sync...",
                )
                return True
            _update_job(
                job_id,
                status="awaiting_login",
                login_required=True,
                current_step=(
                    "Still on Meesho login page — complete login in the browser window, "
                    "then click \"I've Logged In & Save\"."
                ),
            )

        page.wait_for_timeout(1_000)

    return False


def _launch_persistent_headed_browser(playwright: Any, profile_dir: Path) -> Any:
    """Launch a headed browser (preferring system Chrome, falling back to Chromium)."""
    profile_dir.mkdir(parents=True, exist_ok=True)
    launch_kwargs: dict[str, Any] = {
        "user_data_dir": str(profile_dir),
        "headless": False,
        "viewport": {"width": 1280, "height": 840},
        "args": ["--disable-blink-features=AutomationControlled"],
    }
    try:
        return playwright.chromium.launch_persistent_context(channel="chrome", **launch_kwargs)
    except Exception:
        return playwright.chromium.launch_persistent_context(**launch_kwargs)


def run_meesho_sync(
    sections: list[MeeshoSection],
    job_id: str | None = None,
    profile_dir: Path = DEFAULT_PROFILE_DIR,
) -> dict[str, Any]:
    """Run the headed-browser Meesho scrape synchronously for the requested sections."""
    active_job_id = job_id or str(uuid.uuid4())
    with _JOBS_LOCK:
        if active_job_id not in _SYNC_JOBS:
            _SYNC_JOBS[active_job_id] = SyncJobState(job_id=active_job_id, sections=list(sections))

    _update_job(
        active_job_id,
        status="running",
        current_step="Launching headed browser for Meesho...",
    )

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        err = f"Playwright is not installed: {exc}"
        _update_job(
            active_job_id,
            status="failed",
            current_step="Failed",
            error=err,
            finished_at=datetime.now(UTC).isoformat(),
        )
        return get_sync_job(active_job_id) or {"job_id": active_job_id, "status": "failed", "error": err}

    results: dict[str, Any] = {}
    try:
        with sync_playwright() as p:
            context = _launch_persistent_headed_browser(p, profile_dir)
            try:
                page = context.pages[0] if context.pages else context.new_page()
                _update_job(active_job_id, current_step="Checking Meesho login status...")
                page.goto(MEESHO_SUPPLIER_URL, wait_until="domcontentloaded", timeout=45_000)
                page.wait_for_timeout(2_000)

                if not is_meesho_logged_in(page):
                    saved_creds = load_saved_credentials()
                    if saved_creds:
                        _update_job(
                            active_job_id,
                            current_step="Logging in with saved Meesho credentials...",
                        )
                        _attempt_meesho_form_login(
                            page, saved_creds["username"], saved_creds["password"]
                        )

                if not is_meesho_logged_in(page):
                    logged_in = _wait_for_meesho_login(page, active_job_id)
                    if not logged_in:
                        _update_job(
                            active_job_id,
                            status="failed",
                            login_required=True,
                            current_step="Login cancelled or timed out",
                            error="Meesho login was not completed.",
                            finished_at=datetime.now(UTC).isoformat(),
                        )
                        return get_sync_job(active_job_id) or {
                            "job_id": active_job_id,
                            "status": "failed",
                            "error": "Meesho login was not completed.",
                        }

                for section in sections:
                    _update_job(active_job_id, current_step=f"Scraping Meesho {section}...")
                    results[section] = _scrape_section_page(page, section, job_id=active_job_id)
            finally:
                context.close()

        _update_job(
            active_job_id,
            status="completed",
            current_step="Completed",
            results=results,
            finished_at=datetime.now(UTC).isoformat(),
        )
    except Exception as exc:
        logger.exception("Meesho headed-browser sync failed")
        _update_job(
            active_job_id,
            status="failed",
            current_step="Failed",
            results=results,
            error=str(exc),
            finished_at=datetime.now(UTC).isoformat(),
        )

    return get_sync_job(active_job_id) or {"job_id": active_job_id, "status": "failed"}


def start_meesho_sync_job(sections: list[MeeshoSection]) -> dict[str, Any]:
    """Create a sync job and launch the Python headed-browser scraper in a background thread."""
    job_id = str(uuid.uuid4())
    job = SyncJobState(
        job_id=job_id,
        sections=list(sections),
        status="running",
        current_step="Starting Meesho headed browser...",
    )
    with _JOBS_LOCK:
        _SYNC_JOBS[job_id] = job
    _ensure_job_events(job_id)

    worker = threading.Thread(
        target=run_meesho_sync,
        kwargs={"sections": list(sections), "job_id": job_id},
        daemon=True,
        name=f"meesho-sync-{job_id[:8]}",
    )
    worker.start()
    return job.to_dict()


def parse_inr_amount(raw: Any) -> float:
    """Parse an Indian Rupee string (e.g. '₹1,234.50', '– ₹175') into a float."""
    if raw is None:
        return 0.0
    text = str(raw).strip()
    if not text:
        return 0.0
    is_negative = any(sign in text for sign in ("-", "–", "—", "−"))
    cleaned = re.sub(r"[^0-9.]", "", text)
    if not cleaned:
        return 0.0
    try:
        value = float(cleaned)
    except ValueError:
        return 0.0
    return round(-value if is_negative else value, 2)


def _sum_cell_amounts(raw: Any) -> float:
    """Sum one or more newline-separated INR values inside a Meesho summary cell."""
    if not raw:
        return 0.0
    lines = [line.strip() for line in str(raw).splitlines() if line.strip()]
    return round(sum(parse_inr_amount(line) for line in lines), 2)


def _extract_utr_and_payout(row_summary: list[str], headings: list[str]) -> tuple[float, str]:
    """Extract net payout amount and bank UTR reference from summary or headings."""
    payout = 0.0
    utr = ""

    if len(row_summary) >= 5:
        lines = [line.strip() for line in str(row_summary[4]).splitlines() if line.strip()]
        for line in lines:
            if "₹" in line or re.match(r"^[–—−-]?\s*\d", line):
                payout = parse_inr_amount(line)
            elif re.match(r"^[A-Za-z0-9]{6,}$", line):
                utr = line

    if not utr:
        for heading in headings:
            candidate = str(heading).strip()
            if re.match(r"^[A-Za-z]{2,}[A-Za-z0-9]{4,}$", candidate):
                utr = candidate
                break

    if payout == 0.0 and len(row_summary) >= 2:
        payout = parse_inr_amount(row_summary[1])

    return payout, utr


def _parse_detail_orders(
    date_key: str,
    raw_date: str,
    utr: str,
    details: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    """Extract normalized sub-order settlement rows from captured detail tables."""
    if not details or not isinstance(details, dict):
        return []
    tables = details.get("tables") or []
    orders: list[dict[str, Any]] = []

    for table in tables:
        headers = [str(h).strip().lower() for h in (table.get("headers") or [])]
        rows = table.get("rows") or []
        if not rows:
            continue

        def _col_idx(*candidates: str) -> int | None:
            for idx, header in enumerate(headers):
                for cand in candidates:
                    if cand in header:
                        return idx
            return None

        idx_order = _col_idx("order no")
        idx_sub_order = _col_idx("sub order no")
        idx_sku = _col_idx("sku")
        idx_contrib = _col_idx("contribution", "status")
        idx_order_amt = _col_idx("order amount")
        idx_claims = _col_idx("claims")
        idx_recoveries = _col_idx("recoveries")
        idx_net = _col_idx("net order amount", "net amount")

        if idx_order is None and idx_sub_order is None and idx_net is None:
            continue

        for row in rows:
            def _cell(idx: int | None, fallback: int) -> str:
                pos = idx if idx is not None else fallback
                return str(row[pos]).strip() if 0 <= pos < len(row) else ""

            order_amount = parse_inr_amount(_cell(idx_order_amt, 4))
            claims = parse_inr_amount(_cell(idx_claims, 5))
            recoveries = parse_inr_amount(_cell(idx_recoveries, 6))
            net_amount = parse_inr_amount(_cell(idx_net, 7))
            contribution = _cell(idx_contrib, 3) or ("Return" if net_amount < 0 else "Delivered")

            orders.append(
                {
                    "date": date_key,
                    "raw_date": raw_date,
                    "utr": utr,
                    "order_no": _cell(idx_order, 0),
                    "sub_order_no": _cell(idx_sub_order, 1),
                    "sku": _cell(idx_sku, 2) or "Unknown SKU",
                    "contribution": contribution,
                    "order_amount": order_amount,
                    "claims": claims,
                    "recoveries": recoveries,
                    "net_amount": net_amount,
                }
            )

    return orders


def summarize_saved_payments(payments: dict[str, Any]) -> dict[str, Any]:
    """Transform raw captured Meesho payment JSON into structured settlement analytics."""
    payouts: list[dict[str, Any]] = []
    all_orders: list[dict[str, Any]] = []
    sku_map: dict[str, dict[str, Any]] = {}

    total_net_payout = 0.0
    total_order_amount = 0.0
    total_claims = 0.0
    total_recoveries = 0.0
    total_delivered_amount = 0.0
    total_return_deductions = 0.0
    delivered_orders = 0
    return_orders = 0
    last_captured_at: str | None = None

    for date_key in sorted(payments.keys(), reverse=True):
        entry = payments.get(date_key) or {}
        row_summary = entry.get("row_summary") or []
        details = entry.get("details") if isinstance(entry.get("details"), dict) else None
        headings = (details.get("headings") or []) if details else []

        raw_date = str(entry.get("raw_date") or (row_summary[0] if row_summary else date_key)).strip()
        order_amount = parse_inr_amount(row_summary[1]) if len(row_summary) >= 2 else 0.0
        claims = _sum_cell_amounts(row_summary[2]) if len(row_summary) >= 3 else 0.0
        recoveries = _sum_cell_amounts(row_summary[3]) if len(row_summary) >= 4 else 0.0
        net_payout, utr = _extract_utr_and_payout(row_summary, headings)
        captured_at = entry.get("captured_at")

        if captured_at and (last_captured_at is None or str(captured_at) > last_captured_at):
            last_captured_at = str(captured_at)

        orders = _parse_detail_orders(date_key, raw_date, utr, details)
        if order_amount == 0.0 and orders:
            order_amount = round(sum(o["order_amount"] for o in orders), 2)
        if net_payout == 0.0 and orders:
            net_payout = round(sum(o["net_amount"] for o in orders), 2)

        date_delivered = 0
        date_returns = 0
        for order in orders:
            all_orders.append(order)
            is_return = "return" in order["contribution"].lower() or order["net_amount"] < 0
            if is_return:
                date_returns += 1
                return_orders += 1
                total_return_deductions = round(total_return_deductions + abs(order["net_amount"]), 2)
            else:
                date_delivered += 1
                delivered_orders += 1
                total_delivered_amount = round(total_delivered_amount + order["net_amount"], 2)

            sku = order["sku"]
            if sku not in sku_map:
                sku_map[sku] = {
                    "sku": sku,
                    "orders_count": 0,
                    "delivered_count": 0,
                    "return_count": 0,
                    "delivered_amount": 0.0,
                    "return_deductions": 0.0,
                    "net_amount": 0.0,
                }
            sku_entry = sku_map[sku]
            sku_entry["orders_count"] += 1
            sku_entry["net_amount"] = round(sku_entry["net_amount"] + order["net_amount"], 2)
            if is_return:
                sku_entry["return_count"] += 1
                sku_entry["return_deductions"] = round(
                    sku_entry["return_deductions"] + abs(order["net_amount"]), 2
                )
            else:
                sku_entry["delivered_count"] += 1
                sku_entry["delivered_amount"] = round(
                    sku_entry["delivered_amount"] + order["net_amount"], 2
                )

        total_net_payout = round(total_net_payout + net_payout, 2)
        total_order_amount = round(total_order_amount + order_amount, 2)
        total_claims = round(total_claims + claims, 2)
        total_recoveries = round(total_recoveries + recoveries, 2)

        payouts.append(
            {
                "date": date_key,
                "raw_date": raw_date,
                "utr": utr,
                "order_amount": order_amount,
                "claims": claims,
                "recoveries": recoveries,
                "net_payout": net_payout,
                "orders_count": len(orders),
                "delivered_count": date_delivered,
                "return_count": date_returns,
                "detail_url": details.get("detail_url") if details else None,
                "captured_at": captured_at,
                "orders": orders,
            }
        )

    sku_breakdown = sorted(
        sku_map.values(),
        key=lambda item: (-item["net_amount"], -item["orders_count"], item["sku"]),
    )

    return {
        "totals": {
            "total_payouts": len(payouts),
            "total_net_payout": total_net_payout,
            "total_order_amount": total_order_amount,
            "total_claims": total_claims,
            "total_recoveries": total_recoveries,
            "total_delivered_amount": total_delivered_amount,
            "total_return_deductions": total_return_deductions,
            "total_orders": len(all_orders),
            "delivered_orders": delivered_orders,
            "return_orders": return_orders,
            "unique_skus": len(sku_breakdown),
            "last_captured_at": last_captured_at,
        },
        "payouts": payouts,
        "orders": all_orders,
        "sku_breakdown": sku_breakdown,
    }
