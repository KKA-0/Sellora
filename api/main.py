import sys
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from routers.gst import router as gst_router
from routers.inventory import router as inventory_router
from routers.overview import router as overview_router
from routers.packaging import router as packaging_router
from routers.sync import router as sync_router

app = FastAPI(
    title="Sellora API",
    version="0.1.4",
    description="Backend API for Sellora Multi-Channel E-Commerce & GST Engine",
)

# Enable CORS for Tauri desktop client and local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:1420",
        "http://127.0.0.1:1420",
        "http://localhost:5173",
        "tauri://localhost",
        "*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(overview_router)
app.include_router(inventory_router)
app.include_router(gst_router)
app.include_router(sync_router)
app.include_router(packaging_router)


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
        version="0.1.4",
    )


def main():
    import uvicorn

    is_frozen = getattr(sys, "frozen", False)
    if is_frozen:
        uvicorn.run(
            app,
            host="127.0.0.1",
            port=8000,
            log_level="warning",
            access_log=False,
        )
    else:
        uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)


if __name__ == "__main__":
    import multiprocessing

    multiprocessing.freeze_support()
    main()
