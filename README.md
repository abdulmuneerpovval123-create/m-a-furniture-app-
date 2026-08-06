# M A FURNITURE — Stock Control, Product Master, BOM & Cut Optimizer

Web app for **M A FURNITURE**: stock control, Product Master with **custom variants** (finish / size / colour), Bill of Materials, cloud sync, Excel import/export, and sheet cutting layouts. Built for catalogues of **1200+ products**.

## Features

### Role-based portals
- **Staff / Admin** — Ops (CRM, quotes, billing, sheet racks, waste, production orders), Design, Cut Planner, Product Master
- **B2B dealers** — Portal quotes & offers, custom requests, Design Studio, AR preview
- **B2C homeowners** — Offers, custom design requests, Design Studio, AR preview
- Demo logins on the sign-in screen (seeded locally)

### Ops suite
- CRM with B2B / B2C contacts
- Quotations → invoices (billing)
- Sheet inventory by **color, size, rack, shelf**
- Waste targets, cut-job waste log, offcut locations + reuse recommendations from Cut Planner

### Design & AR
- 2D elevation drawing → live 3D isometric preview
- Production orders with height, width, handle type, and 3D picture
- Customer portal offers + custom design requests
- In-home AR preview entry (WebXR / mobile)

### Stock control
- On-hand qty, reorder level, and location for **materials**, **products**, and **variants**
- Receive / issue / produce / stock-count movements with history
- Low-stock filters and badges across lists

### Product Master & variants
- Parent products (families) plus unlimited **custom variants** (e.g. Walnut / White / sizes)
- Each variant has its own SKU, price, and stock
- Paginated search (80 per page) for large catalogues

### Bill of Materials
- Shared BOM per product (inherited by variants)
- Optional variant-only BOM extras
- Material cost roll-up and margin vs sell price
- Send panel parts to the Cut Planner

### Production
- Enter **quantity to produce** on any product
- **Preview materials** — BOM × quantity vs on-hand stock
- **Production** button — issues raw materials from stock and adds finished goods
- **Print production list** — shop-floor materials sheet with job reference

### Excel
- Sheets: **Materials**, **Products**, **Variants**, **BOM**, **StockMovements**
- Merge by SKU or full replace; template included

### Cloud database
- Local IndexedDB (works offline)
- Optional **Supabase** push/pull (run `supabase/schema.sql`)
- Embedded config in `js/supabase-config.js`

## Run locally

```bash
python -m http.server 5173
# or: npm start
```

Open `http://localhost:5173` → **Product Master** → Products / Materials / **Stock** / Cloud & Excel.

## Permanent URL

See [DEPLOY.md](DEPLOY.md) for **Netlify from GitHub** (recommended), Netlify Drop, and Vercel. Config: `netlify.toml`, `_redirects`.

## Cloud database (Supabase)

1. Create a free project at [supabase.com](https://supabase.com)
2. SQL Editor → run [`supabase/schema.sql`](supabase/schema.sql) (variants + stock + auth RLS)
3. If you already ran an older schema, also run [`supabase/auth-rls.sql`](supabase/auth-rls.sql)
4. Auth → Users → create staff accounts (or use **Create account** once in the app)
5. Auth → URL Configuration → set **Site URL** to your app URL
6. Copy Project URL + anon key into **Product Master → Cloud & Excel** → Save → Sign in → Test → Push

Local data still works offline in IndexedDB; cloud sync requires sign-in.

## Excel workflow

| Action | Where |
|--------|--------|
| Export all | Cloud & Excel → Export to Excel |
| Template | Download template |
| Import | Import from Excel (merge by SKU or replace) |

**Variants** sheet: `ProductSKU`, `VariantSKU`, `Name`, `Finish`, `Size`, `Colour`, `SellPrice`, `QtyOnHand`, `ReorderLevel`, `Location`, …

## Typical shop workflow

1. Import or create **Materials** (stock + reorder levels)
2. Create **Products** (parent SKUs)
3. Add **Variants** for finishes/sizes (own SKUs + stock)
4. Build **BOM** on the parent product (qty per unit for hinges, sheets, edge banding…)
5. Enter **quantity to produce** → Preview → **Production** (deducts stock) → **Print**
6. Use **Stock** to receive / count remaining materials
7. **Export Excel** or **Push to cloud**
8. Optional: send panels to **Cut Planner**

## Notes

- DB version 2 adds `variants` and `stock_movements` automatically after upgrade.
- Products with variants track finished-goods stock on the variants; simple products use parent qty.
- Currency labels use ₹; stored values are plain numbers.
