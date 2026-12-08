from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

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

router = APIRouter()


class MeeshoSyncRequest(BaseModel):
    """Payload specifying which Meesho data sections to scrape."""

    sections: list[MeeshoSection] = Field(
        ...,
        min_length=1,
        description="Selected Meesho data sections to sync (orders, payments, returns, inventory).",
    )


class MeeshoCredentialsRequest(BaseModel):
    """Meesho Supplier Panel login credentials."""

    username: str = Field(..., min_length=1, description="Meesho email or phone number")
    password: str = Field(..., min_length=1, description="Meesho account password")
    save_credentials: bool = Field(
        default=True,
        description="Whether to save credentials locally for future auto-login.",
    )


@router.post("/api/sync/meesho")
def trigger_meesho_sync(payload: MeeshoSyncRequest):
    """Trigger the Python headed-browser scraper for the selected Meesho sections."""
    unique_sections: list[MeeshoSection] = list(dict.fromkeys(payload.sections))
    job = start_meesho_sync_job(unique_sections)
    return {
        **job,
        "message": f"Triggered Meesho headed-browser sync for: {', '.join(unique_sections)}",
    }


@router.get("/api/sync/status/{job_id}")
def get_meesho_sync_status(job_id: str):
    """Fetch the current status and scraped section results for a sync job."""
    job = get_sync_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Sync job '{job_id}' not found.")
    return job


@router.post("/api/sync/meesho/login")
def start_meesho_login_only():
    """Open headed browser to check Meesho login status and save session."""
    job = start_meesho_sync_job([])
    return {
        **job,
        "message": "Opened Meesho headed browser to verify or save login session.",
    }


@router.get("/api/sync/meesho/credentials")
def get_meesho_credentials_status():
    """Return whether Meesho credentials are saved locally (password is never returned)."""
    return get_credentials_summary()


@router.post("/api/sync/meesho/credentials")
def save_meesho_credentials_endpoint(payload: MeeshoCredentialsRequest):
    """Save Meesho login credentials locally for future syncs."""
    return save_credentials(payload.username, payload.password)


@router.delete("/api/sync/meesho/credentials")
def delete_meesho_credentials_endpoint():
    """Clear saved Meesho login credentials."""
    clear_credentials()
    return {"has_credentials": False, "username": None}


@router.post("/api/sync/meesho/submit-login/{job_id}")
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


@router.post("/api/sync/meesho/confirm-login/{job_id}")
def confirm_meesho_login_endpoint(job_id: str):
    """Notify an awaiting_login Meesho sync job that the user has logged in."""
    job = confirm_meesho_login(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Sync job '{job_id}' not found.")
    return job


@router.post("/api/sync/meesho/cancel/{job_id}")
def cancel_meesho_sync_endpoint(job_id: str):
    """Cancel an active Meesho sync or login job."""
    job = cancel_meesho_sync(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Sync job '{job_id}' not found.")
    return job


@router.get("/api/sync/meesho/payments")
def get_saved_meesho_payments():
    """Return all locally captured Meesho payment details keyed by date."""
    payments = load_saved_payments()
    return {
        "total_dates": len(payments),
        "dates": sorted(payments.keys(), reverse=True),
        "payments": payments,
    }


@router.get("/api/settlements/meesho")
def get_meesho_settlements_summary():
    """Return structured Meesho settlement payouts, sub-order rows, and SKU analytics."""
    payments = load_saved_payments()
    return summarize_saved_payments(payments)
