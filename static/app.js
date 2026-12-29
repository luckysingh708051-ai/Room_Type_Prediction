(() => {
  "use strict";

  const EXPECTED_COLS = [
    "neighbourhood_group",
    "neighbourhood",
    "latitude",
    "longitude",
    "price",
    "minimum_nights",
    "number_of_reviews",
    "reviews_per_month",
    "calculated_host_listings_count",
    "availability_365",
  ];

  const BUILDING_LAYOUT = {
    "Entire home/apt": { cols: 4, rows: 7, top: 10, left: 10, gapX: 4, gapY: 5, w: 9, h: 11 },
    "Private room":    { cols: 4, rows: 5, top: 10, left: 10, gapX: 4, gapY: 5, w: 9, h: 11 },
    "Shared room":     { cols: 4, rows: 3, top: 10, left: 10, gapX: 4, gapY: 5, w: 9, h: 11 },
  };

  const CLS_TAG_CLASS = {
    "Entire home/apt": "is-entire",
    "Private room": "is-private",
    "Shared room": "is-shared",
  };

  let META = null;
  let exampleIdx = 0;
  let batchData = null;
  let batchFilter = "All";

  const $ = (id) => document.getElementById(id);

  const el = {
    eyebrow: $("hero-eyebrow"),
    form: $("predict-form"),
    tryExampleBtn: $("try-example-btn"),
    exampleStatus: $("example-status"),
    lat: $("latitude"),
    lon: $("longitude"),
    borough: $("borough"),
    hood: $("neighbourhood"),
    hoodList: $("neighbourhood-list"),
    price: $("price"),
    minNights: $("minimum_nights"),
    avail: $("availability_365"),
    availVal: $("avail-days-val"),
    reviews: $("number_of_reviews"),
    rpm: $("reviews_per_month"),
    hostCount: $("calculated_host_listings_count"),
    predictBtn: $("predict-btn"),
    apiStatus: $("api-status"),
    emptyState: $("empty-state"),
    resultState: $("result-state"),
    resultMeta: $("result-meta"),
    resultLabel: $("result-label"),
    buildingsSvg: $("buildings-svg"),
    probList: $("prob-list"),
    resultNote: $("result-note"),
    dropzone: $("csv-dropzone"),
    fileInput: $("csv-file-input"),
    templateBtn: $("download-template-btn"),
    exportBtn: $("export-results-btn"),
    batchError: $("batch-error"),
    batchWrap: $("batch-results-wrap"),
    batchKpis: $("batch-kpis"),
    batchDesc: $("batch-desc"),
    batchFilters: $("batch-filters"),
    batchTbody: $("batch-tbody"),
    compatNote: $("compat-note"),
    insightsKpis: $("insights-kpis"),
    impList: $("imp-list"),
    pipeClfName: $("pipe-clf-name"),
    pipeClfDesc: $("pipe-clf-desc"),
    statsTbody: $("stats-tbody"),
    toast: $("toast"),
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.toast.hidden = true; }, 2200);
  }

  // Generate subtle glowing windows in the background NYC skyline
  function renderBackdropWindows() {
    const host = $("skyline-windows");
    if (!host) return;
    const buildings = [
      { x: 106, y: 128, w: 26, h: 92 },
      { x: 150, y: 150, w: 32, h: 72 },
      { x: 202, y: 112, w: 24, h: 106 },
      { x: 338, y: 130, w: 36, h: 90 },
      { x: 1046, y: 134, w: 28, h: 86 },
      { x: 1144, y: 106, w: 32, h: 112 },
      { x: 1252, y: 122, w: 26, h: 96 },
      { x: 1300, y: 154, w: 36, h: 66 },
      { x: 1358, y: 136, w: 30, h: 82 },
    ];
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const rects = [];
    buildings.forEach((b) => {
      for (let py = b.y; py < b.y + b.h; py += 12) {
        for (let px = b.x; px < b.x + b.w; px += 9) {
          const r = rand();
          if (r < 0.24) {
            const color = r < 0.05 ? "#4dd0c9" : "#f5a64a";
            const op = (0.35 + rand() * 0.55).toFixed(2);
            rects.push(`<rect x="${px}" y="${py}" width="4" height="5" rx="0.8" fill="${color}" opacity="${op}" />`);
          }
        }
      }
    });
    host.innerHTML = rects.join("");
  }

  // Generate window grids for the 3 prediction buildings
  function initBuildingWindows() {
    el.buildingsSvg.querySelectorAll(".bldg-group").forEach((group) => {
      const cls = group.dataset.cls;
      const cfg = BUILDING_LAYOUT[cls];
      const container = group.querySelector(".bldg-windows");
      if (!cfg || !container) return;
      const parts = [];
      for (let r = 0; r < cfg.rows; r++) {
        for (let c = 0; c < cfg.cols; c++) {
          const x = cfg.left + c * (cfg.w + cfg.gapX);
          const y = cfg.top + r * (cfg.h + cfg.gapY);
          parts.push(`<rect class="bldg-win" x="${x}" y="${y}" width="${cfg.w}" height="${cfg.h}" rx="1.5" />`);
        }
      }
      container.innerHTML = parts.join("");
    });
  }

  // Tabs
  document.querySelectorAll(".nav-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".nav-pill").forEach((b) => {
        const active = b.dataset.tab === target;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      document.querySelectorAll(".view").forEach((view) => {
        const active = view.id === `view-${target}`;
        view.classList.toggle("is-active", active);
        view.hidden = !active;
      });
    });
  });

  // Slider sync
  function syncAvailSlider() {
    const val = Math.max(0, Math.min(365, Number(el.avail.value) || 0));
    const pct = (val / 365) * 100;
    el.avail.style.setProperty("--pct", `${pct.toFixed(1)}%`);
    el.availVal.textContent = String(Math.round(val));
  }
  el.avail.addEventListener("input", syncAvailSlider);

  // Borough + neighbourhood autocomplete
  function populateBoroughs() {
    el.borough.innerHTML = META.groups
      .map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`)
      .join("");
  }

  function populateHoodList(borough) {
    const list = META.neighbourhoods_by_group[borough] || META.neighbourhoods;
    el.hoodList.innerHTML = list
      .map((name) => `<option value="${escapeHtml(name)}"></option>`)
      .join("");
  }

  el.borough.addEventListener("change", () => {
    const b = el.borough.value;
    populateHoodList(b);
    const list = META.neighbourhoods_by_group[b] || [];
    if (!list.includes(el.hood.value) && list.length) {
      el.hood.value = list[0];
    }
    const coord = META.neighbourhood_coords[el.hood.value] || META.borough_centers[b];
    if (coord) {
      el.lat.value = coord.lat.toFixed(5);
      el.lon.value = coord.lon.toFixed(5);
    }
  });

  el.hood.addEventListener("change", () => {
    const name = el.hood.value.trim();
    const mapped = META.neighbourhood_to_group[name];
    if (mapped && mapped !== el.borough.value) {
      el.borough.value = mapped;
      populateHoodList(mapped);
    }
    const coord = META.neighbourhood_coords[name];
    if (coord) {
      el.lat.value = coord.lat.toFixed(5);
      el.lon.value = coord.lon.toFixed(5);
    }
  });

  function applyInputs(data) {
    if (data.neighbourhood_group) {
      el.borough.value = data.neighbourhood_group;
      populateHoodList(data.neighbourhood_group);
    }
    el.hood.value = data.neighbourhood ?? "";
    el.lat.value = data.latitude ?? "";
    el.lon.value = data.longitude ?? "";
    el.price.value = data.price ?? "";
    el.minNights.value = data.minimum_nights ?? "";
    el.avail.value = data.availability_365 ?? 0;
    syncAvailSlider();
    el.reviews.value = data.number_of_reviews ?? "";
    el.rpm.value = data.reviews_per_month ?? "";
    el.hostCount.value = data.calculated_host_listings_count ?? "";
  }

  function collectPayload() {
    const numOrNull = (node) => {
      const raw = String(node.value).trim();
      if (raw === "") return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    };
    return {
      neighbourhood_group: el.borough.value || null,
      neighbourhood: el.hood.value.trim() || null,
      latitude: numOrNull(el.lat),
      longitude: numOrNull(el.lon),
      price: numOrNull(el.price),
      minimum_nights: numOrNull(el.minNights),
      number_of_reviews: numOrNull(el.reviews),
      reviews_per_month: numOrNull(el.rpm),
      calculated_host_listings_count: numOrNull(el.hostCount),
      availability_365: numOrNull(el.avail),
    };
  }

  function setApiStatus(online, text) {
    el.apiStatus.classList.toggle("is-online", online);
    el.apiStatus.classList.toggle("is-offline", !online);
    el.apiStatus.querySelector(".status-text").textContent = text;
  }

  function renderPrediction(data, payload) {
    el.emptyState.hidden = true;
    el.resultState.hidden = false;

    const winner = data.prediction;
    el.resultLabel.textContent = winner;
    el.resultMeta.textContent = `${(data.confidence * 100).toFixed(0)}% · ${data.confidence_tier} · ${data.latency_ms} ms`;

    const probMap = {};
    data.probabilities.forEach((p) => { probMap[p.label] = p.probability; });

    // Light up the 3 buildings proportionally from bottom row upward
    el.buildingsSvg.querySelectorAll(".bldg-group").forEach((group) => {
      const cls = group.dataset.cls;
      const prob = probMap[cls] || 0;
      const isWinner = cls === winner;
      group.classList.toggle("is-winner", isWinner);
      group.querySelector(".bldg-pct").textContent = `${Math.round(prob * 100)}%`;

      const wins = Array.from(group.querySelectorAll(".bldg-win"));
      const total = wins.length;
      const litCount = prob >= 0.04 ? Math.max(1, Math.round(prob * total)) : 0;
      // Fill from bottom windows upward so the building fills like real lights
      wins.forEach((rect, i) => {
        const fromBottom = total - 1 - i;
        rect.classList.remove("is-lit", "is-lit-soft");
        if (fromBottom < litCount) {
          rect.classList.add(isWinner ? "is-lit" : "is-lit-soft");
        }
      });
    });

    document.querySelectorAll(".bldg-caption").forEach((cap) => {
      cap.classList.toggle("is-winner", cap.dataset.cls === winner);
    });

    // Probability bars (sorted highest to lowest)
    el.probList.innerHTML = data.probabilities.map((item) => {
      const pct = (item.probability * 100).toFixed(0);
      const isWinner = item.label === winner;
      return `
        <div class="prob-item${isWinner ? " is-winner" : ""}">
          <div class="prob-top">
            <span class="prob-name">${escapeHtml(item.label)}</span>
            <span class="prob-pct mono">${pct}%</span>
          </div>
          <div class="prob-track">
            <div class="prob-fill" style="width:${(item.probability * 100).toFixed(1)}%"></div>
          </div>
        </div>
      `;
    }).join("");

    const runnerUp = data.probabilities[1];
    const marginPts = (data.margin * 100).toFixed(1);
    const place = payload.neighbourhood || payload.neighbourhood_group || "NYC";
    el.resultNote.textContent = runnerUp
      ? `Leads ${runnerUp.label} by ${marginPts} pts for $${payload.price ?? "—"}/night in ${place}.`
      : `Predicted for ${place}.`;
  }

  async function runPrediction() {
    const payload = collectPayload();
    el.predictBtn.disabled = true;
    const origText = el.predictBtn.textContent;
    el.predictBtn.textContent = "Predicting…";
    try {
      const res = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(err.detail || "Request failed");
      }
      const data = await res.json();
      setApiStatus(true, "API connected");
      renderPrediction(data, payload);
    } catch (err) {
      setApiStatus(false, "Request failed");
      showToast(`Prediction error: ${err.message}`);
    } finally {
      el.predictBtn.disabled = false;
      el.predictBtn.textContent = origText;
    }
  }

  el.form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    runPrediction();
  });

  el.tryExampleBtn.addEventListener("click", () => {
    if (!META || !META.presets.length) return;
    const preset = META.presets[exampleIdx % META.presets.length];
    exampleIdx += 1;
    applyInputs(preset.data);
    el.exampleStatus.textContent = `Loaded example: ${preset.label} — ${preset.subtitle}`;
    runPrediction();
  });

  // --- Batch CSV ---
  function parseCsv(rawText) {
    const text = rawText.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field.trim());
        field = "";
      } else if (ch === "\n" || (ch === "\r" && next === "\n")) {
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
        if (ch === "\r") i++;
      } else if (ch === "\r") {
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((cell) => cell !== "")) rows.push(row);
    return rows;
  }

  function showBatchError(msg) {
    el.batchError.textContent = msg;
    el.batchError.hidden = !msg;
  }

  async function processCsvFile(file) {
    showBatchError("");
    if (!file) return;
    try {
      const text = await file.text();
      const table = parseCsv(text);
      if (table.length < 2) {
        throw new Error("CSV must include a header row and at least one data row.");
      }
      const headers = table[0].map((h) => h.trim().toLowerCase());
      const rows = table.slice(1, 2001).map((cells) => {
        const obj = {};
        EXPECTED_COLS.forEach((col) => {
          const idx = headers.indexOf(col);
          if (idx === -1 || cells[idx] === undefined || cells[idx] === "") {
            obj[col] = null;
          } else if (col === "neighbourhood_group" || col === "neighbourhood") {
            obj[col] = cells[idx];
          } else {
            const cleaned = cells[idx].replace(/[$,\s]/g, "");
            const n = Number(cleaned);
            obj[col] = cleaned !== "" && Number.isFinite(n) ? n : null;
          }
        });
        return obj;
      });
      const res = await fetch("/api/predict-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(err.detail || "Batch prediction failed.");
      }
      batchData = await res.json();
      batchFilter = "All";
      renderBatchResults(file.name);
      el.exportBtn.disabled = false;
      showToast(`Predicted ${batchData.total} listings`);
    } catch (err) {
      showBatchError(err.message);
    }
  }

  function renderBatchResults(filename) {
    el.batchWrap.hidden = false;
    el.batchDesc.textContent = `${filename} · ${batchData.total} rows in ${batchData.latency_ms} ms`;

    const kpis = [
      { label: "Total", value: batchData.total, sub: "Listings scored" },
      ...META.classes.map((cls) => {
        const count = batchData.counts[cls] || 0;
        const pct = batchData.total ? ((count / batchData.total) * 100).toFixed(1) : "0.0";
        return { label: cls, value: count, sub: `${pct}%` };
      }),
    ];
    el.batchKpis.innerHTML = kpis.map((k) => `
      <div class="kpi-tile">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-val mono">${k.value}</div>
        <div class="kpi-sub">${escapeHtml(k.sub)}</div>
      </div>
    `).join("");

    el.batchFilters.innerHTML = "";
    ["All", ...META.classes].forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-pill" + (opt === batchFilter ? " is-active" : "");
      btn.textContent = opt;
      btn.addEventListener("click", () => {
        batchFilter = opt;
        renderBatchResults(filename);
      });
      el.batchFilters.appendChild(btn);
    });

    const barColors = {
      "Entire home/apt": "#f5a64a",
      "Private room": "#4dd0c9",
      "Shared room": "#a78bfa",
    };

    const visible = batchFilter === "All"
      ? batchData.results
      : batchData.results.filter((r) => r.prediction === batchFilter);

    el.batchTbody.innerHTML = visible.map((r) => {
      const segs = META.classes.map((cls) => {
        const pct = ((r.probabilities[cls] || 0) * 100).toFixed(1);
        return `<span title="${escapeHtml(cls)}: ${pct}%" style="width:${pct}%;background:${barColors[cls]}"></span>`;
      }).join("");
      return `
        <tr>
          <td class="mono">${r.row}</td>
          <td>${escapeHtml(r.input.neighbourhood_group || "—")}</td>
          <td>${escapeHtml(r.input.neighbourhood || "—")}</td>
          <td class="num mono">${r.input.price !== null ? "$" + r.input.price : "—"}</td>
          <td><span class="cls-tag ${CLS_TAG_CLASS[r.prediction] || ""}">${escapeHtml(r.prediction)}</span></td>
          <td class="num mono">${(r.confidence * 100).toFixed(1)}%</td>
          <td><div class="mini-dist">${segs}</div></td>
        </tr>
      `;
    }).join("");
  }

  el.dropzone.addEventListener("click", () => el.fileInput.click());
  el.dropzone.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      el.fileInput.click();
    }
  });
  el.fileInput.addEventListener("change", () => {
    if (el.fileInput.files?.[0]) processCsvFile(el.fileInput.files[0]);
    el.fileInput.value = "";
  });
  ["dragenter", "dragover"].forEach((evt) => {
    el.dropzone.addEventListener(evt, (ev) => {
      ev.preventDefault();
      el.dropzone.classList.add("is-dragover");
    });
  });
  ["dragleave", "drop"].forEach((evt) => {
    el.dropzone.addEventListener(evt, (ev) => {
      ev.preventDefault();
      el.dropzone.classList.remove("is-dragover");
    });
  });
  el.dropzone.addEventListener("drop", (ev) => {
    const file = ev.dataTransfer?.files?.[0];
    if (file) processCsvFile(file);
  });

  function downloadCsv(content, filename) {
    const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function csvCell(val) {
    if (val === null || val === undefined) return "";
    const s = String(val);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  el.templateBtn.addEventListener("click", () => {
    const sample = META.presets.map((p) => p.data);
    const lines = [
      EXPECTED_COLS.join(","),
      ...sample.map((r) => EXPECTED_COLS.map((c) => csvCell(r[c])).join(",")),
    ];
    downloadCsv(lines.join("\n"), "sample_nyc_listings.csv");
  });

  el.exportBtn.addEventListener("click", () => {
    if (!batchData) return;
    const pCols = META.classes.map((c) => `prob_${c.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`);
    const headers = [...EXPECTED_COLS, "predicted_room_type", "confidence", "confidence_tier", ...pCols];
    const lines = [
      headers.join(","),
      ...batchData.results.map((r) => [
        ...EXPECTED_COLS.map((c) => csvCell(r.input[c])),
        csvCell(r.prediction),
        r.confidence.toFixed(4),
        csvCell(r.confidence_tier),
        ...META.classes.map((c) => (r.probabilities[c] || 0).toFixed(4)),
      ].join(",")),
    ];
    downloadCsv(lines.join("\n"), "room_type_predictions.csv");
  });

  // --- Insights ---
  function renderInsights() {
    if (META.compat_shim_active) {
      el.compatNote.hidden = false;
      el.compatNote.textContent =
        `Model_Pipeline.pkl was trained with scikit-learn ${META.sklearn_trained} and is running on ${META.sklearn_installed} via an in-memory compatibility shim (file untouched).`;
    }

    const kpis = [
      { label: "Algorithm", value: "Random Forest", sub: META.algorithm },
      { label: "Estimators", value: META.n_estimators, sub: `min_samples_split=${META.min_samples_split}` },
      { label: "Features", value: META.encoded_features, sub: `${META.neighbourhoods.length} neighbourhoods` },
      { label: "Model size", value: `${META.model_size_mb} MB`, sub: META.model_file },
    ];
    el.insightsKpis.innerHTML = kpis.map((k) => `
      <div class="kpi-tile">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-val mono">${escapeHtml(k.value)}</div>
        <div class="kpi-sub">${escapeHtml(k.sub)}</div>
      </div>
    `).join("");

    el.pipeClfName.textContent = META.algorithm;
    el.pipeClfDesc.textContent = `${META.n_estimators} trees · min_samples_split=${META.min_samples_split} · class_weight=${META.class_weight}`;

    const maxImp = Math.max(...META.feature_importances.map((f) => f.importance), 0.01);
    el.impList.innerHTML = META.feature_importances.map((f) => {
      const pct = (f.importance * 100).toFixed(1);
      const w = ((f.importance / maxImp) * 100).toFixed(1);
      return `
        <div class="imp-row">
          <span class="imp-label" title="${escapeHtml(f.feature)}">${escapeHtml(f.label)}</span>
          <div class="imp-track"><div class="imp-fill" style="width:${w}%"></div></div>
          <span class="imp-pct mono">${pct}%</span>
        </div>
      `;
    }).join("");

    const numRows = Object.entries(META.numerical_stats).map(([feat, st]) => `
      <tr>
        <td class="mono">${escapeHtml(feat)}</td>
        <td>Numerical</td>
        <td class="num mono">${st.median}</td>
        <td class="num mono">${st.mean}</td>
        <td class="num mono">${st.std}</td>
      </tr>
    `);
    const catRows = Object.entries(META.categorical_defaults).map(([feat, def]) => `
      <tr>
        <td class="mono">${escapeHtml(feat)}</td>
        <td>Categorical</td>
        <td class="num">${escapeHtml(def)}</td>
        <td class="num">—</td>
        <td class="num">—</td>
      </tr>
    `);
    el.statsTbody.innerHTML = [...numRows, ...catRows].join("");
  }

  // Bootstrap
  async function init() {
    renderBackdropWindows();
    initBuildingWindows();
    syncAvailSlider();

    if (window.location.protocol === "file:") {
      setApiStatus(false, "No server");
      el.exampleStatus.textContent = "Run `python app.py` and open http://127.0.0.1:8000";
      return;
    }

    try {
      const res = await fetch("/api/metadata");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      META = await res.json();
      setApiStatus(true, "API connected");
      populateBoroughs();
      renderInsights();
      applyInputs({
        neighbourhood_group: "Brooklyn",
        neighbourhood: "Williamsburg",
        latitude: 40.7081,
        longitude: -73.9571,
        price: 150,
        minimum_nights: 1,
        number_of_reviews: 2,
        reviews_per_month: 1,
        calculated_host_listings_count: 1,
        availability_365: 365,
      });
      await runPrediction();
    } catch (err) {
      setApiStatus(false, "API offline");
      showToast(`Could not connect: ${err.message}`);
    }
  }

  init();
})();
