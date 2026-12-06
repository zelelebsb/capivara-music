/* Capivara Music — 100% Offline Drum Chart PWA */
(() => {
  const KEYS = {
    OVERRIDES: "capivara_music_overrides_v1",
    CUSTOM_SONGS: "capivara_music_custom_songs_v1",
    CACHED_BUILTINS: "capivara_music_cached_builtins_v1",
    PREFS: "capivara_music_prefs_v1"
  };

  const KIT_OPTIONS = [
    "Fora",
    "Prato suave",
    "Aro (Cross-stick)",
    "Chimbal fechado",
    "Chimbal aberto",
    "Surdo + Bumbo",
    "Caixa cheia",
    "Ride (Condução)",
    "Crash (Ataque)",
    "Virada"
  ];

  const DEFAULT_PART_LABELS = {
    it: "INTERLÚDIO",
    v: "VERSO",
    pr: "PRÉ",
    r1: "REFRÃO",
    r2: "CORO 2",
    p: "PONTE",
    f: "FINAL"
  };

  const PART_CODES = {
    it: "It",
    v: "V",
    pr: "Pr",
    r1: "R1",
    r2: "R2",
    p: "P",
    f: "F"
  };

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  }

  // State
  let songs = [];
  let activeSongIdx = 0;
  let selectedSecIdx = 0;
  let overrides = readJSON(KEYS.OVERRIDES, {});
  let customSongs = readJSON(KEYS.CUSTOM_SONGS, []);
  let prefs = Object.assign(
    { theme: "dark", dimTacet: true, showChords: true, lastSongId: null },
    readJSON(KEYS.PREFS, {})
  );
  let currentMode = "drum";
  let colMode = "auto"; // "auto" | 4 | 6 | 3 | 2
  let currentBpm = 71;
  let editingSecId = null;
  let editingKit = [];

  // Metronome state
  let metroTimer = null;
  let beat = 0;
  let soundOn = false;
  let audioCtx = null;

  // Wake Lock state
  let wakeLock = null;
  let wakeLockDesired = false;

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getActiveSong() {
    return songs[activeSongIdx] || null;
  }

  function getSection(song, baseSec) {
    const songOv = overrides[song.id] || {};
    return songOv[baseSec.id] ? { ...baseSec, ...songOv[baseSec.id] } : baseSec;
  }

  function getPartLabel(song, type) {
    return (song.partLabels && song.partLabels[type]) || DEFAULT_PART_LABELS[type] || type.toUpperCase();
  }

  function resolveCols(song) {
    if (colMode !== "auto") return colMode;
    return song && song.defaultCols ? song.defaultCols : 4;
  }

  // Theme
  function applyTheme(theme) {
    prefs.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    $("btn-theme").textContent = theme === "dark" ? "☀️" : "🌙";
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", theme === "dark" ? "#0b1120" : "#f1f5f9");
    writeJSON(KEYS.PREFS, prefs);
  }

  // Offline / Service Worker status
  function updateOfflineBadge(swReady) {
    const pill = $("offline-pill");
    if (!navigator.onLine) {
      pill.classList.add("is-offline");
      pill.textContent = "● Modo Offline";
    } else if (swReady || (navigator.serviceWorker && navigator.serviceWorker.controller)) {
      pill.classList.remove("is-offline");
      pill.textContent = "● Offline pronto";
    } else {
      pill.classList.remove("is-offline");
      pill.textContent = "● Online";
    }
  }

  function registerSW() {
    if (!("serviceWorker" in navigator)) {
      updateOfflineBadge(false);
      return;
    }
    navigator.serviceWorker.register("./sw.js")
      .then((reg) => {
        if (reg.active) updateOfflineBadge(true);
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state === "activated") {
              updateOfflineBadge(true);
              showToast("App salvo para uso 100% offline no tablet!");
            }
          });
        });
      })
      .catch(() => updateOfflineBadge(false));

    navigator.serviceWorker.ready.then(() => updateOfflineBadge(true));
    window.addEventListener("online", () => updateOfflineBadge(true));
    window.addEventListener("offline", () => updateOfflineBadge(true));
  }

  // Wake Lock API (keep tablet screen awake on stage)
  async function requestWakeLock() {
    if (!("wakeLock" in navigator)) {
      showToast("Seu navegador não suporta bloqueio automático de tela.");
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLockDesired = true;
      $("btn-wakelock").classList.add("btn-active");
      $("btn-wakelock").textContent = "💡 Tela Travada";
      wakeLock.addEventListener("release", () => {
        if (!wakeLockDesired) {
          $("btn-wakelock").classList.remove("btn-active");
          $("btn-wakelock").textContent = "💡 Tela Acesa";
        }
      });
      showToast("Tela mantida acesa para o palco!");
    } catch {
      showToast("Não foi possível travar a tela acesa agora.");
    }
  }

  async function releaseWakeLock() {
    wakeLockDesired = false;
    if (wakeLock) {
      try { await wakeLock.release(); } catch {}
      wakeLock = null;
    }
    $("btn-wakelock").classList.remove("btn-active");
    $("btn-wakelock").textContent = "💡 Tela Acesa";
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && wakeLockDesired) {
      requestWakeLock();
    }
  });

  // Load built-in + custom songs (with localStorage offline fallback)
  async function loadAllSongs() {
    let builtIns = [];
    try {
      const idxRes = await fetch("./songs/index.json");
      if (!idxRes.ok) throw new Error("index fetch failed");
      const idxData = await idxRes.json();
      const loaded = await Promise.all(
        (idxData.songs || []).map(async (entry) => {
          const r = await fetch(entry.file);
          if (!r.ok) throw new Error("song fetch failed");
          return r.json();
        })
      );
      builtIns = loaded;
      writeJSON(KEYS.CACHED_BUILTINS, builtIns);
    } catch {
      builtIns = readJSON(KEYS.CACHED_BUILTINS, []);
    }

    const customById = new Map(customSongs.map((s) => [s.id, s]));
    const merged = builtIns.map((s) => customById.get(s.id) || s);
    customSongs.forEach((cs) => {
      if (!builtIns.some((b) => b.id === cs.id)) merged.push(cs);
    });

    songs = merged;
    if (!songs.length) {
      $("song-meta").textContent = "Nenhuma música carregada. Importe um arquivo JSON.";
      return;
    }

    const savedIdx = prefs.lastSongId ? songs.findIndex((s) => s.id === prefs.lastSongId) : 0;
    activeSongIdx = savedIdx >= 0 ? savedIdx : 0;
    loadActiveSong();
  }

  function populateSongSelect() {
    const sel = $("song-select");
    sel.innerHTML = songs.map((s, idx) =>
      `<option value="${idx}" ${idx === activeSongIdx ? "selected" : ""}>${escapeHtml(s.title)}</option>`
    ).join("");
  }

  function loadActiveSong() {
    const song = getActiveSong();
    if (!song) return;
    prefs.lastSongId = song.id;
    writeJSON(KEYS.PREFS, prefs);

    stopMetronome();
    currentBpm = Number(song.bpm) || 71;
    $("bpm-readout").textContent = `${currentBpm} BPM`;
    selectedSecIdx = 0;

    populateSongSelect();
    renderHeaderMeta();
    renderColorLegend();
    updateColsButton();
    selectSection(0, false);
  }

  function renderHeaderMeta() {
    const song = getActiveSong();
    if (!song) return;
    const cols = resolveCols(song);
    const rows = Math.ceil(song.sections.length / cols);
    $("song-meta").innerHTML = `
      <span>${escapeHtml(song.artists || "")}</span>
      <span>•</span>
      <strong>Tom: ${escapeHtml(song.key || "-")}</strong>
      <span>•</span>
      <strong>${escapeHtml(song.timeSignature || "4/4")}</strong>
      ${song.duration ? `<span>•</span><span class="mono">${escapeHtml(song.duration)}</span>` : ""}
      <span>•</span>
      <span>${song.sections.length} seções (${cols}×${rows})</span>
    `;
  }

  function renderColorLegend() {
    const song = getActiveSong();
    if (!song) return;
    const seen = [];
    song.sections.forEach((s) => {
      if (!seen.includes(s.type)) seen.push(s.type);
    });
    const order = ["it", "v", "pr", "r1", "r2", "p", "f"].filter((t) => seen.includes(t));
    $("color-legend").innerHTML = `<span style="font-weight:800;">Cores:</span>` + order.map((t) => `
      <span class="legend-item part-${t}">
        <span class="part-badge">${escapeHtml(PART_CODES[t] || t.toUpperCase())}</span>
        <span>${escapeHtml(getPartLabel(song, t))}</span>
      </span>
    `).join("");
  }

  function renderBars(level) {
    let out = `<div class="bars-row" title="Intensidade ${level}/5">`;
    for (let i = 1; i <= 5; i++) {
      out += `<span class="bar-seg ${i <= level ? "intensity-fill" : "intensity-empty"}"></span>`;
    }
    return out + "</div>";
  }

  function renderTimeline() {
    const song = getActiveSong();
    if (!song) return;
    const el = $("timeline");
    const heights = [6, 12, 17, 23, 28, 34];
    el.style.gridTemplateColumns = `repeat(${song.sections.length}, minmax(34px, 1fr))`;

    el.innerHTML = song.sections.map((base, idx) => {
      const s = getSection(song, base);
      const isSel = idx === selectedSecIdx;
      return `
        <button type="button" data-idx="${idx}" class="tl-btn part-${escapeHtml(s.type)}" title="${s.seq}. ${escapeHtml(s.name)} — ${escapeHtml(s.status)}">
          <div class="tl-bar-wrap">
            <div class="tl-bar ${s.level > 0 ? "intensity-fill" : "intensity-empty"}" style="height:${heights[s.level] || 6}px"></div>
          </div>
          <span class="part-pill ${isSel ? "pill-active" : ""}">${escapeHtml(s.code)}</span>
        </button>
      `;
    }).join("");

    el.querySelectorAll(".tl-btn").forEach((btn) => {
      btn.addEventListener("click", () => selectSection(Number(btn.dataset.idx), true));
    });
  }

  function renderDrumGrid() {
    const song = getActiveSong();
    if (!song) return;
    const grid = $("drum-grid");
    const cols = resolveCols(song);
    grid.className = `drum-grid cols-${cols}`;

    grid.innerHTML = song.sections.map((base, idx) => {
      const s = getSection(song, base);
      const nextBase = song.sections[idx + 1];
      const nextSec = nextBase ? getSection(song, nextBase) : null;
      const changesNext = nextSec && nextSec.type !== s.type;
      const isSel = idx === selectedSecIdx;
      const isTacet = Number(s.level) === 0;

      const kitHtml = (s.kit || []).map((k) =>
        `<span class="kit-tag">${escapeHtml(k)}</span>`
      ).join("");

      const nextBadgeHtml = changesNext
        ? `<span class="part-${escapeHtml(nextSec.type)} next-badge" title="Próxima seção muda para ${escapeHtml(nextSec.name)}">→ ${escapeHtml(nextSec.code)} ${escapeHtml(getPartLabel(song, nextSec.type))}</span>`
        : (nextSec
          ? `<span class="same-badge">↻ segue ${escapeHtml(s.code)}</span>`
          : `<span class="part-f next-badge">■ FIM</span>`);

      return `
        <article data-idx="${idx}" class="drum-card part-${escapeHtml(s.type)} ${isTacet ? "card-tacet" : ""} ${isSel ? "card-selected" : ""}">
          <div class="drum-card-header">
            <div class="card-title-group">
              <span class="part-badge">${escapeHtml(s.code)}</span>
              <span class="card-name" title="${escapeHtml(s.name)}">${String(s.seq).padStart(2, "0")} • ${escapeHtml(s.name)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:4px;">
              ${s.time ? `<span class="card-time mono">${escapeHtml(s.time)}</span>` : ""}
              <button type="button" data-edit="${escapeHtml(s.id)}" class="edit-btn no-print" title="Editar pontos de bateria">✏️</button>
            </div>
          </div>

          <div class="drum-card-body">
            <div style="display:flex;flex-direction:column;gap:6px;">
              <div class="status-row">
                <span class="status-text ${isTacet ? "tacet" : ""}">${isTacet ? "⏸ " : "🥁 "}${escapeHtml(s.status)}</span>
                ${renderBars(Number(s.level) || 0)}
              </div>

              <div>
                <div class="kit-row">${kitHtml}</div>
                <p class="groove-text">${escapeHtml(s.groove)}</p>
              </div>

              <div class="cues-box">
                <div class="cue-in" title="${escapeHtml(s.cueIn)}">${escapeHtml(s.cueIn)}</div>
                <div class="cue-out" title="${escapeHtml(s.cueOut)}">↳ ${escapeHtml(s.cueOut)}</div>
              </div>
            </div>

            <div>
              <div class="fill-box">
                <strong>Virada / Deixa:</strong> ${escapeHtml(s.fill)}
              </div>
              <div class="card-bottom-row">
                ${prefs.showChords ? `<span class="chord-guide mono" title="${escapeHtml(s.chords)}">${escapeHtml(s.chords)}</span>` : `<span></span>`}
                ${nextBadgeHtml}
              </div>
            </div>
          </div>
        </article>
      `;
    }).join("");

    grid.querySelectorAll(".drum-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest(".edit-btn")) return;
        selectSection(Number(card.dataset.idx), false);
      });
    });

    grid.querySelectorAll(".edit-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openEditor(btn.dataset.edit);
      });
    });
  }

  function renderFullGrid() {
    const song = getActiveSong();
    if (!song) return;
    const grid = $("full-grid");

    grid.innerHTML = song.sections.map((base, idx) => {
      const s = getSection(song, base);
      const isSel = idx === selectedSecIdx;
      const linesHtml = (s.lines || []).map((l) => `
        <div class="line-pair">
          <div class="line-chords mono">${escapeHtml(l.c)}</div>
          <div class="line-lyrics mono">${escapeHtml(l.l || " ")}</div>
        </div>
      `).join("");

      return `
        <article id="full-${escapeHtml(s.id)}" class="drum-card part-${escapeHtml(s.type)} ${isSel ? "card-selected" : ""}">
          <div class="drum-card-header">
            <div class="card-title-group">
              <span class="part-badge">${escapeHtml(s.code)}</span>
              <span class="card-name">${String(s.seq).padStart(2, "0")} • ${escapeHtml(s.name)} ${s.time ? "(" + escapeHtml(s.time) + ")" : ""}</span>
            </div>
            <span class="kit-tag">${Number(s.level) === 0 ? "⏸ " : "🥁 "}${escapeHtml(s.status)}</span>
          </div>
          <div class="full-lines">
            ${linesHtml}
            <div class="full-drum-note">
              <strong>🥁 Bateria:</strong> ${escapeHtml(s.groove)} — ${escapeHtml(s.fill)}
            </div>
          </div>
        </article>
      `;
    }).join("");
  }

  function updateSummary() {
    const song = getActiveSong();
    if (!song) return;
    const s = getSection(song, song.sections[selectedSecIdx]);
    const el = $("active-summary");
    el.className = `part-${s.type} part-badge mono`;
    el.textContent = `${String(s.seq).padStart(2, "0")}/${song.sections.length} • ${s.code} ${s.name} — ${Number(s.level) === 0 ? "⏸ " : "🥁 "}${s.status}`;
  }

  function selectSection(idx, scrollIfFull) {
    const song = getActiveSong();
    if (!song) return;
    selectedSecIdx = Math.max(0, Math.min(song.sections.length - 1, idx));
    renderTimeline();
    renderDrumGrid();
    renderFullGrid();
    updateSummary();
    if (scrollIfFull && currentMode === "full") {
      const target = $("full-" + song.sections[selectedSecIdx].id);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  // Editor Modal
  function renderKitChips() {
    const wrap = $("ed-kit-chips");
    wrap.innerHTML = KIT_OPTIONS.map((k) => {
      const active = editingKit.includes(k);
      return `<button type="button" data-kit="${escapeHtml(k)}" class="chip-btn ${active ? "active" : ""}">${escapeHtml(k)}</button>`;
    }).join("");
    wrap.querySelectorAll(".chip-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.kit;
        if (editingKit.includes(k)) editingKit = editingKit.filter((x) => x !== k);
        else editingKit.push(k);
        renderKitChips();
      });
    });
  }

  function openEditor(secId) {
    const song = getActiveSong();
    if (!song) return;
    const base = song.sections.find((s) => s.id === secId);
    if (!base) return;
    const s = getSection(song, base);
    editingSecId = secId;
    editingKit = [...(s.kit || [])];
    $("modal-heading").textContent = `Ajustar Bateria — ${String(s.seq).padStart(2, "0")} ${s.code} (${s.name})`;
    $("ed-level").value = String(s.level);
    $("ed-status").value = s.status;
    $("ed-groove").value = s.groove;
    $("ed-fill").value = s.fill;
    renderKitChips();
    $("edit-modal").classList.remove("hidden");
  }

  function closeEditor() {
    editingSecId = null;
    $("edit-modal").classList.add("hidden");
  }

  $("modal-close").addEventListener("click", closeEditor);
  $("edit-modal").addEventListener("click", (e) => {
    if (e.target === $("edit-modal")) closeEditor();
  });

  $("modal-save").addEventListener("click", () => {
    const song = getActiveSong();
    if (!song || !editingSecId) return;
    if (!overrides[song.id]) overrides[song.id] = {};
    overrides[song.id][editingSecId] = {
      level: Number($("ed-level").value),
      status: $("ed-status").value.trim() || "TOCAR",
      kit: editingKit.length ? editingKit : ["Fora"],
      groove: $("ed-groove").value.trim(),
      fill: $("ed-fill").value.trim()
    };
    writeJSON(KEYS.OVERRIDES, overrides);
    renderTimeline();
    renderDrumGrid();
    renderFullGrid();
    updateSummary();
    closeEditor();
    showToast("Alteração salva offline no tablet!");
  });

  $("modal-reset").addEventListener("click", () => {
    const song = getActiveSong();
    if (!song || !editingSecId) return;
    if (overrides[song.id]) {
      delete overrides[song.id][editingSecId];
      writeJSON(KEYS.OVERRIDES, overrides);
    }
    openEditor(editingSecId);
    renderTimeline();
    renderDrumGrid();
    renderFullGrid();
    updateSummary();
    showToast("Bloco restaurado para o padrão.");
  });

  // Grid Columns cycling
  function updateColsButton() {
    const song = getActiveSong();
    const cols = resolveCols(song);
    const label = colMode === "auto" ? `Grade: Auto (${cols}c)` : `Grade: ${cols} col`;
    $("btn-cols").textContent = label;
    renderHeaderMeta();
  }

  $("btn-cols").addEventListener("click", () => {
    const cycle = ["auto", 4, 6, 3, 2];
    const next = cycle[(cycle.indexOf(colMode) + 1) % cycle.length];
    colMode = next;
    updateColsButton();
    renderDrumGrid();
  });

  // Song switcher
  $("song-select").addEventListener("change", (e) => {
    activeSongIdx = Number(e.target.value);
    loadActiveSong();
  });
  $("btn-prev-song").addEventListener("click", () => {
    if (!songs.length) return;
    activeSongIdx = (activeSongIdx - 1 + songs.length) % songs.length;
    loadActiveSong();
  });
  $("btn-next-song").addEventListener("click", () => {
    if (!songs.length) return;
    activeSongIdx = (activeSongIdx + 1) % songs.length;
    loadActiveSong();
  });

  // Mode toggle
  function setMode(mode) {
    currentMode = mode;
    $("drum-view").classList.toggle("hidden", mode !== "drum");
    $("full-view").classList.toggle("hidden", mode !== "full");
    $("mode-drum").classList.toggle("active", mode === "drum");
    $("mode-full").classList.toggle("active", mode === "full");
  }
  $("mode-drum").addEventListener("click", () => setMode("drum"));
  $("mode-full").addEventListener("click", () => setMode("full"));

  // Toggles
  $("opt-dim-tacet").checked = prefs.dimTacet;
  $("drum-view").classList.toggle("dim-tacet-active", prefs.dimTacet);
  $("opt-dim-tacet").addEventListener("change", (e) => {
    prefs.dimTacet = e.target.checked;
    writeJSON(KEYS.PREFS, prefs);
    $("drum-view").classList.toggle("dim-tacet-active", prefs.dimTacet);
  });

  $("opt-chords").checked = prefs.showChords;
  $("opt-chords").addEventListener("change", (e) => {
    prefs.showChords = e.target.checked;
    writeJSON(KEYS.PREFS, prefs);
    renderDrumGrid();
  });

  $("btn-theme").addEventListener("click", () => {
    applyTheme(prefs.theme === "dark" ? "light" : "dark");
  });

  $("btn-wakelock").addEventListener("click", () => {
    if (wakeLockDesired) releaseWakeLock();
    else requestWakeLock();
  });

  $("btn-print").addEventListener("click", () => window.print());

  // Export JSON
  $("btn-export").addEventListener("click", () => {
    const song = getActiveSong();
    if (!song) return;
    const payload = {
      ...song,
      bpm: currentBpm,
      sections: song.sections.map((b) => getSection(song, b))
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `capivara-music-${song.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("JSON exportado com suas marcações!");
  });

  // Import JSON song directly on tablet
  $("btn-import").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !parsed.title || !Array.isArray(parsed.sections) || !parsed.sections.length) {
        throw new Error("Formato inválido");
      }
      if (!parsed.id) {
        parsed.id = "custom-" + Date.now();
      }
      customSongs = customSongs.filter((s) => s.id !== parsed.id);
      customSongs.push(parsed);
      writeJSON(KEYS.CUSTOM_SONGS, customSongs);

      const existingIdx = songs.findIndex((s) => s.id === parsed.id);
      if (existingIdx >= 0) {
        songs[existingIdx] = parsed;
        activeSongIdx = existingIdx;
      } else {
        songs.push(parsed);
        activeSongIdx = songs.length - 1;
      }
      loadActiveSong();
      showToast(`Música “${parsed.title}” salva offline!`);
    } catch {
      showToast("Erro ao importar JSON. Verifique o formato do chart.");
    } finally {
      e.target.value = "";
    }
  });

  // Metronome
  function playClick(accent) {
    if (!soundOn) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.value = accent ? 1240 : 860;
      gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.045);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.05);
    } catch {}
  }

  function tickBeat() {
    document.querySelectorAll(".beat-dot").forEach((d, i) => {
      d.classList.remove("beat-on", "beat-accent");
      if (i === beat) d.classList.add(beat === 0 ? "beat-accent" : "beat-on");
    });
    playClick(beat === 0);
    beat = (beat + 1) % 4;
  }

  function stopMetronome() {
    if (metroTimer) {
      clearInterval(metroTimer);
      metroTimer = null;
    }
    $("metro-icon").textContent = "▶";
    document.querySelectorAll(".beat-dot").forEach((d) => d.classList.remove("beat-on", "beat-accent"));
  }

  function startMetronome() {
    stopMetronome();
    beat = 0;
    $("metro-icon").textContent = "■";
    tickBeat();
    metroTimer = setInterval(tickBeat, Math.round(60000 / Math.max(30, Math.min(240, currentBpm))));
  }

  function toggleMetronome() {
    if (metroTimer) stopMetronome();
    else startMetronome();
  }

  function adjustBpm(delta) {
    currentBpm = Math.max(40, Math.min(220, currentBpm + delta));
    $("bpm-readout").textContent = `${currentBpm} BPM`;
    if (metroTimer) startMetronome();
  }

  $("metro-toggle").addEventListener("click", toggleMetronome);
  $("bpm-down").addEventListener("click", () => adjustBpm(-1));
  $("bpm-up").addEventListener("click", () => adjustBpm(1));
  $("sound-toggle").addEventListener("click", (e) => {
    soundOn = !soundOn;
    e.target.textContent = soundOn ? "🔊" : "🔇";
    showToast(soundOn ? "Clique sonoro ativado" : "Metrônomo apenas visual");
  });

  // Keyboard & Bluetooth Page Turner Pedal
  window.addEventListener("keydown", (e) => {
    if (!$("edit-modal").classList.contains("hidden")) {
      if (e.key === "Escape") closeEditor();
      return;
    }
    if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
    if (e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      selectSection(selectedSecIdx + 1, true);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      selectSection(selectedSecIdx - 1, true);
    } else if (e.key === " ") {
      e.preventDefault();
      toggleMetronome();
    }
  });

  // Boot
  applyTheme(prefs.theme);
  registerSW();
  loadAllSongs();
})();
