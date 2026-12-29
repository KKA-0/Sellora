import { InventoryItem } from "../types";

export const DEFAULT_SAMPLE_INVENTORY: InventoryItem[] = [
  {
    id: "inv-1",
    sku: "AMZ-COT-SHT-BLU-M",
    title: "Men Pure Cotton Regular Fit Shirt - Sky Blue (M)",
    channel: "Amazon",
    stock: 45,
    listingPrice: 899,
    sellerPrice: 380,
    mrp: 1499,
    hsn: "6205",
    gstRate: 5,
    category: "Apparel",
  },
  {
    id: "inv-2",
    sku: "FK-RUN-SHO-BLK-09",
    title: "Lightweight Breathable Running Shoes - Black (UK 9)",
    channel: "Flipkart",
    stock: 8,
    listingPrice: 1249,
    sellerPrice: 560,
    mrp: 2199,
    hsn: "6404",
    gstRate: 12,
    category: "Footwear",
  },
  {
    id: "inv-3",
    sku: "MSH-SLK-SAREE-RED",
    title: "Traditional Kanjivaram Art Silk Saree with Blouse Piece",
    channel: "Meesho",
    stock: 62,
    listingPrice: 649,
    sellerPrice: 275,
    mrp: 1999,
    hsn: "5007",
    gstRate: 5,
    category: "Ethnic Wear",
  },
  {
    id: "inv-4",
    sku: "AMZ-SS-WAT-BTL-1L",
    title: "Insulated Stainless Steel Water Bottle - 1000ml Matte",
    channel: "Amazon",
    stock: 0,
    listingPrice: 499,
    sellerPrice: 195,
    mrp: 899,
    hsn: "7323",
    gstRate: 18,
    category: "Home & Kitchen",
  },
  {
    id: "inv-5",
    sku: "FK-WL-TWS-EAR-WHT",
    title: "True Wireless Earbuds with ENC 30Hr Playtime - White",
    channel: "Flipkart",
    stock: 14,
    listingPrice: 1099,
    sellerPrice: 480,
    mrp: 2499,
    hsn: "8518",
    gstRate: 18,
    category: "Electronics",
  },
];

export function getInventoryStorageKey(businessName?: string): string {
  return `sellora_inventory_${businessName || "default"}`;
}

export function loadInventoryFromStorage(businessName?: string): InventoryItem[] {
  const storageKey = getInventoryStorageKey(businessName);
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_SAMPLE_INVENTORY;
}
