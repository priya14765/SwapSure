const KEY = "swapsure.v1";
const $ = (s) => document.querySelector(s);
const money = (n) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const LABEL = { missed: "Return window missed", urgent: "Urgent", plan: "Plan return", monitor: "Monitor", expired: "Expired" };
const OPEN = ["urgent", "plan", "monitor"];
const TEST_KEY = KEY + ".testDate";
let testDate = "";
try { testDate = localStorage.getItem(TEST_KEY) || ""; } catch {}
const today = () => testDate || Logic.todayIso();
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const selected = new Set();

// Build elements with text nodes only, so typed text is never run as HTML
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}
const button = (text, onclick, className = "") => el("button", { type: "button", textContent: text, onclick, className });

let noticeTimer;
function notify(text) {
  const n = $("#notice");
  n.textContent = text;
  n.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (n.hidden = true), 5000);
}

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    const d = JSON.parse(raw);
    if (d === null) return { suppliers: [], batches: [] };
    if (Array.isArray(d.suppliers) && Array.isArray(d.batches)) return d;
    throw new Error("bad shape");
  } catch {
    try { if (raw) localStorage.setItem(KEY + ".backup", raw); } catch {}
    setTimeout(() => notify("Saved data could not be read. Starting empty."), 0);
  }
  return { suppliers: [], batches: [] };
}
let db = load();

// Returns false (and warns) if the browser refused to store the data
function save() {
  let stored = true;
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch { stored = false; notify("NOT saved. This browser is blocking storage or it is full."); }
  render();
  return stored;
}

const classified = () => db.batches
  .map((b) => Logic.classify(b, db.suppliers.find((s) => s.id === b.supplierId), today()))
  .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.name.localeCompare(b.name));

function card(r) {
  const when = r.status === "expired" ? `Expired on ${r.expiry}`
    : r.daysLeft < 0 ? `Deadline passed ${-r.daysLeft} day(s) ago (${r.deadline})`
    : `${r.daysLeft} day(s) left, return by ${r.deadline}`;
  return el("div", { className: "card" },
    el("span", { className: "badge " + r.status, textContent: LABEL[r.status] }),
    el("p", {}, el("strong", { textContent: r.name }), ` · batch ${r.batchNo}`),
    el("p", { textContent: when }),
    el("p", { className: "muted", textContent: `${r.supplier.name} · expiry ${r.expiry} · ${r.qty} × ${money(r.cost)} = ${money(r.value)}` }));
}

const fill = (target, nodes, emptyText) =>
  $(target).replaceChildren(...(nodes.length ? nodes : [el("p", { className: "muted", textContent: emptyText })]));

const total = (list) => list.reduce((t, r) => t + r.value, 0);

function bars(target, data, format) {
  const max = Math.max(1, ...data.map((d) => d[1]));
  fill(target, data.map(([label, value, cls = "monitor"]) => {
    const bar = el("i", { className: cls });
    bar.style.width = (value / max) * 100 + "%";
    return el("div", { className: "bar" }, el("span", { textContent: label }), el("b", { textContent: format(value) }), el("div", {}, bar));
  }), "Nothing to show yet.");
}

function renderDashboard(all, returned) {
  const by = (...st) => all.filter((r) => st.includes(r.status));
  $("#welcome").hidden = db.batches.length > 0 || db.suppliers.length > 0;
  $("#totals").replaceChildren(...[
    ["At risk (due in 60 days)", money(total(by("urgent", "plan"))), "plan"],
    ["Urgent batches", String(by("urgent").length), "urgent"],
    ["Window missed", money(total(by("missed"))), "missed"],
    ["Expired", money(total(by("expired"))), "expired"],
    ["Marked returned", money(total(returned)), "monitor"],
  ].map(([label, v, cls]) => el("div", { className: "kpi-" + cls }, label, el("strong", { textContent: v }))));

  fill("#nextList", by(...OPEN).slice(0, 5).map((r) => el("div", { className: "line" },
    el("span", { className: "badge " + r.status, textContent: r.daysLeft + " d" }),
    el("span", { textContent: `${r.name} · ${r.batchNo} · ${r.supplier.name}` }),
    el("b", { textContent: money(r.value) }))), "No upcoming deadlines.");

  bars("#statusBars", all.length ? Object.keys(LABEL).map((k) => [LABEL[k], by(k).length, k]) : [], String);
  bars("#supplierBars", db.suppliers.map((s) => [s.name, total(by(...OPEN).filter((r) => r.supplierId === s.id))]).filter((d) => d[1]), money);
}

function renderStock(all) {
  const q = $("#search").value.trim().toLowerCase(), st = $("#statusFilter").value;
  const list = all.filter((r) => (!st || r.status === st) && `${r.name} ${r.batchNo} ${r.supplier.name}`.toLowerCase().includes(q));
  fill("#expiryList", list.map(card), db.batches.length ? "No batches match." : "No batches yet.");
}

function renderHistory(returned) {
  fill("#historyList", returned.map((r) => el("div", { className: "card" },
    el("p", {}, el("strong", { textContent: r.name }), ` · batch ${r.batchNo}`),
    el("p", { className: "muted", textContent: `${r.supplier.name} · returned on ${r.returnedOn} · ${money(r.value)}` }),
    button("Undo", () => { delete db.batches.find((b) => b.id === r.id).returnedOn; save(); }))), "No returns recorded yet.");
}

function markReturned(list) {
  if (!confirm(`Mark ${list.length} batch(es) as returned?`)) return;
  const ids = new Set(list.map((r) => r.id));
  db.batches.forEach((b) => { if (ids.has(b.id)) b.returnedOn = today(); });
  if (save()) notify("Moved to returned history.");
}

function renderReturns(all) {
  const ok = all.filter((r) => OPEN.includes(r.status));
  [...selected].forEach((id) => { if (!ok.some((r) => r.id === id)) selected.delete(id); });

  const groups = db.suppliers.map((s) => [s, ok.filter((r) => r.supplier.id === s.id)]).filter(([, list]) => list.length);
  fill("#returnList", groups.map(([s, list]) => {
    const picked = () => list.filter((r) => selected.has(r.id));
    const need = (fn) => () => (picked().length ? fn(picked()) : notify("Select at least one row first."));
    const items = list.map((r) => el("label", { className: "pick" },
      el("input", { type: "checkbox", checked: selected.has(r.id),
        onchange: (e) => (e.target.checked ? selected.add(r.id) : selected.delete(r.id)) }),
      el("span", {}, el("strong", { textContent: r.name }), ` · batch ${r.batchNo}`, el("br"),
        el("span", { className: "muted", textContent: `Expiry ${r.expiry} · qty ${r.qty} · ${money(r.value)} · by ${r.deadline}` }))));
    return el("div", { className: "group" },
      el("h2", { textContent: `${s.name} · ${money(total(list))}` }), ...items,
      el("div", { className: "row" },
        button("Select all", () => { list.forEach((r) => selected.add(r.id)); render(); }),
        button("Clear", () => { list.forEach((r) => selected.delete(r.id)); render(); }),
        button("Export CSV", need((p) => downloadCsv(s.name, p))),
        button("Copy message", need((p) => copy(Logic.supplierMessage(s.name, p))), "primary"),
        button("Mark returned", need(markReturned))));
  }), "Nothing can be returned right now.");
}

function downloadCsv(name, list) {
  // The BOM lets Excel read ₹ and other non-English text correctly
  const url = URL.createObjectURL(new Blob(["\ufeff" + Logic.toCsv(list)], { type: "text/csv" }));
  const file = name.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-");
  el("a", { href: url, download: `return-${file}-${today()}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify("Message copied. Paste it into WhatsApp, SMS or email.");
  } catch {
    window.prompt("Copy this message:", text);
  }
}

function renderLists(all) {
  fill("#batchList", all.map((r) => {
    const c = card(r);
    c.append(el("div", { className: "row" },
      button("Edit", () => edit($("#batchForm"), db.batches.find((b) => b.id === r.id), "Edit batch")),
      button("Delete", () => {
        if (!confirm(`Delete ${r.name}, batch ${r.batchNo}?`)) return;
        db.batches = db.batches.filter((b) => b.id !== r.id);
        $("#batchForm").reset();
        save();
      })));
    return c;
  }), "No batches yet.");

  fill("#supplierList", db.suppliers.map((s) => el("div", { className: "card" },
    el("p", {}, el("strong", { textContent: s.name })),
    el("p", { className: "muted", textContent: `Return window: ${s.windowDays} days before expiry` }),
    el("div", { className: "row" },
      button("Edit", () => edit($("#supplierForm"), s, "Edit supplier")),
      button("Delete", () => {
        if (db.batches.some((b) => b.supplierId === s.id)) return notify("Delete or move this supplier's batches first.");
        if (!confirm(`Delete ${s.name}?`)) return;
        db.suppliers = db.suppliers.filter((x) => x.id !== s.id);
        $("#supplierForm").reset();
        save();
      })))), "No suppliers yet.");

  const select = $("#batchForm").elements.supplierId;
  const current = select.value;
  select.replaceChildren(new Option("Choose supplier", ""), ...db.suppliers.map((s) => new Option(s.name, s.id)));
  select.value = db.suppliers.some((s) => s.id === current) ? current : "";
}

function render() {
  const every = classified();
  const all = every.filter((r) => !r.returnedOn), returned = every.filter((r) => r.returnedOn);
  $("#testBanner").hidden = !testDate;
  $("#testBanner").textContent = `TEST DATE in use: ${testDate}`;
  $("#testDate").value = testDate;
  renderDashboard(all, returned);
  renderStock(all);
  renderReturns(all);
  renderHistory(returned);
  renderLists(all);
}

function edit(form, record, title) {
  for (const [k, v] of Object.entries(record)) if (form.elements[k]) form.elements[k].value = v;
  form.querySelector("h2").textContent = title;
  form.scrollIntoView();
}

function setupForm(form, list, validate, clean, addTitle) {
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const error = validate(data);
    if (error) return notify(error);
    const record = { ...clean(data), id: data.id || newId() };
    const i = db[list].findIndex((x) => x.id === record.id);
    if (i < 0) db[list].push(record); else db[list][i] = { ...db[list][i], ...record };
    form.reset();
    if (save()) notify("Saved.");
  });
  // reset() does not clear hidden inputs, so clear the id by hand
  form.addEventListener("reset", () => {
    form.elements.id.value = "";
    form.querySelector("h2").textContent = addTitle;
  });
}

const cleanBatch = (d) => ({ name: d.name.trim(), batchNo: d.batchNo.trim(), expiry: d.expiry,
  qty: Number(d.qty), cost: Number(d.cost), supplierId: d.supplierId });

setupForm($("#supplierForm"), "suppliers", (d) => Logic.validateSupplier(d, db.suppliers),
  (d) => ({ name: d.name.trim(), windowDays: Number(d.windowDays) }), "Add supplier");
setupForm($("#batchForm"), "batches", (d) => Logic.validateBatch(d, db.batches, db.suppliers), cleanBatch, "Add batch");

$("#sampleBtn").onclick = () => {
  if (db.suppliers.some((s) => s.id.startsWith("sample-"))) return notify("Sample data is already loaded.");
  const today = Logic.dayNumber(today());
  const suppliers = [
    { id: "sample-s1", name: "SAMPLE Chennai Pharma", windowDays: 90 },
    { id: "sample-s2", name: "SAMPLE Apex Distributors", windowDays: 30 },
  ];
  const batches = [
    ["SAMPLE Paracetamol 500", "S-P101", 80, 100, 1.5, "sample-s1"],
    ["SAMPLE Amoxicillin 250", "S-A202", 100, 60, 6, "sample-s1"],
    ["SAMPLE Cetirizine 10", "S-C303", 70, 200, 2, "sample-s2"],
    ["SAMPLE Pantoprazole 40", "S-PN404", 200, 50, 8, "sample-s2"],
    ["SAMPLE ORS Sachet", "S-O505", -5, 30, 18, "sample-s2"],
  ].map(([name, batchNo, inDays, qty, cost, supplierId], i) =>
    ({ id: "sample-b" + i, name, batchNo, expiry: Logic.isoFromDay(today + inDays), qty, cost, supplierId }));
  db.suppliers.push(...suppliers);
  db.batches.push(...batches);
  if (save()) notify("Sample data loaded.");
};

$("#welcomeSample").onclick = () => $("#sampleBtn").click();
$("#search").oninput = render;
$("#statusFilter").onchange = render;

function setTestDate(v) {
  testDate = Logic.dayNumber(v) === null ? "" : v;
  try { localStorage.setItem(TEST_KEY, testDate); } catch {}
  render();
}
$("#testDate").onchange = (e) => setTestDate(e.target.value);
$("#testClear").onclick = () => setTestDate("");

$("#csvFile").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const out = Logic.importCsv(await file.text(), db, newId);
  e.target.value = "";
  if (out.error) return notify(out.error);
  db = { suppliers: out.suppliers, batches: out.batches };
  const stored = save();
  $("#importResult").replaceChildren(
    el("p", {}, el("strong", { textContent: `${out.added} row(s) imported, ${out.errors.length} rejected.` })),
    ...out.errors.map((x) => el("p", { className: "muted", textContent: `Line ${x.line}: ${x.error}` })));
  if (stored) notify("Import finished.");
};

$("#backupBtn").onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }));
  el("a", { href: url, download: `swapsure-backup-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

$("#restoreFile").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  e.target.value = "";
  try {
    const d = JSON.parse(text);
    const valid = d.suppliers.every((s) => s.id && !Logic.validateSupplier(s, d.suppliers)) &&
      d.batches.every((b) => b.id && !Logic.validateBatch(b, d.batches, d.suppliers));
    if (!valid) throw new Error("bad data");
    if (!confirm("Replace all current data with this backup?")) return;
    db = { suppliers: d.suppliers, batches: d.batches };
    if (save()) notify("Backup restored.");
  } catch { notify("This is not a valid SwapSure backup."); }
};

$("#resetBtn").onclick = () => {
  if (!confirm("Delete all suppliers and batches?")) return;
  db = { suppliers: [], batches: [] };
  selected.clear();
  if (save()) notify("All data deleted.");
};

document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("active", x === b));
  document.querySelectorAll("main > section").forEach((s) => (s.hidden = s.id !== b.dataset.tab));
  render();
}));

// Invoice photo: every extracted row is edited and confirmed before saving
$("#invoiceFile").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = "";
  if (file.size > 5 * 1024 * 1024) return notify("Photo must be under 5 MB.");
  const review = $("#invoiceReview");
  review.replaceChildren(el("p", { textContent: "Reading invoice..." }));
  try {
    const dataUrl = await new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = no;
      r.readAsDataURL(file);
    });
    const res = await fetch("api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mediaType: file.type, image: dataUrl.split(",")[1] }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error);
    showReview(out.items);
  } catch {
    review.replaceChildren(el("p", { textContent: "Could not read the invoice. Check that the server is running with a valid key, or type the details below." }));
  }
};

function showReview(items) {
  const review = $("#invoiceReview");
  if (!db.suppliers.length) return review.replaceChildren(el("p", { textContent: "Add a supplier first, then upload again." }));
  if (!items.length) return review.replaceChildren(el("p", { textContent: "No medicines found. Please type them below." }));

  const fields = [["name", "Medicine", "text"], ["batchNo", "Batch", "text"], ["expiry", "Expiry", "date"], ["qty", "Quantity", "number"], ["cost", "Unit cost (₹)", "number"]];
  const supplier = el("select", {}, new Option("Choose supplier", ""), ...db.suppliers.map((s) => new Option(s.name, s.id)));
  const forms = items.map((item) => {
    const box = el("div", { className: "card" });
    const inputs = {};
    for (const [key, label, type] of fields) {
      inputs[key] = el("input", { type, value: item[key] ?? "" });
      box.append(el("label", {}, label, inputs[key]));
    }
    const entry = { box, inputs };
    box.append(button("Remove row", () => { box.remove(); forms.splice(forms.indexOf(entry), 1); }));
    return entry;
  });

  const confirmBtn = button("Confirm and save", () => {
    const added = [];
    for (const [i, f] of forms.entries()) {
      const d = { supplierId: supplier.value };
      for (const k in f.inputs) d[k] = f.inputs[k].value;
      const error = Logic.validateBatch(d, [...db.batches, ...added], db.suppliers);
      if (error) return notify(`Row ${i + 1}: ${error}`);
      added.push({ ...cleanBatch(d), id: newId() });
    }
    if (!added.length) return notify("There are no rows to save.");
    db.batches.push(...added);
    review.replaceChildren();
    if (save()) notify(`${added.length} batch(es) saved.`);
  }, "primary");

  review.replaceChildren(
    el("p", { textContent: "Check every value against the paper invoice. If only month/year is printed, confirm the day." }),
    el("label", {}, "Supplier", supplier),
    ...forms.map((f) => f.box),
    el("div", { className: "row" }, confirmBtn, button("Discard", () => review.replaceChildren())));
}

// Recalculate days left if the app stays open past midnight
document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
window.addEventListener("storage", () => { db = load(); render(); });
render();
