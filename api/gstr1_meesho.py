"""Meesho Excel/ZIP report parser and GSTN GSTR-1 JSON generator."""

from __future__ import annotations

import io
import re
import zipfile
from collections import defaultdict
from dataclasses import dataclass
from typing import Any

import pandas as pd

GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
FP_REGEX = re.compile(r"^(0[1-9]|1[0-2])[0-9]{4}$")

# Official GSTN 2-digit State/UT Codes + common marketplace aliases
STATE_NAME_TO_CODE: dict[str, str] = {
    "jammu and kashmir": "01",
    "jammu & kashmir": "01",
    "j&k": "01",
    "himachal pradesh": "02",
    "punjab": "03",
    "chandigarh": "04",
    "uttarakhand": "05",
    "uttaranchal": "05",
    "haryana": "06",
    "delhi": "07",
    "nct of delhi": "07",
    "new delhi": "07",
    "rajasthan": "08",
    "uttar pradesh": "09",
    "bihar": "10",
    "sikkim": "11",
    "arunachal pradesh": "12",
    "nagaland": "13",
    "manipur": "14",
    "mizoram": "15",
    "tripura": "16",
    "meghalaya": "17",
    "assam": "18",
    "west bengal": "19",
    "jharkhand": "20",
    "odisha": "21",
    "orissa": "21",
    "chhattisgarh": "22",
    "chattisgarh": "22",
    "madhya pradesh": "23",
    "gujarat": "24",
    "daman and diu": "26",
    "dadra and nagar haveli": "26",
    "dadra and nagar haveli and daman and diu": "26",
    "dadra & nagar haveli": "26",
    "maharashtra": "27",
    "andhra pradesh": "37",
    "karnataka": "29",
    "goa": "30",
    "lakshadweep": "31",
    "kerala": "32",
    "tamil nadu": "33",
    "tamilnadu": "33",
    "puducherry": "34",
    "pondicherry": "34",
    "andaman and nicobar islands": "35",
    "andaman & nicobar islands": "35",
    "andaman and nicobar": "35",
    "telangana": "36",
    "ladakh": "38",
    "other territory": "97",
    "centre jurisdiction": "99",
}

CODE_TO_STATE_NAME: dict[str, str] = {
    "01": "Jammu and Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "26": "Dadra and Nagar Haveli and Daman and Diu",
    "27": "Maharashtra",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman and Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
    "97": "Other Territory",
}

# Candidate column names (normalized lowercase, stripped of punctuation/spaces)
COLUMN_ALIASES: dict[str, list[str]] = {
    "state": [
        "end_customer_state_new",
        "end_customer_state",
        "customer_state",
        "place_of_supply",
        "pos",
        "state",
        "delivered_state",
        "ship_to_state",
        "recipient_state",
    ],
    "taxable_value": [
        "total_taxable_sale_value",
        "tcs_taxable_amount",
        "taxable_value",
        "taxable_amount",
        "taxable_sale_value",
        "net_taxable_value",
        "base_amount",
    ],
    "gst_rate": [
        "gst_rate",
        "tax_rate",
        "rate",
        "gst_percentage",
        "gst_pct",
    ],
    "hsn": [
        "hsn_code",
        "hsn",
        "hsn_sac",
        "sac_code",
    ],
    "quantity": [
        "quantity",
        "qty",
        "item_quantity",
        "units",
    ],
    "invoice_value": [
        "total_invoice_value",
        "invoice_value",
        "total_sale_amount",
        "gross_amount",
        "order_value",
        "total_amount",
    ],
    "tax_amount": ["tax_amount", "total_tax", "gst_amount"],
    "igst": ["igst_amount", "igst", "igst_amt"],
    "cgst": ["cgst_amount", "cgst", "cgst_amt"],
    "sgst": ["sgst_amount", "sgst", "sgst_amt"],
    "order_status": [
        "order_status",
        "status",
        "transaction_type",
        "type",
        "report_type",
    ],
    "cancel_return_date": ["cancel_return_date", "return_date", "cancellation_date"],
    "supplier_gstin": ["gstin", "supplier_gstin", "seller_gstin"],
    "eco_gstin": ["eco_tcs_gstin", "eco_gstin", "etin"],
    "financial_year": ["financial_year", "year", "fy"],
    "month_number": ["month_number", "month"],
    "buyer_gstin": [
        "buyer_gstin",
        "customer_gstin",
        "recipient_gstin",
        "billing_gstin",
    ],
    "invoice_no": [
        "invoice_no",
        "invoice_number",
        "sub_order_num",
        "sub_order_no",
        "order_id",
    ],
    "invoice_date": [
        "invoice_date",
        "order_date",
        "date",
    ],
}


class MeeshoReportError(ValueError):
    """Raised when the uploaded Meesho report or parameters are invalid."""


def _normalize_col(name: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(name).strip().lower()).strip("_")


def _detect_columns(df: pd.DataFrame) -> dict[str, str | None]:
    norm_to_orig = {_normalize_col(c): str(c) for c in df.columns}
    detected: dict[str, str | None] = {}
    for field, aliases in COLUMN_ALIASES.items():
        match = None
        for alias in aliases:
            if alias in norm_to_orig:
                match = norm_to_orig[alias]
                break
        detected[field] = match
    return detected


def resolve_state_code(raw_state: Any) -> str | None:
    """Convert a state name or 2-digit code into a valid GST 2-digit state code."""
    if raw_state is None or (isinstance(raw_state, float) and pd.isna(raw_state)):
        return None
    text = str(raw_state).strip()
    if not text:
        return None

    # Handle values like "27-Maharashtra" or "27"
    code_match = re.match(r"^(\d{1,2})(?:\s*[-:]\s*.*)?$", text)
    if code_match:
        code = code_match.group(1).zfill(2)
        if code in CODE_TO_STATE_NAME:
            return code

    cleaned = re.sub(r"\s+", " ", text.lower()).strip()
    return STATE_NAME_TO_CODE.get(cleaned)


def _to_float(val: Any, default: float = 0.0) -> float:
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return default
    if isinstance(val, (int, float)):
        return float(val)
    cleaned = re.sub(r"[^0-9.\-]", "", str(val))
    if not cleaned or cleaned in {"-", "."}:
        return default
    return float(cleaned)


def _to_int(val: Any, default: int = 0) -> int:
    return round(_to_float(val, float(default)))


def _load_single_file(content: bytes, filename: str) -> list[tuple[str, str, pd.DataFrame]]:
    """Return list of (source_filename, sheet_name, DataFrame) from a single file."""
    lower = filename.lower()
    buf = io.BytesIO(content)
    if lower.endswith(".csv"):
        return [(filename, "Sheet1", pd.read_csv(buf))]
    if lower.endswith((".xlsx", ".xls")):
        raw_sheets = pd.read_excel(buf, sheet_name=None)
        return [
            (filename, str(sheet_name), df)
            for sheet_name, df in raw_sheets.items()
            if not df.empty
        ]
    if lower.endswith(".zip"):
        entries: list[tuple[str, str, pd.DataFrame]] = []
        with zipfile.ZipFile(buf) as zf:
            for member in zf.namelist():
                if member.endswith("/") or member.startswith("__MACOSX"):
                    continue
                if member.lower().endswith((".xlsx", ".xls", ".csv")):
                    entries.extend(_load_single_file(zf.read(member), member))
        if not entries:
            raise MeeshoReportError(f"No Excel or CSV files found inside '{filename}'.")
        return entries
    raise MeeshoReportError("Unsupported file format. Please upload .zip, .xlsx, .xls, or .csv.")


def _load_all_sources(files: list[tuple[bytes, str]]) -> list[tuple[str, str, pd.DataFrame]]:
    sources: list[tuple[str, str, pd.DataFrame]] = []
    for content, filename in files:
        sources.extend(_load_single_file(content, filename))
    return sources


def _is_reverse_name(name: str) -> bool:
    lower = name.lower()
    return any(k in lower for k in ("reverse", "return", "credit", "rto", "cn"))


def _is_return_row(status_val: Any) -> bool:
    if status_val is None or (isinstance(status_val, float) and pd.isna(status_val)):
        return False
    lower = str(status_val).strip().lower()
    return any(k in lower for k in ("return", "reverse", "rto", "credit", "refund", "cancel"))


def _extract_metadata(sources: list[tuple[str, str, pd.DataFrame]]) -> tuple[str | None, str | None, str | None]:
    """Best-effort extraction of supplier GSTIN, filing period (MMYYYY), and ECO GSTIN."""
    detected_gstin: str | None = None
    detected_fp: str | None = None
    detected_eco: str | None = None

    for _, _, df in sources:
        cols = _detect_columns(df)
        if not detected_gstin and cols["supplier_gstin"]:
            vals = df[cols["supplier_gstin"]].dropna()
            if not vals.empty:
                candidate = str(vals.iloc[0]).strip().upper()
                if GSTIN_REGEX.match(candidate):
                    detected_gstin = candidate

        if not detected_eco and cols["eco_gstin"]:
            vals = df[cols["eco_gstin"]].dropna()
            if not vals.empty:
                candidate = str(vals.iloc[0]).strip().upper()
                if GSTIN_REGEX.match(candidate):
                    detected_eco = candidate

        if not detected_fp and cols["month_number"] and cols["financial_year"]:
            months = df[cols["month_number"]].dropna()
            years = df[cols["financial_year"]].dropna()
            if not months.empty and not years.empty:
                m = _to_int(months.iloc[0])
                y = _to_int(years.iloc[0])
                if 1 <= m <= 12 and 2000 <= y <= 2100:
                    detected_fp = f"{m:02d}{y}"

    return detected_gstin, detected_fp, detected_eco


@dataclass
class _LineItem:
    pos: str
    rate: float
    hsn: str
    qty: int
    taxable: float
    invoice_val: float
    igst: float
    cgst: float
    sgst: float
    buyer_gstin: str | None
    invoice_no: str
    invoice_date: str
    is_return: bool


def _extract_items(
    sources: list[tuple[str, str, pd.DataFrame]],
    supplier_state: str,
) -> tuple[list[_LineItem], list[str]]:
    items: list[_LineItem] = []
    warnings: list[str] = []

    for source_file, sheet_name, df in sources:
        df = df.dropna(how="all")
        if df.empty:
            continue

        cols = _detect_columns(df)
        missing = [req for req in ("state", "taxable_value", "gst_rate") if not cols[req]]
        if missing:
            if len(sources) > 1:
                warnings.append(
                    f"Skipped '{source_file}:{sheet_name}' (missing columns: {', '.join(missing)})."
                )
                continue
            raise MeeshoReportError(
                f"Missing required columns in '{source_file}:{sheet_name}': {', '.join(missing)}. "
                f"Found columns: {list(df.columns)}"
            )

        file_or_sheet_is_reverse = _is_reverse_name(source_file) or _is_reverse_name(sheet_name)

        for idx, row in df.iterrows():
            pos = resolve_state_code(row[cols["state"]])  # type: ignore[index]
            if not pos:
                warnings.append(
                    f"{source_file}:{sheet_name} row {idx + 2}: unrecognized state '{row[cols['state']]}', skipped."
                )
                continue

            taxable_raw = _to_float(row[cols["taxable_value"]])  # type: ignore[index]
            rate = _to_float(row[cols["gst_rate"]])  # type: ignore[index]
            if taxable_raw == 0.0:
                continue

            status_is_return = _is_return_row(row[cols["order_status"]]) if cols["order_status"] else False
            has_return_date = (
                bool(cols["cancel_return_date"])
                and pd.notna(row[cols["cancel_return_date"]])
                and str(row[cols["cancel_return_date"]]).strip() != ""
            )
            is_return = file_or_sheet_is_reverse or status_is_return or has_return_date or taxable_raw < 0
            sign = -1.0 if is_return else 1.0
            taxable = abs(taxable_raw) * sign

            qty_raw = _to_int(row[cols["quantity"]], 1) if cols["quantity"] else 1
            qty = abs(qty_raw) * (-1 if is_return else 1)

            hsn = "999999"
            if cols["hsn"] and pd.notna(row[cols["hsn"]]):
                hsn_str = re.sub(r"\.0$", "", str(row[cols["hsn"]]).strip())
                if hsn_str:
                    hsn = hsn_str

            is_inter = pos != supplier_state
            igst = _to_float(row[cols["igst"]]) if cols["igst"] else 0.0
            cgst = _to_float(row[cols["cgst"]]) if cols["cgst"] else 0.0
            sgst = _to_float(row[cols["sgst"]]) if cols["sgst"] else 0.0

            if igst == 0.0 and cgst == 0.0 and sgst == 0.0:
                if cols["tax_amount"] and pd.notna(row[cols["tax_amount"]]):
                    total_tax = abs(_to_float(row[cols["tax_amount"]])) * sign
                elif rate > 0:
                    total_tax = taxable * (rate / 100.0)
                else:
                    total_tax = 0.0

                if is_inter:
                    igst = total_tax
                else:
                    cgst = total_tax / 2.0
                    sgst = total_tax / 2.0
            else:
                igst = abs(igst) * sign
                cgst = abs(cgst) * sign
                sgst = abs(sgst) * sign

            if cols["invoice_value"] and pd.notna(row[cols["invoice_value"]]):
                inv_val = abs(_to_float(row[cols["invoice_value"]])) * sign
            else:
                inv_val = taxable + igst + cgst + sgst

            buyer_gstin = None
            if cols["buyer_gstin"] and pd.notna(row[cols["buyer_gstin"]]):
                candidate = str(row[cols["buyer_gstin"]]).strip().upper()
                if GSTIN_REGEX.match(candidate):
                    buyer_gstin = candidate

            inv_no = ""
            if cols["invoice_no"] and pd.notna(row[cols["invoice_no"]]):
                inv_no = str(row[cols["invoice_no"]]).strip()

            inv_date = ""
            if cols["invoice_date"] and pd.notna(row[cols["invoice_date"]]):
                inv_date = str(row[cols["invoice_date"]]).strip()[:10]

            items.append(
                _LineItem(
                    pos=pos,
                    rate=rate,
                    hsn=hsn,
                    qty=qty,
                    taxable=taxable,
                    invoice_val=inv_val,
                    igst=igst,
                    cgst=cgst,
                    sgst=sgst,
                    buyer_gstin=buyer_gstin,
                    invoice_no=inv_no,
                    invoice_date=inv_date,
                    is_return=is_return,
                )
            )

    if not items:
        raise MeeshoReportError("No valid taxable transactions found in the uploaded Meesho report.")

    return items, warnings


def inspect_meesho_files(files: list[tuple[bytes, str]]) -> dict[str, Any]:
    """Inspect sheet names, row counts, and auto-detected metadata/columns of Meesho reports."""
    sources = _load_all_sources(files)
    detected_gstin, detected_fp, detected_eco = _extract_metadata(sources)
    sheet_summaries = []
    for source_file, sheet_name, df in sources:
        sheet_summaries.append(
            {
                "file": source_file,
                "sheet_name": sheet_name,
                "row_count": len(df),
                "is_return_source": _is_reverse_name(source_file) or _is_reverse_name(sheet_name),
                "columns": [str(c) for c in df.columns],
                "detected_mapping": _detect_columns(df),
            }
        )
    return {
        "detected_gstin": detected_gstin,
        "detected_fp": detected_fp,
        "detected_eco_gstin": detected_eco,
        "sheets": sheet_summaries,
    }


def inspect_meesho_excel(content: bytes, filename: str) -> dict[str, Any]:
    """Inspect a single Meesho Excel, CSV, or ZIP file."""
    return inspect_meesho_files([(content, filename)])


def generate_gstr1_from_meesho(
    content: bytes | None = None,
    filename: str = "meesho_report.xlsx",
    gstin: str | None = None,
    fp: str | None = None,
    eco_gstin: str | None = None,
    files: list[tuple[bytes, str]] | None = None,
) -> dict[str, Any]:
    """Parse Meesho Excel/CSV/ZIP report(s) and build a GSTN-compliant GSTR-1 JSON payload."""
    file_list = files if files is not None else ([(content, filename)] if content is not None else [])
    if not file_list:
        raise MeeshoReportError("No report file provided.")

    sources = _load_all_sources(file_list)
    meta_gstin, meta_fp, meta_eco = _extract_metadata(sources)

    resolved_gstin = (gstin or meta_gstin or "").strip().upper()
    if not GSTIN_REGEX.match(resolved_gstin):
        raise MeeshoReportError(
            "Invalid or missing GSTIN. Expected 15-character GSTIN (e.g. 23EGMPA6366M1Z1)."
        )

    resolved_fp = (fp or meta_fp or "").strip()
    if not FP_REGEX.match(resolved_fp):
        raise MeeshoReportError(
            "Invalid or missing filing period (fp). Expected MMYYYY format (e.g. 102026)."
        )

    resolved_eco = (eco_gstin or meta_eco or "").strip().upper() or None
    if resolved_eco and not GSTIN_REGEX.match(resolved_eco):
        raise MeeshoReportError("Invalid E-Commerce Operator GSTIN format.")

    supplier_state = resolved_gstin[:2]
    items, warnings = _extract_items(sources, supplier_state)

    b2cs_buckets: dict[tuple[str, str, float], dict[str, float]] = defaultdict(
        lambda: {"txval": 0.0, "iamt": 0.0, "camt": 0.0, "samt": 0.0}
    )
    hsn_buckets: dict[tuple[str, float], dict[str, float]] = defaultdict(
        lambda: {"qty": 0, "val": 0.0, "txval": 0.0, "iamt": 0.0, "camt": 0.0, "samt": 0.0}
    )

    forward_count = 0
    return_count = 0

    for item in items:
        if item.is_return:
            return_count += 1
        else:
            forward_count += 1

        sply_ty = "INTER" if item.pos != supplier_state else "INTRA"
        b2cs_key = (sply_ty, item.pos, item.rate)
        b2cs_buckets[b2cs_key]["txval"] += item.taxable
        b2cs_buckets[b2cs_key]["iamt"] += item.igst
        b2cs_buckets[b2cs_key]["camt"] += item.cgst
        b2cs_buckets[b2cs_key]["samt"] += item.sgst

        hsn_key = (item.hsn, item.rate)
        hsn_buckets[hsn_key]["qty"] += item.qty
        hsn_buckets[hsn_key]["val"] += item.invoice_val
        hsn_buckets[hsn_key]["txval"] += item.taxable
        hsn_buckets[hsn_key]["iamt"] += item.igst
        hsn_buckets[hsn_key]["camt"] += item.cgst
        hsn_buckets[hsn_key]["samt"] += item.sgst

    b2cs_list = []
    for (sply_ty, pos, rate), agg in sorted(b2cs_buckets.items()):
        entry: dict[str, Any] = {
            "sply_ty": sply_ty,
            "rt": round(rate, 2) if rate % 1 else int(rate),
            "typ": "E" if resolved_eco else "OE",
            "pos": pos,
            "txval": round(agg["txval"], 2),
            "iamt": round(agg["iamt"], 2),
            "camt": round(agg["camt"], 2),
            "samt": round(agg["samt"], 2),
            "csamt": 0,
        }
        if resolved_eco:
            entry["etin"] = resolved_eco
        b2cs_list.append(entry)

    hsn_data = []
    for idx, ((hsn_code, rate), agg) in enumerate(sorted(hsn_buckets.items()), start=1):
        hsn_data.append(
            {
                "num": idx,
                "hsn_sc": hsn_code,
                "uqc": "NOS",
                "qty": int(agg["qty"]),
                "rt": round(rate, 2) if rate % 1 else int(rate),
                "val": round(agg["val"], 2),
                "txval": round(agg["txval"], 2),
                "iamt": round(agg["iamt"], 2),
                "camt": round(agg["camt"], 2),
                "samt": round(agg["samt"], 2),
                "csamt": 0,
            }
        )

    gstr1_payload: dict[str, Any] = {
        "gstin": resolved_gstin,
        "fp": resolved_fp,
        "version": "GST3.0.4",
        "hash": "hash",
        "b2cs": b2cs_list,
        "hsn": {"data": hsn_data},
    }

    summary = {
        "forward_rows": forward_count,
        "return_rows": return_count,
        "b2cs_groups": len(b2cs_list),
        "hsn_groups": len(hsn_data),
        "total_taxable_value": round(sum(e["txval"] for e in b2cs_list), 2),
        "total_igst": round(sum(e["iamt"] for e in b2cs_list), 2),
        "total_cgst": round(sum(e["camt"] for e in b2cs_list), 2),
        "total_sgst": round(sum(e["samt"] for e in b2cs_list), 2),
        "warnings": warnings,
    }

    return {"gstr1": gstr1_payload, "summary": summary}
