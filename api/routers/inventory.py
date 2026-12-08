from fastapi import APIRouter, File, HTTPException, UploadFile

from meesho_inventory import MeeshoInventoryError, parse_meesho_inventory_xlsx

router = APIRouter()


@router.post("/api/inventory/upload")
async def upload_inventory_sheet(file: UploadFile = File(...)):
    """Upload and parse an inventory/catalog spreadsheet (.csv, .xlsx)."""
    filename = file.filename or ""
    if not (filename.endswith(".csv") or filename.endswith(".xlsx") or filename.endswith(".tsv")):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file format. Please upload .csv, .tsv or .xlsx.",
        )

    content = await file.read()
    return {
        "filename": filename,
        "bytes_received": len(content),
        "message": f"Successfully received {filename} for parsing.",
    }


@router.post("/api/inventory/meesho-import")
async def import_meesho_inventory(file: UploadFile = File(...)):
    """Parse a Meesho Inventory Update Excel (.xlsx) into inventory items."""
    filename = file.filename or ""
    if not filename.endswith(".xlsx"):
        raise HTTPException(
            status_code=400,
            detail="Only .xlsx files are accepted for Meesho inventory import.",
        )

    content = await file.read()
    try:
        return parse_meesho_inventory_xlsx(content)
    except ImportError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except MeeshoInventoryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
