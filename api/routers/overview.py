from typing import Optional

from fastapi import APIRouter

from overview import build_overview_metrics

router = APIRouter()


@router.get("/api/overview")
def get_overview_metrics(
    channel: Optional[str] = "All",
    period: Optional[str] = "this_month",
):
    """Returns aggregated gross sales, net settlements, returns, and net profit metrics."""
    return build_overview_metrics(channel, period)
