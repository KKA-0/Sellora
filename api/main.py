import io
import json
from typing import Optional
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

from gstr1_meesho import (
    MeeshoReportError,
    generate_gstr1_from_meesho,
    inspect_meesho_files,
)
from meesho_sync import (
    MeeshoSection,
    cancel_meesho_sync,
    clear_credentials,
    confirm_meesho_login,
    get_credentials_summary,
    get_sync_job,
    load_saved_payments,
    save_credentials,
    start_meesho_sync_job,
    submit_meesho_credentials,
    summarize_saved_payments,
)

app = FastAPI(
    title="Sellora API",
    version="0.1.0",
    description="Backend API for Sellora Multi-Channel E-Commerce & GST Engine"
)

# Enable CORS for Tauri desktop client and local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:1420",
        "http://127.0.0.1:1420",
        "http://localhost:5173",
        "tauri://localhost",
        "*"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class HealthResponse(BaseModel):
    status: str
    app: str
    version: str


@app.get("/", response_model=HealthResponse)
@app.get("/health", response_model=HealthResponse)
def health_check():
    """Health check endpoint to verify API server is active."""
    return HealthResponse(
        status="healthy",
        app="Sellora API",
        version="0.1.0"
    )


# --- Overview & Analytics ---
@app.get("/api/overview")
def get_overview_metrics(
    channel: Optional[str] = "All",
    period: Optional[str] = "this_month"
):
    """Returns aggregated gross sales, net settlements, returns, and net profit metrics."""
    # Channel weighting
    ch_multiplier = 1.0
    if channel == "Amazon":
        ch_multiplier = 0.52
    elif channel == "Flipkart":
        ch_multiplier = 0.33
    elif channel == "Meesho":
        ch_multiplier = 0.15

    base_gross = 482450
    if period == "today":
        base_gross = 18950
    elif period == "7d":
        base_gross = 124600
    elif period == "last_month":
        base_gross = 412800

    gross_sales = round(base_gross * ch_multiplier)
    marketplace_fees = round(gross_sales * 0.235)
    cogs = round(gross_sales * 0.397)
    net_profit = gross_sales - marketplace_fees - cogs
    net_profit_margin = round((net_profit / gross_sales) * 100, 1) if gross_sales else 0.0
    net_settlement = gross_sales - marketplace_fees
    gst_liability = round(gross_sales * 0.071)

    return {
        "channel": channel,
        "period": period,
        "gross_sales": gross_sales,
        "marketplace_fees": marketplace_fees,
        "cogs": cogs,
        "net_profit": net_profit,
        "net_profit_margin_pct": net_profit_margin,
        "net_settlement": net_settlement,
        "gst_liability": gst_liability,
        "return_rate_pct": 11.8,
    }


# --- Inventory Endpoints ---
class InventoryItemSchema(BaseModel):
    sku: str
    title: str
    channel: str
    stock: int
    listing_price: float
    seller_price: float
    hsn: Optional[str] = None
    gst_rate: Optional[float] = 18.0


@app.post("/api/inventory/upload")
async def upload_inventory_sheet(file: UploadFile = File(...)):
    """Upload and parse an inventory/catalog spreadsheet (.csv, .xlsx)."""
    filename = file.filename or ""
    if not (filename.endswith(".csv") or filename.endswith(".xlsx") or filename.endswith(".tsv")):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file format. Please upload .csv, .tsv or .xlsx."
        )

    content = await file.read()
    return {
        "filename": filename,
        "bytes_received": len(content),
        "message": f"Successfully received {filename} for parsing."
    }


# --- Settlements & GST Endpoints ---
@app.get("/api/gst/status")
def get_gst_filing_status():
    """Returns upcoming GSTR-1 and GSTR-3B compliance filing deadlines."""
    return {
        "gstr1_due_day": 11,
        "gstr3b_due_day": 20,
        "status": "ready_for_generation",
        "pending_invoices_count": 142
    }


@app.post("/api/gst/meesho/inspect")
async def inspect_meesho_report(
    file: UploadFile | None = File(None),
    files: list[UploadFile] | None = File(None),
):
    """Inspect sheet names and detected columns in uploaded Meesho Excel/CSV/ZIP report(s)."""
    uploads = [u for u in ([file] if file else []) + (files or []) if u is not None]
    if not uploads:
        raise HTTPException(status_code=400, detail="Please upload at least one Meesho report file.")
    file_tuples = [(await u.read(), u.filename or "report.xlsx") for u in uploads]
    try:
        return inspect_meesho_files(file_tuples)
    except MeeshoReportError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/gst/meesho/gstr1")
async def create_gstr1_from_meesho(
    file: UploadFile | None = File(None, description="Single Meesho .zip, .xlsx, or .csv file"),
    files: list[UploadFile] | None = File(None, description="Multiple Meesho files (e.g. tcs_sales.xlsx + tcs_sales_return.xlsx)"),
    gstin: str | None = Form(None, description="Supplier 15-character GSTIN (auto-detected from Meesho report if omitted)"),
    fp: str | None = Form(None, description="Filing period in MMYYYY format (auto-detected if omitted)"),
    eco_gstin: str | None = Form(None, description="Optional E-Commerce Operator GSTIN (auto-detected if present)"),
    download: bool = Form(False, description="Return downloadable GSTR-1 .json file"),
):
    """Generate GSTN-compliant GSTR-1 JSON from Meesho GST/Sales report Excel or ZIP files."""
    uploads = [u for u in ([file] if file else []) + (files or []) if u is not None]
    if not uploads:
        raise HTTPException(status_code=400, detail="Please upload at least one Meesho report file.")
    file_tuples = [(await u.read(), u.filename or "meesho_report.xlsx") for u in uploads]
    try:
        result = generate_gstr1_from_meesho(
            files=file_tuples,
            gstin=gstin,
            fp=fp,
            eco_gstin=eco_gstin,
        )
    except MeeshoReportError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if download:
        gstr1_data = result["gstr1"]
        out_name = f"GSTR1_{gstr1_data['gstin']}_{gstr1_data['fp']}.json"
        return Response(
            content=json.dumps(gstr1_data, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="{out_name}"'},
        )

    return result


# --- Meesho Inventory Import ---
@app.post("/api/inventory/meesho-import")
async def import_meesho_inventory(file: UploadFile = File(...)):
    """
    Parse a Meesho Inventory Update Excel (.xlsx) file.

    Columns used:
      - STYLE ID     → sku  (required)
      - PRODUCT NAME → title
      - CATALOG NAME → catalog (used to build title if product name is too long)
      - VARIATION    → size / variant label
      - SYSTEM STOCK COUNT → stock (current stock figure from Meesho)
      - STOCK        → stock_type  (IN_STOCK / OUT_OF_STOCK / ALL)

    Returns a list of InventoryItem-compatible dicts, one per unique STYLE ID.
    When multiple rows share the same STYLE ID (size variants), their stocks are
    summed and variation labels are collected.
    """
    filename = file.filename or ""
    if not filename.endswith(".xlsx"):
        raise HTTPException(
            status_code=400,
            detail="Only .xlsx files are accepted for Meesho inventory import."
        )

    try:
        import openpyxl
    except ImportError:
        raise HTTPException(
            status_code=500,
            detail="openpyxl is not installed. Run: pip install openpyxl"
        )

    content = await file.read()
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to open Excel file: {exc}")

    ws = wb.active

    # Read all rows; skip row 1 (column headers) and row 2 (description row)
    # Header row (row 1): SERIAL NO, CATALOG NAME, CATALOG ID, PRODUCT NAME,
    #                     PRODUCT ID, STYLE ID, VARIATION ID, VARIATION,
    #                     STOCK, SYSTEM STOCK COUNT, YOUR STOCK COUNT
    COL = {
        "serial":       0,
        "catalog_name": 1,
        "catalog_id":   2,
        "product_name": 3,
        "product_id":   4,
        "style_id":     5,
        "variation_id": 6,
        "variation":    7,
        "stock_type":   8,
        "sys_stock":    9,
        "your_stock":   10,
    }

    # Accumulate by style_id
    from collections import defaultdict
    groups: dict = defaultdict(lambda: {
        "sku": "",
        "title": "",
        "catalog": "",
        "stock": 0,
        "variations": [],
        "product_ids": set(),
    })

    for i, row in enumerate(ws.iter_rows(min_row=3, values_only=True)):
        if not row or not row[COL["style_id"]]:
            continue

        style_id    = str(row[COL["style_id"]]).strip()
        product_name = str(row[COL["product_name"]] or "").strip()
        catalog_name = str(row[COL["catalog_name"]] or "").strip()
        variation    = str(row[COL["variation"]] or "").strip()
        product_id   = str(row[COL["product_id"]] or "").strip()

        # Stock: prefer SYSTEM STOCK COUNT (col index 9)
        raw_stock = row[COL["sys_stock"]]
        try:
            stock_count = int(raw_stock) if raw_stock not in (None, "") else 0
        except (ValueError, TypeError):
            stock_count = 0

        g = groups[style_id]
        g["sku"] = style_id
        if not g["title"]:
            g["title"] = product_name or catalog_name
        if not g["catalog"]:
            g["catalog"] = catalog_name
        g["stock"] += stock_count
        if variation and variation not in g["variations"]:
            g["variations"].append(variation)
        if product_id:
            g["product_ids"].add(product_id)

    wb.close()

    if not groups:
        raise HTTPException(status_code=400, detail="No valid STYLE ID rows found in the file.")

    items = []
    for idx, (style_id, g) in enumerate(groups.items()):
        variation_label = ", ".join(g["variations"]) if g["variations"] else ""
        full_title = g["title"]
        if variation_label:
            full_title = f"{full_title} [{variation_label}]"

        items.append({
            "id":           f"msh-{style_id}-{idx}",
            "sku":          g["sku"],
            "title":        full_title,
            "catalog":      g["catalog"],
            "channel":      "Meesho",
            "stock":        g["stock"],
            "listingPrice": 0,
            "sellerPrice":  0,
            "variations":   g["variations"],
            "updatedAt":    None,
        })

    return {
        "source":    "meesho_inventory_update",
        "total":     len(items),
        "items":     items,
    }


# --- Marketplace Headed-Browser Sync ---
class MeeshoSyncRequest(BaseModel):
    """Payload specifying which Meesho data sections to scrape."""

    sections: list[MeeshoSection] = Field(
        ...,
        min_length=1,
        description="Selected Meesho data sections to sync (orders, payments, returns, inventory).",
    )


@app.post("/api/sync/meesho")
def trigger_meesho_sync(payload: MeeshoSyncRequest):
    """Trigger the Python headed-browser scraper for the selected Meesho sections."""
    # Deduplicate while preserving order
    unique_sections: list[MeeshoSection] = list(dict.fromkeys(payload.sections))
    job = start_meesho_sync_job(unique_sections)
    return {
        **job,
        "message": f"Triggered Meesho headed-browser sync for: {', '.join(unique_sections)}",
    }


@app.get("/api/sync/status/{job_id}")
def get_meesho_sync_status(job_id: str):
    """Fetch the current status and scraped section results for a sync job."""
    job = get_sync_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Sync job '{job_id}' not found.")
    return job


@app.post("/api/sync/meesho/login")
def start_meesho_login_only():
    """Open headed browser to check Meesho login status and save session."""
    job = start_meesho_sync_job([])
    return {
        **job,
        "message": "Opened Meesho headed browser to verify or save login session.",
    }


class MeeshoCredentialsRequest(BaseModel):
    """Meesho Supplier Panel login credentials."""

    username: str = Field(..., min_length=1, description="Meesho email or phone number")
    password: str = Field(..., min_length=1, description="Meesho account password")
    save_credentials: bool = Field(
        default=True,
        description="Whether to save credentials locally for future auto-login.",
    )


@app.get("/api/sync/meesho/credentials")
def get_meesho_credentials_status():
    """Return whether Meesho credentials are saved locally (password is never returned)."""
    return get_credentials_summary()


@app.post("/api/sync/meesho/credentials")
def save_meesho_credentials_endpoint(payload: MeeshoCredentialsRequest):
    """Save Meesho login credentials locally for future syncs."""
    return save_credentials(payload.username, payload.password)


@app.delete("/api/sync/meesho/credentials")
def delete_meesho_credentials_endpoint():
    """Clear saved Meesho login credentials."""
    clear_credentials()
    return {"has_credentials": False, "username": None}


@app.post("/api/sync/meesho/submit-login/{job_id}")
def submit_meesho_login_endpoint(job_id: str, payload: MeeshoCredentialsRequest):
    """Submit Meesho credentials to an awaiting_login job and optionally save them."""
    job = submit_meesho_credentials(
        job_id=job_id,
        username=payload.username,
        password=payload.password,
        save_creds=payload.save_credentials,
    )
    if not job:
        raise HTTPException(status_code=404, detail=f"Sync job '{job_id}' not found.")
    return job


@app.post("/api/sync/meesho/confirm-login/{job_id}")
def confirm_meesho_login_endpoint(job_id: str):
    """Notify an awaiting_login Meesho sync job that the user has logged in."""
    job = confirm_meesho_login(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Sync job '{job_id}' not found.")
    return job


@app.post("/api/sync/meesho/cancel/{job_id}")
def cancel_meesho_sync_endpoint(job_id: str):
    """Cancel an active Meesho sync or login job."""
    job = cancel_meesho_sync(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Sync job '{job_id}' not found.")
    return job


@app.get("/api/sync/meesho/payments")
def get_saved_meesho_payments():
    """Return all locally captured Meesho payment details keyed by date."""
    payments = load_saved_payments()
    return {
        "total_dates": len(payments),
        "dates": sorted(payments.keys(), reverse=True),
        "payments": payments,
    }


@app.get("/api/settlements/meesho")
def get_meesho_settlements_summary():
    """Return structured Meesho settlement payouts, sub-order rows, and SKU analytics."""
    payments = load_saved_payments()
    return summarize_saved_payments(payments)


def main():
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)


if __name__ == "__main__":
    main()
