"""Parse a Meesho Inventory Update workbook into inventory item dicts."""

from __future__ import annotations

import io
from collections import defaultdict
from typing import Any


class MeeshoInventoryError(ValueError):
    """Raised when a Meesho inventory workbook cannot be parsed."""


# Header row (row 1): SERIAL NO, CATALOG NAME, CATALOG ID, PRODUCT NAME,
# PRODUCT ID, STYLE ID, VARIATION ID, VARIATION, STOCK, SYSTEM STOCK COUNT,
# YOUR STOCK COUNT. Row 2 is a description row and is skipped.
_COL = {
    "catalog_name": 1,
    "product_name": 3,
    "product_id": 4,
    "style_id": 5,
    "variation": 7,
    "sys_stock": 9,
}


def parse_meesho_inventory_xlsx(content: bytes) -> dict[str, Any]:
    """
    Parse a Meesho Inventory Update Excel (.xlsx) file.

    Columns used:
      - STYLE ID → sku (required)
      - PRODUCT NAME → title
      - CATALOG NAME → catalog (used to build title if product name is empty)
      - VARIATION → size / variant label
      - SYSTEM STOCK COUNT → stock

    Returns a list of InventoryItem-compatible dicts, one per unique STYLE ID.
    When multiple rows share the same STYLE ID (size variants), their stocks are
    summed and variation labels are collected.
    """
    try:
        import openpyxl
    except ImportError as exc:
        raise ImportError("openpyxl is not installed. Run: pip install openpyxl") from exc

    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise MeeshoInventoryError(f"Failed to open Excel file: {exc}") from exc

    ws = wb.active
    groups: dict[str, dict[str, Any]] = defaultdict(
        lambda: {
            "sku": "",
            "title": "",
            "catalog": "",
            "stock": 0,
            "variations": [],
            "product_ids": set(),
        }
    )

    for row in ws.iter_rows(min_row=3, values_only=True):
        if not row or not row[_COL["style_id"]]:
            continue

        style_id = str(row[_COL["style_id"]]).strip()
        product_name = str(row[_COL["product_name"]] or "").strip()
        catalog_name = str(row[_COL["catalog_name"]] or "").strip()
        variation = str(row[_COL["variation"]] or "").strip()
        product_id = str(row[_COL["product_id"]] or "").strip()

        raw_stock = row[_COL["sys_stock"]]
        try:
            stock_count = int(raw_stock) if raw_stock not in (None, "") else 0
        except (ValueError, TypeError):
            stock_count = 0

        group = groups[style_id]
        group["sku"] = style_id
        if not group["title"]:
            group["title"] = product_name or catalog_name
        if not group["catalog"]:
            group["catalog"] = catalog_name
        group["stock"] += stock_count
        if variation and variation not in group["variations"]:
            group["variations"].append(variation)
        if product_id:
            group["product_ids"].add(product_id)

    wb.close()

    if not groups:
        raise MeeshoInventoryError("No valid STYLE ID rows found in the file.")

    items = []
    for idx, (style_id, group) in enumerate(groups.items()):
        variation_label = ", ".join(group["variations"]) if group["variations"] else ""
        full_title = group["title"]
        if variation_label:
            full_title = f"{full_title} [{variation_label}]"

        items.append(
            {
                "id": f"msh-{style_id}-{idx}",
                "sku": group["sku"],
                "title": full_title,
                "catalog": group["catalog"],
                "channel": "Meesho",
                "stock": group["stock"],
                "listingPrice": 0,
                "sellerPrice": 0,
                "variations": group["variations"],
                "updatedAt": None,
            }
        )

    return {
        "source": "meesho_inventory_update",
        "total": len(items),
        "items": items,
    }
