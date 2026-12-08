"""Tests for Meesho headed-browser sync endpoints and previous-payments date scraper."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from main import app
from meesho_sync import (
    MEESHO_PREVIOUS_PAYMENTS_URL,
    _scrape_payments_previous_page,
    clear_credentials,
    get_credentials_summary,
    is_meesho_logged_in,
    load_saved_credentials,
    load_saved_payments,
    normalize_payment_date,
    parse_inr_amount,
    save_credentials,
    save_saved_payments,
    summarize_saved_payments,
)

client = TestClient(app)


def test_meesho_sync_rejects_empty_sections():
    res = client.post("/api/sync/meesho", json={"sections": []})
    assert res.status_code == 422


def test_meesho_sync_rejects_invalid_section():
    res = client.post("/api/sync/meesho", json={"sections": ["orders", "unknown"]})
    assert res.status_code == 422


def test_meesho_sync_triggers_job_and_deduplicates_sections():
    fake_job = {
        "job_id": "test-job-123",
        "channel": "Meesho",
        "sections": ["orders", "inventory"],
        "status": "running",
        "current_step": "Starting Meesho headed browser...",
        "results": {},
        "error": None,
        "started_at": "2026-12-06T00:00:00+00:00",
        "finished_at": None,
    }
    with patch("routers.sync.start_meesho_sync_job", return_value=fake_job) as mock_start:
        res = client.post(
            "/api/sync/meesho",
            json={"sections": ["orders", "inventory", "orders"]},
        )

    assert res.status_code == 200
    mock_start.assert_called_once_with(["orders", "inventory"])
    body = res.json()
    assert body["job_id"] == "test-job-123"
    assert body["sections"] == ["orders", "inventory"]
    assert body["status"] == "running"


def test_meesho_sync_status_not_found():
    res = client.get("/api/sync/status/non-existent-job")
    assert res.status_code == 404


def test_normalize_payment_date():
    assert normalize_payment_date("18 Nov 2026") == "2026-11-18"
    assert normalize_payment_date("18 Nov, 2026") == "2026-11-18"
    assert normalize_payment_date("18/11/2026") == "2026-11-18"
    assert normalize_payment_date("2026-11-18") == "2026-11-18"


def test_scrape_payments_skips_existing_and_captures_missing_dates(tmp_path: Path):
    payments_file = tmp_path / "meesho_payments.json"
    save_saved_payments(
        {
            "2026-11-18": {
                "date": "2026-11-18",
                "raw_date": "18 Nov 2026",
                "details": {"tables": [], "headings": ["Cached"]},
            }
        },
        payments_file,
    )

    fake_page = MagicMock()
    fake_page.url = MEESHO_PREVIOUS_PAYMENTS_URL

    extracted_rows = [
        {"rowIndex": 0, "rawDate": "18 Nov 2026", "cells": ["18 Nov 2026", "₹12,400"], "hasViewDetails": True},
        {"rowIndex": 1, "rawDate": "15 Nov 2026", "cells": ["15 Nov 2026", "₹9,850"], "hasViewDetails": True},
        {"rowIndex": 2, "rawDate": "12 Nov 2026", "cells": ["12 Nov 2026", "₹7,200"], "hasViewDetails": True},
    ]

    with (
        patch("meesho_sync._extract_previous_payments_rows", return_value=extracted_rows),
        patch("meesho_sync._open_payment_row_details", return_value=True) as mock_open,
        patch(
            "meesho_sync._extract_payment_detail_view",
            side_effect=[
                {"detail_url": "https://supplier.meesho.com/detail/15", "headings": ["15 Nov"], "tables": [], "raw_text": "15 Nov details"},
                {"detail_url": "https://supplier.meesho.com/detail/12", "headings": ["12 Nov"], "tables": [], "raw_text": "12 Nov details"},
            ],
        ),
        patch("meesho_sync._return_to_previous_payments"),
    ):
        result = _scrape_payments_previous_page(fake_page, payments_file=payments_file)

    fake_page.goto.assert_called_once_with(
        MEESHO_PREVIOUS_PAYMENTS_URL, wait_until="domcontentloaded", timeout=45_000
    )
    # Only the 2 missing dates should have had View Details opened
    assert mock_open.call_count == 2
    assert result["total_dates_found"] == 3
    assert result["skipped_dates"] == ["2026-11-18"]
    assert result["newly_captured_dates"] == ["2026-11-15", "2026-11-12"]
    assert result["failed_dates"] == []

    persisted = load_saved_payments(payments_file)
    assert set(persisted.keys()) == {"2026-11-18", "2026-11-15", "2026-11-12"}
    assert persisted["2026-11-15"]["details"]["raw_text"] == "15 Nov details"


def test_get_saved_meesho_payments_endpoint():
    sample = {"2026-11-18": {"date": "2026-11-18"}}
    with patch("routers.sync.load_saved_payments", return_value=sample):
        res = client.get("/api/sync/meesho/payments")
    assert res.status_code == 200
    body = res.json()
    assert body["total_dates"] == 1
    assert body["dates"] == ["2026-11-18"]


def test_is_meesho_logged_in_checks_url_and_dom():
    login_url_page = MagicMock()
    login_url_page.url = "https://supplier.meesho.com/panel/v3/new/login"
    assert is_meesho_logged_in(login_url_page) is False

    login_dom_page = MagicMock()
    login_dom_page.url = "https://supplier.meesho.com/"
    login_dom_page.evaluate.return_value = True
    assert is_meesho_logged_in(login_dom_page) is False

    authed_page = MagicMock()
    authed_page.url = "https://supplier.meesho.com/panel/v3/new/growth/ftk5o"
    authed_page.evaluate.return_value = False
    assert is_meesho_logged_in(authed_page) is True


def test_meesho_login_only_and_confirm_endpoints():
    fake_job = {
        "job_id": "login-job-1",
        "channel": "Meesho",
        "sections": [],
        "status": "awaiting_login",
        "login_required": True,
        "current_step": "Meesho login required",
        "results": {},
        "error": None,
        "started_at": "2026-12-06T00:00:00+00:00",
        "finished_at": None,
    }
    with patch("routers.sync.start_meesho_sync_job", return_value=fake_job) as mock_start:
        res = client.post("/api/sync/meesho/login")
    assert res.status_code == 200
    mock_start.assert_called_once_with([])
    assert res.json()["job_id"] == "login-job-1"

    with patch("routers.sync.confirm_meesho_login", return_value=fake_job) as mock_confirm:
        res_ok = client.post("/api/sync/meesho/confirm-login/login-job-1")
    assert res_ok.status_code == 200
    mock_confirm.assert_called_once_with("login-job-1")

    res_missing = client.post("/api/sync/meesho/confirm-login/does-not-exist")
    assert res_missing.status_code == 404


def test_credentials_save_summary_and_clear(tmp_path: Path):
    creds_file = tmp_path / "meesho_creds.json"
    assert get_credentials_summary(creds_file) == {"has_credentials": False, "username": None}

    summary = save_credentials("seller@example.com", "super-secret", creds_file)
    assert summary == {"has_credentials": True, "username": "seller@example.com"}

    loaded = load_saved_credentials(creds_file)
    assert loaded == {"username": "seller@example.com", "password": "super-secret"}

    public_summary = get_credentials_summary(creds_file)
    assert public_summary == {"has_credentials": True, "username": "seller@example.com"}
    assert "password" not in public_summary

    clear_credentials(creds_file)
    assert load_saved_credentials(creds_file) is None


def test_submit_meesho_login_credentials_endpoint():
    fake_job = {
        "job_id": "login-job-2",
        "channel": "Meesho",
        "sections": ["orders"],
        "status": "awaiting_login",
        "login_required": True,
        "current_step": "Meesho login required",
        "results": {},
        "error": None,
        "started_at": "2026-12-06T00:00:00+00:00",
        "finished_at": None,
    }
    with patch("routers.sync.submit_meesho_credentials", return_value=fake_job) as mock_submit:
        res = client.post(
            "/api/sync/meesho/submit-login/login-job-2",
            json={
                "username": "seller@example.com",
                "password": "secret",
                "save_credentials": True,
            },
        )
    assert res.status_code == 200
    mock_submit.assert_called_once_with(
        job_id="login-job-2",
        username="seller@example.com",
        password="secret",
        save_creds=True,
    )

    res_missing = client.post(
        "/api/sync/meesho/submit-login/missing",
        json={"username": "a", "password": "b", "save_credentials": False},
    )
    assert res_missing.status_code == 404


def test_parse_inr_amount():
    assert parse_inr_amount("₹114.32") == 114.32
    assert parse_inr_amount("– ₹175") == -175.0
    assert parse_inr_amount("-₹1,234.50") == -1234.5
    assert parse_inr_amount("₹0") == 0.0
    assert parse_inr_amount("") == 0.0


def test_summarize_saved_payments_and_settlements_endpoint():
    sample_payments = {
        "2026-11-25": {
            "date": "2026-11-25",
            "raw_date": "25 Nov 2026",
            "row_summary": [
                "25 Nov 2026",
                "₹891.40",
                "₹0\n\n₹0",
                "₹0\n\n₹0",
                "₹891.40\n\nAXISCN1545033938",
                "View Details",
            ],
            "details": {
                "detail_url": "https://supplier.meesho.com/details/2026-11-25",
                "headings": ["25 Nov 2026", "AXISCN1545033938", "₹891.40"],
                "tables": [
                    {
                        "headers": [
                            "Order No.",
                            "Sub Order No.",
                            "SKU",
                            "Sub Order Contribution",
                            "Order Amount",
                            "Claims & Compensations",
                            "Recoveries & Charges",
                            "Net Order Amount",
                            "Action",
                        ],
                        "rows": [
                            [
                                "352462027024565120",
                                "352462027024565120_1",
                                "g6HXwDof",
                                "Delivered",
                                "₹1,066.40",
                                "₹0",
                                "₹0",
                                "₹1,066.40",
                                "View Details",
                            ],
                            [
                                "352395132623717952",
                                "352395132623717952_1",
                                "Xa81v6CS",
                                "Return",
                                "– ₹175",
                                "₹0",
                                "₹0",
                                "– ₹175",
                                "View Details",
                            ],
                        ],
                    }
                ],
                "raw_text": "Agarwal Looms",
            },
            "captured_at": "2026-12-06T10:47:40+00:00",
        }
    }

    summary = summarize_saved_payments(sample_payments)
    assert summary["totals"]["total_payouts"] == 1
    assert summary["totals"]["total_net_payout"] == 891.40
    assert summary["totals"]["total_delivered_amount"] == 1066.40
    assert summary["totals"]["total_return_deductions"] == 175.0
    assert summary["totals"]["delivered_orders"] == 1
    assert summary["totals"]["return_orders"] == 1
    assert summary["payouts"][0]["utr"] == "AXISCN1545033938"
    assert len(summary["sku_breakdown"]) == 2

    with patch("routers.sync.load_saved_payments", return_value=sample_payments):
        res = client.get("/api/settlements/meesho")
    assert res.status_code == 200
    body = res.json()
    assert body["totals"]["total_net_payout"] == 891.40
    assert body["payouts"][0]["date"] == "2026-11-25"
