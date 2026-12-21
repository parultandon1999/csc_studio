/**
 * Lightweight daily print-job & customer billing log stored in localStorage.
 */

export interface PrintJobRecord {
  id: string;
  timestamp: number;
  paper: string;
  tiles: number;
  rate: number;
  amount: number;
  note?: string;
}

const JOBS_STORAGE_KEY = "csc-studio-jobs";
const MAX_JOBS = 120;

export function loadPrintJobs(): PrintJobRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(JOBS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PrintJobRecord[]) : [];
  } catch {
    return [];
  }
}

export function savePrintJobs(jobs: PrintJobRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(JOBS_STORAGE_KEY, JSON.stringify(jobs.slice(0, MAX_JOBS)));
  } catch {
    /* ignore quota errors */
  }
}

export function addPrintJob(entry: Omit<PrintJobRecord, "id" | "timestamp">): PrintJobRecord[] {
  const next: PrintJobRecord[] = [
    {
      ...entry,
      id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    },
    ...loadPrintJobs(),
  ].slice(0, MAX_JOBS);
  savePrintJobs(next);
  return next;
}

export function removePrintJob(id: string): PrintJobRecord[] {
  const next = loadPrintJobs().filter((j) => j.id !== id);
  savePrintJobs(next);
  return next;
}

export function clearPrintJobs(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(JOBS_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function isToday(ts: number): boolean {
  const d = new Date(ts);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

/** Opens a crisp, standalone printable receipt window for the given job(s). */
export function openReceiptWindow(
  shop: { name: string; phone: string },
  jobs: PrintJobRecord[],
  heading = "Customer Receipt",
  extras?: { upiId?: string; gstPercent?: number },
) {
  const subtotal = jobs.reduce((s, j) => s + j.amount, 0);
  const gstPct = extras?.gstPercent && extras.gstPercent > 0 ? extras.gstPercent : 0;
  const gstAmount = subtotal * (gstPct / 100);
  const total = subtotal + gstAmount;
  const rows = jobs
    .map(
      (j) => `
      <tr>
        <td style="padding:6px 0;border-bottom:1px dashed #e4e4e7;">
          ${escapeHtml(j.paper)} · ${j.tiles} photo${j.tiles !== 1 ? "s" : ""}
          ${j.note ? `<div style="font-size:10px;color:#64748b;">${escapeHtml(j.note)}</div>` : ""}
          <div style="font-size:10px;color:#64748b;">${new Date(j.timestamp).toLocaleString()}</div>
        </td>
        <td style="padding:6px 0;border-bottom:1px dashed #e4e4e7;text-align:right;font-family:monospace;font-weight:600;">
          ₹${j.amount.toFixed(2)}
        </td>
      </tr>`,
    )
    .join("");

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(heading)}</title>
  <style>
    body { font-family: Inter, system-ui, sans-serif; color: #0f172a; max-width: 340px; margin: 24px auto; padding: 16px; }
    h1 { font-size: 16px; margin: 0 0 2px; text-align: center; }
    .sub { font-size: 11px; color: #64748b; text-align: center; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .row { display: flex; justify-content: space-between; font-size: 11px; color: #475569; margin-top: 6px; }
    .total { display: flex; justify-content: space-between; font-size: 14px; font-weight: 700; margin-top: 10px; padding-top: 8px; border-top: 1.5px solid #0f172a; }
    .upi { margin-top: 10px; text-align: center; font-size: 10.5px; color: #334155; font-family: monospace; background: #f4f4f5; padding: 6px; border-radius: 6px; }
    .btn { margin-top: 16px; width: 100%; padding: 8px; background: #18181b; color: #fff; border: 0; border-radius: 8px; font-size: 12px; cursor: pointer; }
    @media print { .btn { display: none; } body { margin: 0; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(shop.name || "CSC Studio Pro")}</h1>
  <div class="sub">${escapeHtml(shop.phone || heading)}</div>
  <table>${rows}</table>
  ${gstPct > 0 ? `<div class="row"><span>Subtotal</span><span style="font-family:monospace;">₹${subtotal.toFixed(2)}</span></div><div class="row"><span>GST (${gstPct}%)</span><span style="font-family:monospace;">₹${gstAmount.toFixed(2)}</span></div>` : ""}
  <div class="total"><span>Total</span><span style="font-family:monospace;">₹${total.toFixed(2)}</span></div>
  ${extras?.upiId ? `<div class="upi">UPI: ${escapeHtml(extras.upiId)}</div>` : ""}
  <div class="sub" style="margin-top:14px;">Thank you!</div>
  <button class="btn" onclick="window.print()">Print Receipt</button>
</body>
</html>`;

  const w = window.open("", "_blank", "width=420,height=620");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}

/** Exports saved job logs as a CSV file for Excel / shop accounting. */
export function exportJobsCsv(jobs: PrintJobRecord[]) {
  const header = "Date,Time,Paper,Photos,Rate,Amount,Note";
  const rows = jobs.map((j) => {
    const d = new Date(j.timestamp);
    const note = (j.note ?? "").replace(/"/g, '""');
    return `${d.toLocaleDateString()},${d.toLocaleTimeString()},"${j.paper}",${j.tiles},${j.rate},${j.amount.toFixed(2)},"${note}"`;
  });
  const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `CSC_Jobs_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a true-scale 50 mm / 2 in calibration sheet to verify printer accuracy. */
export function openCalibrationSheet() {
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>CSC Printer Calibration Sheet</title>
  <style>
    @page { margin: 10mm; }
    body { font-family: Inter, system-ui, sans-serif; color: #0f172a; margin: 12mm; }
    h1 { font-size: 16px; margin: 0 0 4px; }
    p { font-size: 11px; color: #475569; margin: 0 0 16px; }
    .row { display: flex; gap: 12mm; align-items: flex-start; flex-wrap: wrap; }
    .box50 { width: 50mm; height: 50mm; border: 0.4mm solid #0f172a; display: flex; align-items: center; justify-content: center; font-family: monospace; font-size: 11px; font-weight: 700; box-sizing: border-box; }
    .boxPass { width: 35mm; height: 45mm; border: 0.4mm dashed #2563eb; display: flex; align-items: center; justify-content: center; font-family: monospace; font-size: 10px; color: #2563eb; box-sizing: border-box; }
    .boxId { width: 85.6mm; height: 54mm; border: 0.4mm solid #16a34a; display: flex; align-items: center; justify-content: center; font-family: monospace; font-size: 11px; color: #16a34a; margin-top: 10mm; box-sizing: border-box; }
    .ruler { width: 100mm; height: 10mm; border-top: 0.4mm solid #0f172a; margin-top: 10mm; position: relative; }
    .tick { position: absolute; top: 0; width: 0.3mm; background: #0f172a; }
    .btn { margin-top: 12mm; padding: 8px 16px; background: #18181b; color: #fff; border: 0; border-radius: 6px; font-size: 12px; cursor: pointer; }
    @media print { .btn { display: none; } body { margin: 0; } }
  </style>
</head>
<body>
  <h1>CSC Studio Pro — Printer Scale Calibration</h1>
  <p>Print at <b>100% / Actual Size</b> (disable "Fit to page"). Measure the boxes below with a physical ruler.</p>
  <div class="row">
    <div class="box50">50 × 50 mm</div>
    <div class="boxPass">35 × 45 mm<br/>Passport</div>
  </div>
  <div class="boxId">85.6 × 54 mm (CR80 Aadhaar / PAN)</div>
  <div class="ruler">
    ${Array.from({ length: 11 }, (_, i) => `<div class="tick" style="left:${i * 10}mm;height:${i % 5 === 0 ? 7 : 4}mm;"></div><span style="position:absolute;left:${i * 10}mm;top:7.5mm;font-size:8px;font-family:monospace;transform:translateX(-50%);">${i}</span>`).join("")}
    <span style="position:absolute;right:0;top:-5mm;font-size:8px;font-family:monospace;">10 cm (100 mm)</span>
  </div>
  <button class="btn" onclick="window.print()">Print Calibration Sheet</button>
</body>
</html>`;
  const w = window.open("", "_blank", "width=760,height=640");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}
