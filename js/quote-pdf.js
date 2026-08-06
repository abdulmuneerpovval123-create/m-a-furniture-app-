/**
 * Quote / receipt generation — printable summary + downloadable PDF (jsPDF CDN).
 */

import { formatInr } from "./pricing-engine.js";
import { formatDim } from "./units.js";

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildQuoteHtml(quote) {
  const {
    number,
    date,
    customerName,
    modelLabel,
    width,
    height,
    depth,
    unit,
    materialLabel,
    finishLabel,
    brandLabel,
    softClose,
    shelves,
    breakdown,
    total,
    notes,
  } = quote;

  const rows = (breakdown || [])
    .map(
      (b) =>
        `<tr><td>${escapeHtml(b.label)}</td><td style="text-align:right">${escapeHtml(formatInr(b.amount))}</td></tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/>
<title>Quote ${escapeHtml(number)}</title>
<style>
  body{font-family:Georgia,serif;color:#1a1f24;margin:32px;max-width:720px}
  h1{font-size:22px;margin:0 0 4px}
  .muted{color:#5a6570;font-size:13px}
  table{width:100%;border-collapse:collapse;margin-top:18px}
  th,td{padding:8px 6px;border-bottom:1px solid #ddd;font-size:14px}
  th{text-align:left;color:#5a6570;font-weight:600}
  .total{font-size:20px;font-weight:700;margin-top:16px}
  .meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px;font-size:14px}
  @media print{body{margin:12mm}.no-print{display:none}}
</style></head><body>
  <h1>M A FURNITURE — Quote / Receipt</h1>
  <p class="muted">${escapeHtml(number)} · ${escapeHtml(date)}</p>
  <div class="meta">
    <div><strong>Customer</strong><br/>${escapeHtml(customerName || "Walk-in")}</div>
    <div><strong>Base model</strong><br/>${escapeHtml(modelLabel || "—")}</div>
    <div><strong>Dimensions</strong><br/>
      W ${escapeHtml(formatDim(width, unit))} ·
      H ${escapeHtml(formatDim(height, unit))} ·
      D ${escapeHtml(formatDim(depth, unit))}
    </div>
    <div><strong>Spec</strong><br/>
      ${escapeHtml(materialLabel || "—")}<br/>
      ${escapeHtml(finishLabel || "—")}<br/>
      Hardware: ${escapeHtml(brandLabel || "—")}${softClose ? " · Soft-close" : ""}
    </div>
  </div>
  <p class="muted">Shelves / interiors: ${Number(shelves) || 0}</p>
  ${notes ? `<p><strong>Notes</strong><br/>${escapeHtml(notes)}</p>` : ""}
  <table>
    <thead><tr><th>Item</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="total">Total: ${escapeHtml(formatInr(total))}</p>
  <p class="muted no-print">Use Print → Save as PDF, or the Download PDF button in the app.</p>
  <script>window.onload=()=>{/* ready */}</script>
</body></html>`;
}

export function printQuote(quote) {
  const html = buildQuoteHtml(quote);
  const w = window.open("", "_blank", "noopener,noreferrer,width=800,height=900");
  if (!w) throw new Error("Pop-up blocked — allow pop-ups to print.");
  w.document.open();
  w.document.write(html);
  w.document.close();
  setTimeout(() => {
    w.focus();
    w.print();
  }, 250);
}

/**
 * Download a simple PDF via jsPDF from CDN (dynamic import).
 */
export async function downloadQuotePdf(quote) {
  const { jsPDF } = await import("https://cdn.jsdelivr.net/npm/jspdf@2.5.2/+esm");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const margin = 16;
  let y = margin;

  const line = (text, size = 11, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(String(text), 210 - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * (size * 0.45) + 2;
    if (y > 280) {
      doc.addPage();
      y = margin;
    }
  };

  line("M A FURNITURE — Quote / Receipt", 16, true);
  line(`${quote.number} · ${quote.date}`, 10);
  y += 2;
  line(`Customer: ${quote.customerName || "Walk-in"}`, 11, true);
  line(`Base model: ${quote.modelLabel || "—"}`);
  line(
    `Dimensions: W ${formatDim(quote.width, quote.unit)} · H ${formatDim(quote.height, quote.unit)} · D ${formatDim(quote.depth, quote.unit)}`
  );
  line(`Material: ${quote.materialLabel || "—"}`);
  line(`Finish: ${quote.finishLabel || "—"}`);
  line(`Hardware: ${quote.brandLabel || "—"}${quote.softClose ? " · Soft-close" : ""}`);
  line(`Shelves / interiors: ${Number(quote.shelves) || 0}`);
  if (quote.notes) line(`Notes: ${quote.notes}`);
  y += 4;
  line("Cost breakdown", 12, true);
  for (const b of quote.breakdown || []) {
    line(`${b.label}: ${formatInr(b.amount)}`, 10);
  }
  y += 4;
  line(`TOTAL: ${formatInr(quote.total)}`, 14, true);

  const name = `${quote.number || "quote"}.pdf`.replace(/\s+/g, "-");
  doc.save(name);
}
