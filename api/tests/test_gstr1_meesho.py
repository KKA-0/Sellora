"""Tests for Meesho Excel -> GSTR-1 JSON generation and FastAPI endpoints."""

from __future__ import annotations

import io
import json
import zipfile

import pandas as pd
from fastapi.testclient import TestClient

from gstr1_meesho import generate_gstr1_from_meesho, resolve_state_code
from main import app

client = TestClient(app)

SUPPLIER_GSTIN = "27AAPFU0939F1ZV"  # Maharashtra (27)
FILING_PERIOD = "102026"


def _build_excel_bytes(sheets: dict[str, pd.DataFrame]) -> bytes:
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        for name, df in sheets.items():
            df.to_excel(writer, sheet_name=name, index=False)
    return buf.getvalue()


def test_resolve_state_code_aliases():
    assert resolve_state_code("Maharashtra") == "27"
    assert resolve_state_code("NCT of Delhi") == "07"
    assert resolve_state_code("Orissa") == "21"
    assert resolve_state_code("29-Karnataka") == "29"
    assert resolve_state_code("UnknownLand") is None


def test_multi_sheet_forward_and_reverse_netting():
    forward_df = pd.DataFrame(
        [
            {
                "end_customer_state_new": "Maharashtra",
                "hsn_code": "6204",
                "gst_rate": 5,
                "quantity": 2,
                "tcs_taxable_amount": 1000.0,
                "total_invoice_value": 1050.0,
            },
            {
                "end_customer_state_new": "Karnataka",
                "hsn_code": "6204",
                "gst_rate": 5,
                "quantity": 1,
                "tcs_taxable_amount": 500.0,
                "total_invoice_value": 525.0,
            },
        ]
    )
    reverse_df = pd.DataFrame(
        [
            {
                "end_customer_state_new": "Maharashtra",
                "hsn_code": "6204",
                "gst_rate": 5,
                "quantity": 1,
                "tcs_taxable_amount": 400.0,
                "total_invoice_value": 420.0,
            }
        ]
    )

    xlsx = _build_excel_bytes({"ForwardReports": forward_df, "ReverseReports": reverse_df})
    result = generate_gstr1_from_meesho(xlsx, "meesho.xlsx", SUPPLIER_GSTIN, FILING_PERIOD)

    gstr1 = result["gstr1"]
    assert gstr1["gstin"] == SUPPLIER_GSTIN
    assert gstr1["fp"] == FILING_PERIOD

    # Maharashtra INTRA net: 1000 - 400 = 600 taxable, 5% -> CGST 15, SGST 15
    # Karnataka INTER net: 500 taxable, 5% -> IGST 25
    b2cs = {(row["sply_ty"], row["pos"], row["rt"]): row for row in gstr1["b2cs"]}
    assert b2cs[("INTRA", "27", 5)]["txval"] == 600.0
    assert b2cs[("INTRA", "27", 5)]["camt"] == 15.0
    assert b2cs[("INTRA", "27", 5)]["samt"] == 15.0
    assert b2cs[("INTRA", "27", 5)]["iamt"] == 0.0

    assert b2cs[("INTER", "29", 5)]["txval"] == 500.0
    assert b2cs[("INTER", "29", 5)]["iamt"] == 25.0
    assert b2cs[("INTER", "29", 5)]["camt"] == 0.0

    # HSN 6204 net qty = 2 + 1 - 1 = 2, net txval = 1100
    hsn = gstr1["hsn"]["data"]
    assert len(hsn) == 1
    assert hsn[0]["hsn_sc"] == "6204"
    assert hsn[0]["qty"] == 2
    assert hsn[0]["txval"] == 1100.0


def test_api_upload_and_download():
    df = pd.DataFrame(
        [
            {
                "Customer State": "Delhi",
                "HSN Code": "6109",
                "GST Rate": 12,
                "Quantity": 3,
                "Taxable Value": 1500.0,
                "Order Status": "Delivered",
            },
            {
                "Customer State": "Delhi",
                "HSN Code": "6109",
                "GST Rate": 12,
                "Quantity": 1,
                "Taxable Value": 500.0,
                "Order Status": "RTO",
            },
        ]
    )
    xlsx = _build_excel_bytes({"Sales": df})

    # 1. Inspect endpoint
    resp_inspect = client.post(
        "/api/gst/meesho/inspect",
        files={"file": ("meesho.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert resp_inspect.status_code == 200
    assert resp_inspect.json()["sheets"][0]["row_count"] == 2

    # 2. JSON response endpoint
    resp_json = client.post(
        "/api/gst/meesho/gstr1",
        data={"gstin": SUPPLIER_GSTIN, "fp": FILING_PERIOD},
        files={"file": ("meesho.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert resp_json.status_code == 200
    payload = resp_json.json()
    assert payload["summary"]["total_taxable_value"] == 1000.0
    assert payload["summary"]["total_igst"] == 120.0

    # 3. Downloadable file endpoint
    resp_dl = client.post(
        "/api/gst/meesho/gstr1",
        data={"gstin": SUPPLIER_GSTIN, "fp": FILING_PERIOD, "download": "true"},
        files={"file": ("meesho.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert resp_dl.status_code == 200
    assert "attachment; filename=\"GSTR1_27AAPFU0939F1ZV_102026.json\"" in resp_dl.headers["content-disposition"]
    downloaded = json.loads(resp_dl.text)
    assert downloaded["b2cs"][0]["pos"] == "07"


def test_api_rejects_invalid_gstin():
    df = pd.DataFrame([{"State": "Delhi", "Taxable Value": 100, "GST Rate": 5}])
    xlsx = _build_excel_bytes({"Sheet1": df})
    resp = client.post(
        "/api/gst/meesho/gstr1",
        data={"gstin": "INVALID", "fp": FILING_PERIOD},
        files={"file": ("meesho.xlsx", xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert resp.status_code == 400
    assert "Invalid or missing GSTIN" in resp.json()["detail"]


def test_meesho_zip_auto_metadata_and_return_netting():
    sales_df = pd.DataFrame(
        [
            {
                "gstin": "23EGMPA6366M1Z1",
                "hsn_code": 611120,
                "quantity": 1,
                "gst_rate": 5.0,
                "total_taxable_sale_value": 175.238095,
                "tax_amount": 8.761905,
                "total_invoice_value": 184.0,
                "end_customer_state_new": "PUNJAB",
                "eco_tcs_gstin": "23AARCM9332R1CW",
                "financial_year": 2026,
                "month_number": 10,
            },
            {
                "gstin": "23EGMPA6366M1Z1",
                "hsn_code": 611120,
                "quantity": 1,
                "gst_rate": 5.0,
                "total_taxable_sale_value": 152.380952,
                "tax_amount": 7.619048,
                "total_invoice_value": 160.0,
                "end_customer_state_new": "ODISHA",
                "eco_tcs_gstin": "23AARCM9332R1CW",
                "financial_year": 2026,
                "month_number": 10,
            },
        ]
    )
    return_df = pd.DataFrame(
        [
            {
                "gstin": "23EGMPA6366M1Z1",
                "hsn_code": 611120,
                "quantity": 1,
                "gst_rate": 5.0,
                "total_taxable_sale_value": 175.238095,
                "tax_amount": 8.761905,
                "total_invoice_value": 184.0,
                "end_customer_state_new": "PUNJAB",
                "cancel_return_date": "2026-10-28",
                "eco_tcs_gstin": "23AARCM9332R1CW",
                "financial_year": 2026,
                "month_number": 10,
            }
        ]
    )
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w") as zf:
        zf.writestr("tcs_sales.xlsx", _build_excel_bytes({"5120067": sales_df}))
        zf.writestr("tcs_sales_return.xlsx", _build_excel_bytes({"5120067": return_df}))

    # No gstin/fp passed — auto-detected from Meesho columns
    resp = client.post(
        "/api/gst/meesho/gstr1",
        files={"file": ("gst_5120067_10_2026.zip", zip_buf.getvalue(), "application/zip")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["gstr1"]["gstin"] == "23EGMPA6366M1Z1"
    assert data["gstr1"]["fp"] == "102026"
    assert data["summary"]["forward_rows"] == 2
    assert data["summary"]["return_rows"] == 1
    # Punjab sale (175.24) netted against Punjab return (175.24) -> 0.0; Odisha remains 152.38
    b2cs = {row["pos"]: row for row in data["gstr1"]["b2cs"]}
    assert b2cs["03"]["txval"] == 0.0
    assert b2cs["21"]["txval"] == 152.38
