"""Placeholder overview metrics until live channel data is wired in."""

from __future__ import annotations


def build_overview_metrics(channel: str | None = "All", period: str | None = "this_month") -> dict:
    """Return aggregated gross sales, net settlements, returns, and net profit metrics."""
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
