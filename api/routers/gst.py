import json

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from gstr1_meesho import MeeshoReportError, generate_gstr1_from_meesho, inspect_meesho_files

router = APIRouter()


@router.get("/api/gst/status")
def get_gst_filing_status():
    """Returns upcoming GSTR-1 and GSTR-3B compliance filing deadlines."""
    return {
        "gstr1_due_day": 11,
        "gstr3b_due_day": 20,
        "status": "ready_for_generation",
        "pending_invoices_count": 142,
    }


@router.post("/api/gst/meesho/inspect")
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


@router.post("/api/gst/meesho/gstr1")
async def create_gstr1_from_meesho(
    file: UploadFile | None = File(None, description="Single Meesho .zip, .xlsx, or .csv file"),
    files: list[UploadFile] | None = File(
        None, description="Multiple Meesho files (e.g. tcs_sales.xlsx + tcs_sales_return.xlsx)"
    ),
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
