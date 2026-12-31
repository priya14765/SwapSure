// Pure rules: no DOM and no storage, so they can be tested with Node.
const Logic = (() => {
  const DAY = 86400000;

  // "YYYY-MM-DD" -> whole day number, or null if it is not a real date
  function dayNumber(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return null;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return new Date(t).toISOString().slice(0, 10) === iso ? t / DAY : null;
  }

  const isoFromDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);

  // Today in the phone's local time, not UTC
  function todayIso(d = new Date()) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  const norm = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const num = (v) => (String(v ?? "").trim() === "" ? NaN : Number(v));

  function classify(batch, supplier, today) {
    const expiry = dayNumber(batch.expiry);
    const deadline = expiry - supplier.windowDays;
    const daysLeft = deadline - dayNumber(today);
    let status;
    if (expiry < dayNumber(today)) status = "expired";
    else if (daysLeft < 0) status = "missed";
    else if (daysLeft <= 15) status = "urgent";
    else if (daysLeft <= 60) status = "plan";
    else status = "monitor";
    return { ...batch, supplier, deadline: isoFromDay(deadline), daysLeft, status,
             value: Math.round(batch.qty * batch.cost * 100) / 100 };
  }

  function validateSupplier(s, suppliers) {
    const w = num(s.windowDays);
    if (!norm(s.name)) return "Enter the supplier name.";
    if (!Number.isInteger(w) || w < 0 || w > 3650) return "Return window must be a whole number from 0 to 3650.";
    if (suppliers.some((x) => x.id !== s.id && norm(x.name) === norm(s.name))) return "This supplier already exists.";
    return "";
  }

  function validateBatch(b, batches, suppliers) {
    const qty = num(b.qty), cost = num(b.cost);
    if (!norm(b.name)) return "Enter the medicine name.";
    if (!norm(b.batchNo)) return "Enter the batch number.";
    if (dayNumber(b.expiry) === null) return "Enter a valid expiry date.";
    if (!Number.isInteger(qty) || qty <= 0) return "Quantity must be a whole number above 0.";
    if (!Number.isFinite(cost) || cost < 0) return "Unit cost must be 0 or more.";
    if (!suppliers.some((s) => s.id === b.supplierId)) return "Choose a supplier.";
    const dup = batches.some((x) => x.id !== b.id && x.supplierId === b.supplierId &&
      norm(x.name) === norm(b.name) && norm(x.batchNo) === norm(b.batchNo));
    return dup ? "This medicine and batch already exists for this supplier." : "";
  }

  // Quote every cell and stop spreadsheet apps from running text as a formula
  function csvCell(v) {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function toCsv(rows) {
    const head = ["Supplier", "Medicine", "Batch", "Expiry", "Quantity", "Unit cost", "Value", "Return deadline"];
    const body = rows.map((r) => [r.supplier.name, r.name, r.batchNo, r.expiry, r.qty, r.cost, r.value, r.deadline]);
    return [head, ...body].map((line) => line.map(csvCell).join(",")).join("\r\n");
  }

  function supplierMessage(supplierName, rows) {
    const total = rows.reduce((t, r) => t + r.value, 0);
    const lines = rows.map((r, i) =>
      `${i + 1}. ${r.name}, batch ${r.batchNo}, expiry ${r.expiry}, qty ${r.qty}, value ₹${r.value.toFixed(2)}, return by ${r.deadline}`);
    return `Hello ${supplierName},\n\nWe would like to return these medicines:\n\n${lines.join("\n")}\n\n` +
           `Total value: ₹${total.toFixed(2)}\nPlease confirm the pickup date.\n\nThank you.`;
  }

  // Minimal CSV reader: quoted cells, doubled quotes, CRLF
  function parseCsv(text) {
    const rows = [[""]];
    let quoted = false;
    const s = String(text).replace(/^\ufeff/, "");
    for (let i = 0; i < s.length; i++) {
      const c = s[i], row = rows[rows.length - 1];
      if (quoted) {
        if (c !== '"') row[row.length - 1] += c;
        else if (s[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
        else quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === ",") row.push("");
      else if (c === "\n") rows.push([""]);
      else if (c !== "\r") row[row.length - 1] += c;
    }
    return rows.filter((r) => r.some((v) => v.trim()));
  }

  // Excel often rewrites dates as DD-MM-YYYY or DD/MM/YYYY
  function isoDate(v) {
    const s = String(v ?? "").trim();
    const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
    return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : s;
  }

  // Valid rows are added, bad rows are reported with their line number
  function importCsv(text, db, newId) {
    const [head, ...lines] = parseCsv(text);
    const expected = "medicine,batch,expiry,quantity,unit cost,supplier,return window";
    if (!head || head.map(norm).join(",") !== expected) return { error: "The first line must be: Medicine,Batch,Expiry,Quantity,Unit cost,Supplier,Return window" };
    const suppliers = [...db.suppliers], batches = [...db.batches], errors = [];
    let added = 0;
    lines.forEach((cells, i) => {
      const [name = "", batchNo = "", expiry = "", qty = "", cost = "", supplierName = "", windowDays = ""] = cells.map((c) => c.trim());
      let supplier = suppliers.find((s) => norm(s.name) === norm(supplierName));
      const fresh = !supplier;
      if (fresh) {
        supplier = { id: newId(), name: supplierName, windowDays };
        const error = validateSupplier(supplier, suppliers);
        if (error) return errors.push({ line: i + 2, error });
        supplier.windowDays = Number(windowDays);
      }
      const b = { name, batchNo, expiry: isoDate(expiry), qty, cost, supplierId: supplier.id };
      const error = validateBatch(b, batches, fresh ? [...suppliers, supplier] : suppliers);
      if (error) return errors.push({ line: i + 2, error });
      if (fresh) suppliers.push(supplier);
      batches.push({ ...b, id: newId(), qty: Number(qty), cost: Number(cost) });
      added++;
    });
    return { suppliers, batches, added, errors };
  }

  return { parseCsv, importCsv, dayNumber, isoFromDay, todayIso, classify, validateSupplier, validateBatch, toCsv, supplierMessage };
})();

if (typeof module !== "undefined") module.exports = Logic;
