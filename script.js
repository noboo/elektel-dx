(() => {
  'use strict';

  // Register Service Worker for offline PWA
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  const STORAGE_LOGS = 'elektel_dx_logs_v1';
  const STORAGE_THEME = 'elektel_dx_theme_v1';
  const STORAGE_MODEL = 'elektel_dx_model_v1';

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const OPEN_STRINGS = {
    6: { label: '6E', freq: 82.41 },
    5: { label: '5A', freq: 110.00 },
    4: { label: '4D', freq: 146.83 },
    3: { label: '3G', freq: 196.00 },
    2: { label: '2B', freq: 246.94 },
    1: { label: '1E', freq: 329.63 }
  };

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);

  const canvas = $('#main-canvas');
  const ctx = canvas.getContext('2d');
  const snapCanvas = $('#snap-canvas');
  const snapCtx = snapCanvas.getContext('2d');

  // Audio State
  let audioCtx = null;
  let micStream = null;
  let analyserMain, analyserLow, analyserMid, analyserHigh;
  let bufMain = new Float32Array(2048);
  let bufLow = new Float32Array(2048);
  let bufMid = new Float32Array(2048);
  let bufHigh = new Float32Array(2048);

  // App State
  let isLive = false;
  let isHold = false;
  let vizMode = 'scope'; // scope | strobe | wheel
  let timeScale = 1;
  let gainScale = 1;
  let scaleMm = 648;

  const bandVisible = { low: true, mid: true, high: true };
  const peakHold = {
    low: { val: 0, ts: 0 },
    mid: { val: 0, ts: 0 },
    high: { val: 0, ts: 0 }
  };

  // Pitch & Intonation
  const freqHist = [];
  let octRefFreq = null;
  let latestFreq = -1;
  let latestCents = 0;
  let latestNote = '--';
  let latestDb = -60;
  let latestRatios = { low: 33, mid: 34, high: 33 };

  // Noise / Ground / Pot
  let gndRefDb = null;
  let spikeCount = 0;
  let prevDb = -60;
  let spikeFlash = 0;
  const potSpikes = new Set();

  // Fretboard
  let autoSweep = true;
  let selStr = 6;
  let selFret = 12;
  const fretMap = {};
  let sweepTimer = null;

  // Sim State
  let simMode = 'tone_sharp'; // tone_sharp | tone_zero | hum | idle
  let simTouch = false;
  let simPhase = 0;

  // Visual Motion
  const strobePhase = [0, 0, 0, 0];
  const wheelAngle = { low: 0, mid: 0, high: 0 };

  // Logs
  let logs = [];

  /* --- Helpers --- */
  function getColors() {
    const cs = getComputedStyle(document.documentElement);
    return {
      low: cs.getPropertyValue('--low').trim(),
      mid: cs.getPropertyValue('--mid').trim(),
      high: cs.getPropertyValue('--high').trim(),
      accent: cs.getPropertyValue('--accent').trim(),
      danger: cs.getPropertyValue('--danger').trim(),
      border: cs.getPropertyValue('--border').trim(),
      text: cs.getPropertyValue('--text').trim(),
      muted: cs.getPropertyValue('--muted').trim()
    };
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));
  }

  function calcRMS(buf) {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.sqrt(sum / buf.length);
  }

  // Parabolic-interpolated autocorrelation (from ELEKTEL-TU)
  function autoCorrelate(buf, sr) {
    const rms = calcRMS(buf);
    if (rms < 0.008) return -1;

    let r1 = 0, r2 = buf.length - 1;
    for (let i = 0; i < buf.length / 2; i++) {
      if (Math.abs(buf[i]) < 0.2) { r1 = i; break; }
    }
    for (let i = 1; i < buf.length / 2; i++) {
      if (Math.abs(buf[buf.length - i]) < 0.2) { r2 = buf.length - i; break; }
    }

    const sliced = buf.slice(r1, r2);
    const size = sliced.length;
    if (size < 32) return -1;

    const minLag = Math.floor(sr / 1400);
    const maxLag = Math.min(size - 2, Math.floor(sr / 45));
    let bestLag = -1;
    let bestCorr = 0;
    const corrs = new Float32Array(maxLag + 2);

    for (let lag = minLag; lag <= maxLag; lag++) {
      let c = 0;
      const limit = Math.min(size - lag, 1024);
      for (let i = 0; i < limit; i++) c += sliced[i] * sliced[i + lag];
      corrs[lag] = c;
      if (c > bestCorr) { bestCorr = c; bestLag = lag; }
    }
    if (bestLag <= minLag || bestLag >= maxLag || bestCorr < 0.05) return -1;

    const y1 = corrs[bestLag - 1], y2 = corrs[bestLag], y3 = corrs[bestLag + 1];
    const denom = 2 * (2 * y2 - y1 - y3);
    const shift = denom !== 0 ? (y3 - y1) / denom : 0;
    return sr / (bestLag + shift);
  }

  function getMedian(arr) {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  function freqToNote(freq) {
    const midi = 12 * Math.log2(freq / 440) + 69;
    const rounded = Math.round(midi);
    const cents = (midi - rounded) * 100;
    const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
    const oct = Math.floor(rounded / 12) - 1;
    return { name: `${name}${oct}`, cents };
  }

  function checkMainsHum(freq) {
    if (freq <= 0) return false;
    return [50, 60, 100, 120].some((t) => Math.abs(freq - t) <= 1.8);
  }

  function calcSaddleMm(centsDiff) {
    return scaleMm * (Math.pow(2, centsDiff / 1200) - 1);
  }

  /* --- Build UI --- */
  function buildNeckGrid() {
    const grid = $('#neck-grid');
    grid.innerHTML = '';
    const inlays = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);

    const h0 = document.createElement('div');
    h0.className = 'nk-hdr';
    h0.textContent = 'F';
    grid.appendChild(h0);

    [6, 5, 4, 3, 2, 1].forEach((s) => {
      const h = document.createElement('div');
      h.className = 'nk-hdr';
      h.textContent = OPEN_STRINGS[s].label;
      grid.appendChild(h);
    });

    for (let f = 0; f <= 24; f++) {
      const fn = document.createElement('div');
      fn.className = 'nk-fret-num' + (inlays.has(f) ? ' inlay' : '');
      fn.textContent = f === 0 ? 'O' : f;
      grid.appendChild(fn);

      [6, 5, 4, 3, 2, 1].forEach((s) => {
        const cell = document.createElement('div');
        cell.className = 'nk-cell' + (f === 0 ? ' nut' : '');
        cell.dataset.str = s;
        cell.dataset.fret = f;
        if (s === selStr && f === selFret) cell.classList.add('sel');
        cell.addEventListener('click', () => selectFret(s, f));
        grid.appendChild(cell);
      });
    }
  }

  function buildPotCells() {
    const wrap = $('#pot-cells');
    wrap.innerHTML = '';
    for (let i = 0; i <= 10; i++) {
      const c = document.createElement('div');
      c.className = 'pot-cell';
      c.id = `pot-c-${i}`;
      c.textContent = i;
      wrap.appendChild(c);
    }
  }

  function renderPotCells() {
    for (let i = 0; i <= 10; i++) {
      const el = $(`#pot-c-${i}`);
      const hit = potSpikes.has(i);
      el.classList.toggle('hit', hit);
      el.textContent = hit ? `${i}✕` : i;
    }
  }

  function selectFret(s, f) {
    selStr = s;
    selFret = f;
    $$('.str-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.str) === s));
    $$('.nk-cell').forEach((c) => {
      c.classList.toggle('sel', Number(c.dataset.str) === s && Number(c.dataset.fret) === f);
    });
    $('#fret-sel-label').textContent = `SELECT: ${OPEN_STRINGS[s].label} - ${f === 0 ? 'OPEN' : f + 'F'}`;
  }

  function markFret(status) {
    fretMap[`${selStr}-${selFret}`] = status;
    refreshNeck();
  }

  function refreshNeck() {
    let ok = 0, buzz = 0, choke = 0;
    $$('.nk-cell').forEach((c) => {
      const st = fretMap[`${c.dataset.str}-${c.dataset.fret}`];
      c.classList.remove('s-ok', 's-buzz', 's-choke');
      c.textContent = '';
      if (st === 'ok') { c.classList.add('s-ok'); c.textContent = '◆'; ok++; }
      else if (st === 'buzz') { c.classList.add('s-buzz'); c.textContent = '▲'; buzz++; }
      else if (st === 'choke') { c.classList.add('s-choke'); c.textContent = '✕'; choke++; }
    });
    $('#fret-summary').textContent = `OK: ${ok} / BUZZ: ${buzz} / CHOKE: ${choke}`;
  }

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(STORAGE_THEME, theme);
    $$('.theme-btn').forEach((b) => b.classList.toggle('active', b.dataset.theme === theme));
  }

  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* --- Audio Init --- */
  async function startAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') await audioCtx.resume();

      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });

      const src = audioCtx.createMediaStreamSource(micStream);
      const fftSize = 4096;

      analyserMain = audioCtx.createAnalyser();
      analyserMain.fftSize = fftSize;

      const lp = audioCtx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 250;

      const bp = audioCtx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 800; bp.Q.value = 0.7;

      const hp = audioCtx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 2500;

      analyserLow = audioCtx.createAnalyser();
      analyserMid = audioCtx.createAnalyser();
      analyserHigh = audioCtx.createAnalyser();
      analyserLow.fftSize = analyserMid.fftSize = analyserHigh.fftSize = fftSize;

      src.connect(analyserMain);
      src.connect(lp); lp.connect(analyserLow);
      src.connect(bp); bp.connect(analyserMid);
      src.connect(hp); hp.connect(analyserHigh);

      bufMain = new Float32Array(fftSize);
      bufLow = new Float32Array(fftSize);
      bufMid = new Float32Array(fftSize);
      bufHigh = new Float32Array(fftSize);

      isLive = true;
      $('#btn-audio').classList.remove('primary');
      $('#btn-audio').classList.add('live');
      $('#btn-audio').textContent = 'STOP AUDIO';
      $('#status-led').className = 'led active';
      $('#sim-bar').classList.add('hidden');
      $('#guide-bar').textContent = 'LIVE RAW 入力中 — 12F倍音で SET REF を押すとオクターブ計測、無音時はアース基準をロック';
    } catch (err) {
      alert('オーディオ入力の取得に失敗しました。HTTPS環境とマイク／オーディオI/Fの許可を確認してください。');
    }
  }

  function stopAudio() {
    isLive = false;
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    $('#btn-audio').classList.remove('live');
    $('#btn-audio').classList.add('primary');
    $('#btn-audio').textContent = 'AUDIO IN';
    $('#status-led').className = 'led sim';
    $('#sim-bar').classList.remove('hidden');
    $('#guide-bar').textContent = 'SIMモード稼働中 — AUDIO IN で実機入力へ切替';
  }

  /* --- Simulator --- */
  function fillSimBuffers() {
    simPhase += 0.04;
    const sr = 48000;
    const baseFreq = OPEN_STRINGS[selStr].freq * 2; // 12F
    let f = baseFreq;
    if (simMode === 'tone_sharp') f = baseFreq * Math.pow(2, 12 / 1200);
    else if (simMode === 'tone_zero') f = baseFreq;
    else if (simMode === 'hum') f = 60;

    const humAmp = simTouch ? 0.015 : (simMode === 'hum' ? 0.32 : 0.05);
    const toneAmp = (simMode === 'tone_sharp' || simMode === 'tone_zero') ? 0.35 : 0;

    for (let i = 0; i < bufMain.length; i++) {
      const t = (i / sr) + simPhase * 0.01;
      const l = humAmp * Math.sin(2 * Math.PI * 60 * t) + (f < 250 ? toneAmp * 0.7 * Math.sin(2 * Math.PI * f * t) : 0);
      const m = (f >= 250 ? toneAmp * Math.sin(2 * Math.PI * f * t) : toneAmp * 0.5 * Math.sin(2 * Math.PI * f * 2 * t));
      const h = (spikeFlash > 0 ? 0.85 : 0.015) * (Math.random() * 2 - 1);
      bufLow[i] = l;
      bufMid[i] = m;
      bufHigh[i] = h;
      bufMain[i] = l + m + h;
    }
    if (spikeFlash > 0) spikeFlash--;
  }

  /* --- Snapshot & Logging --- */
  function captureSnapshot() {
    const step = Math.max(1, Math.floor(bufMain.length / 220));
    const len = Math.floor(bufMain.length / step);
    const l = new Float32Array(len);
    const m = new Float32Array(len);
    const h = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      l[i] = bufLow[i * step];
      m[i] = bufMid[i * step];
      h[i] = bufHigh[i * step];
    }
    return { l, m, h };
  }

  function recordLog() {
    const snap = captureSnapshot();
    const activeTab = $('.side-tab.active').dataset.tab;
    let type = 'OCTAVE';
    let target = OPEN_STRINGS[selStr].label;
    let detail = '';
    let status = 'ok';
    let rx = '';

    if (activeTab === 'fret') {
      type = 'FRET';
      const st = fretMap[`${selStr}-${selFret}`] || 'ok';
      target = `${OPEN_STRINGS[selStr].label} ${selFret === 0 ? 'OPEN' : selFret + 'F'}`;
      detail = st.toUpperCase();
      status = st === 'ok' ? 'ok' : st === 'buzz' ? 'warn' : 'fail';
      if (st === 'ok') rx = `${target} に異常なビビり・音詰まりはありません。`;
      else if (st === 'buzz') rx = selFret === 0
        ? `${target} でバズ検知。ナット溝の切りすぎ（低すぎ）や溝角度不良の疑いがあります。`
        : `${target} でフレットバズ検知。1つ先のフレット浮き、またはネックの逆反りを確認してください。`;
      else rx = `${target} で音詰まり（チョークアウト）検知。指板Rに対して弦高が低すぎるか、ハイ起き・フレット浮きが原因です。`;
    } else if (spikeCount > 0 || gndRefDb !== null || checkMainsHum(latestFreq)) {
      type = 'NOISE';
      target = $('#pot-target').value;
      const drop = gndRefDb !== null ? gndRefDb - latestDb : null;
      detail = `Floor ${latestDb.toFixed(1)}dB / Spike ${spikeCount}`;
      if (spikeCount > 0) {
        status = 'fail';
        const pts = Array.from(potSpikes).sort((a, b) => a - b).join(', ');
        rx = `${target} の目盛り [${pts || '測定点'}] 付近でガリを検知しました。接点洗浄またはポット交換を推奨します。`;
      } else if (drop !== null && drop < 6) {
        status = 'warn';
        detail += ` / GND -${drop.toFixed(1)}dB`;
        rx = '弦タッチ時のノイズ減衰が6dB未満です。ブリッジ裏の弦アース線・ジャックのコールド側を確認してください。';
      } else if (checkMainsHum(latestFreq)) {
        status = 'warn';
        detail = `MAINS HUM ${latestFreq.toFixed(1)}Hz`;
        rx = '商用電源ハム（50/60Hz帯）が支配的です。キャビティのシールディングやアースループを確認してください。';
      } else {
        rx = 'ノイズフロア・弦アースの減衰ともに良好な状態です。';
      }
    } else {
      type = 'OCTAVE';
      const dMm = calcSaddleMm(latestCents);
      const absC = Math.abs(latestCents);
      status = absC <= 2 ? 'ok' : absC <= 10 ? 'warn' : 'fail';
      const dir = dMm >= 0 ? `後ろ +${dMm.toFixed(2)}mm` : `前 ${dMm.toFixed(2)}mm`;
      target = `${latestNote} (${scaleMm}mm)`;
      detail = `${latestCents >= 0 ? '+' : ''}${latestCents.toFixed(1)}¢ / ${dir}`;
      if (status === 'ok') {
        rx = 'オクターブピッチは適正範囲内です。サドル調整は不要です。';
      } else {
        const pitch = parseFloat($('#screw-pitch').value);
        const turns = (Math.abs(dMm) / pitch).toFixed(1);
        rx = `${target} が ${latestCents > 0 ? 'シャープ' : 'フラット'}（${latestCents.toFixed(1)}¢）しています。サドルを ${dir}（ビス約 ${turns} 回転）調整してください。`;
        if ($('#bridge-type').value === 'tom' && dMm > 4.5) {
          rx += ' TOMブリッジで可動域が足りない場合は、サドルのコマを180度前後反転させてください。';
        }
      }
    }

    logs.unshift({
      time: new Date().toTimeString().slice(0, 8),
      type,
      target,
      detail,
      db: Number(latestDb.toFixed(1)),
      ratios: { ...latestRatios },
      status,
      rx,
      snap
    });
    if (logs.length > 80) logs.pop();
    saveLogs();
    renderLogs();
  }

  function saveLogs() {
    try {
      const stripped = logs.map(({ snap, ...rest }) => rest);
      localStorage.setItem(STORAGE_LOGS, JSON.stringify(stripped));
    } catch {}
  }

  function loadLogs() {
    try { logs = JSON.parse(localStorage.getItem(STORAGE_LOGS) || '[]'); } catch { logs = []; }
  }

  function renderLogs() {
    $('#log-count').textContent = `(${logs.length})`;
    const list = $('#log-list');
    if (logs.length === 0) {
      list.innerHTML = '<div class="log-empty">TAP LOG RECORD — 行タップで波形スナップショット＆リペア処方箋</div>';
      return;
    }
    list.innerHTML = logs.map((l, idx) => `
      <div class="log-row st-${l.status}" data-idx="${idx}">
        <span class="log-time">${l.time}</span>
        <span class="log-type">${l.type}</span>
        <span class="log-detail">${escapeHtml(l.target)} · ${escapeHtml(l.detail)}</span>
        <span class="log-db">${l.db > -80 ? l.db.toFixed(1) + 'dB' : '--'}</span>
        <div class="mini-ratio">
          <span class="mr-low" style="width:${l.ratios ? l.ratios.low : 33}%"></span>
          <span class="mr-mid" style="width:${l.ratios ? l.ratios.mid : 34}%"></span>
          <span class="mr-high" style="width:${l.ratios ? l.ratios.high : 33}%"></span>
        </div>
      </div>
    `).join('');
  }

  function openSnapshot(entry) {
    $('#snap-title').textContent = `${entry.time} // ${entry.type} — ${entry.target}`;
    $('#snap-meta').innerHTML = `RESULT: <strong>${escapeHtml(entry.detail)}</strong> | LEVEL: <strong>${entry.db.toFixed(1)} dB</strong>`;
    $('#snap-rx').textContent = entry.rx;

    const c = getColors();
    const w = snapCanvas.width, h = snapCanvas.height;
    snapCtx.clearRect(0, 0, w, h);
    snapCtx.strokeStyle = c.border;
    snapCtx.beginPath();
    snapCtx.moveTo(0, h / 2); snapCtx.lineTo(w, h / 2);
    snapCtx.stroke();

    if (entry.snap) {
      const drawS = (arr, color) => {
        snapCtx.strokeStyle = color;
        snapCtx.lineWidth = 1.6;
        snapCtx.beginPath();
        for (let i = 0; i < arr.length; i++) {
          const x = (i / (arr.length - 1)) * w;
          const y = h / 2 + arr[i] * (h * 0.42);
          if (i === 0) snapCtx.moveTo(x, y); else snapCtx.lineTo(x, y);
        }
        snapCtx.stroke();
      };
      drawS(entry.snap.l, c.low);
      drawS(entry.snap.m, c.mid);
      drawS(entry.snap.h, c.high);
    }
    $('#snap-modal').classList.remove('hidden');
  }

  /* --- Drawing Modes --- */
  function drawScope(w, h, dom, c) {
    ctx.clearRect(0, 0, w, h);

    // Subtle Grid
    ctx.strokeStyle = 'rgba(35, 43, 52, 0.45)';
    ctx.lineWidth = 1;
    const cols = 10, rows = 6;
    ctx.beginPath();
    for (let i = 1; i < cols; i++) {
      const x = (w / cols) * i;
      ctx.moveTo(x, 0); ctx.lineTo(x, h);
    }
    for (let j = 1; j < rows; j++) {
      const y = (h / rows) * j;
      ctx.moveTo(0, y); ctx.lineTo(w, y);
    }
    ctx.stroke();

    // Spike Flash Overlay
    if (spikeFlash > 0) {
      ctx.fillStyle = 'rgba(255, 59, 92, 0.14)';
      ctx.fillRect(0, 0, w, h);
    }

    const drawWave = (buf, color, isDom) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = isDom ? 2.4 : 1.1;
      ctx.globalAlpha = isDom ? 1.0 : 0.35;
      if (isDom) { ctx.shadowColor = color; ctx.shadowBlur = 10; }
      ctx.beginPath();
      const samples = Math.floor(512 / timeScale);
      const slice = w / samples;
      for (let i = 0; i < samples; i++) {
        const v = (buf[i * 2] || 0) * gainScale;
        const y = h / 2 + v * (h * 0.38);
        if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * slice, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    if (bandVisible.low) drawWave(bufLow, c.low, dom === 'low');
    if (bandVisible.mid) drawWave(bufMid, c.mid, dom === 'mid');
    if (bandVisible.high) drawWave(bufHigh, c.high, dom === 'high');
  }

  function drawStrobe(w, h, cents, rms, ratios, c) {
    ctx.clearRect(0, 0, w, h);
    const lanes = 4;
    const pad = 10;
    const laneW = (w - pad * (lanes + 1)) / lanes;
    const speed = rms > 0.01 ? (cents / 45) * 3.5 : 0;
    const laneColors = [c.low, c.low, c.mid, c.high];
    const laneNames = ['LOW HUM', 'ROOM', 'MID / TONE', 'HIGH / TRANS'];
    const laneActivity = [ratios.low, (ratios.low + ratios.mid) / 2, ratios.mid, ratios.high];
    const segH = 38;

    for (let i = 0; i < lanes; i++) {
      strobePhase[i] = (strobePhase[i] + speed * (i + 1) * 0.45 + 1000) % segH;
      const x = pad + i * (laneW + pad);
      const act = Math.max(0.22, Math.min(0.95, laneActivity[i] / 55));

      ctx.fillStyle = laneColors[i];
      ctx.globalAlpha = rms > 0.01 ? act : 0.16;
      for (let y = -segH + strobePhase[i]; y < h - 26; y += segH) {
        ctx.fillRect(x, y, laneW, segH * 0.56);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = c.muted;
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText(laneNames[i], x + 4, h - 10);
    }
  }

  function drawWheel(w, h, rmsL, rmsM, rmsH, cents, c) {
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = (h - 20) / 2;
    const maxR = Math.min(w, h - 20) * 0.39;
    const inTune = Math.abs(cents) <= 2.0 && latestFreq > 0;
    const drift = (cents / 50) * 0.07;

    wheelAngle.low += octRefFreq ? 0 : (rmsL > 0.01 ? drift : 0.002);
    wheelAngle.mid += rmsM > 0.01 ? drift * 1.35 : 0.002;
    wheelAngle.high += rmsH > 0.01 ? drift * 1.9 : 0.002;

    const drawRing = (r, segs, angle, color, active, visible) => {
      if (!visible) return;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.strokeStyle = inTune ? c.accent : color;
      ctx.lineWidth = Math.max(8, maxR * 0.11);
      ctx.globalAlpha = active ? 0.92 : 0.25;
      if (inTune) { ctx.shadowColor = c.accent; ctx.shadowBlur = 14; }
      const step = (Math.PI * 2) / segs;
      for (let i = 0; i < segs; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, r, i * step, i * step + step * 0.56);
        ctx.stroke();
      }
      ctx.restore();
    };

    drawRing(maxR, 16, wheelAngle.low, c.low, rmsL > 0.015 || Boolean(octRefFreq), bandVisible.low);
    drawRing(maxR * 0.74, 16, wheelAngle.mid, c.mid, rmsM > 0.015, bandVisible.mid);
    drawRing(maxR * 0.50, 12, wheelAngle.high, c.high, rmsH > 0.01, bandVisible.high);

    // Center Readout
    ctx.textAlign = 'center';
    ctx.fillStyle = inTune ? c.accent : c.text;
    ctx.font = `800 ${Math.max(24, Math.round(maxR * 0.34))}px ui-monospace, monospace`;
    ctx.fillText(latestNote, cx, cy + 6);

    ctx.fillStyle = c.muted;
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText(latestFreq > 0 ? `${latestFreq.toFixed(1)} Hz` : 'STANDBY', cx, cy + 26);
    ctx.textAlign = 'left';
  }

  /* --- Main Loop --- */
  function loop() {
    requestAnimationFrame(loop);
    if (isHold) return;

    if (isLive) {
      analyserMain.getFloatTimeDomainData(bufMain);
      analyserLow.getFloatTimeDomainData(bufLow);
      analyserMid.getFloatTimeDomainData(bufMid);
      analyserHigh.getFloatTimeDomainData(bufHigh);
    } else {
      fillSimBuffers();
    }

    const rmsMain = calcRMS(bufMain);
    const rmsL = calcRMS(bufLow);
    const rmsM = calcRMS(bufMid);
    const rmsH = calcRMS(bufHigh);

    const db = Math.max(-85, 20 * Math.log10(rmsMain + 1e-6));
    latestDb = db;

    // Live Pot Spike Detection
    if (isLive && db - prevDb > 18 && db > -36) {
      spikeCount++;
      spikeFlash = 8;
      potSpikes.add(Number($('#pot-pos-slider').value));
      renderPotCells();
      $('#val-spikes').textContent = `SPIKE: ${spikeCount}`;
      $('#val-spikes').classList.add('has-spike');
    }
    prevDb = db;

    const total = rmsL + rmsM + rmsH + 1e-6;
    latestRatios = {
      low: Math.round((rmsL / total) * 100),
      mid: Math.round((rmsM / total) * 100),
      high: Math.round((rmsH / total) * 100)
    };
    const dom = latestRatios.low >= latestRatios.mid && latestRatios.low >= latestRatios.high
      ? 'low' : (latestRatios.mid >= latestRatios.high ? 'mid' : 'high');

    // Update 3-Band Meters + 2s Peak Hold
    const now = performance.now();
    ['low', 'mid', 'high'].forEach((b) => {
      const val = latestRatios[b];
      $(`#meter-${b}`).style.width = `${val}%`;
      $(`#pct-${b}`).textContent = `${val}%`;
      if (val >= peakHold[b].val || now - peakHold[b].ts > 2000) {
        peakHold[b].val = val;
        peakHold[b].ts = now;
      }
      $(`#peak-${b}`).style.left = `${Math.min(96, peakHold[b].val)}%`;
    });

    // Level Bar & Ground Delta
    $('#val-db').textContent = db > -80 ? `${db.toFixed(1)} dB` : '-∞ dB';
    const lvlPct = Math.max(0, Math.min(100, ((db + 75) / 75) * 100));
    $('#level-bar-fill').style.width = `${lvlPct}%`;

    if (gndRefDb !== null) {
      const diff = db - gndRefDb;
      $('#val-delta').textContent = `GND ${diff >= 0 ? '+' : ''}${diff.toFixed(1)} dB`;
    } else if (octRefFreq !== null) {
      $('#val-delta').textContent = `REF ${octRefFreq.toFixed(1)}Hz`;
    } else {
      $('#val-delta').textContent = 'REF: OFF';
    }

    // Pitch Detection
    const sr = isLive && audioCtx ? audioCtx.sampleRate : 48000;
    const rawFreq = autoCorrelate(bufMain, sr);

    if (rawFreq > 45 && rawFreq < 1400) {
      freqHist.push(rawFreq);
      if (freqHist.length > 5) freqHist.shift();
      const freq = getMedian(freqHist);
      latestFreq = freq;

      const info = freqToNote(freq);
      latestNote = info.name;
      latestCents = octRefFreq !== null ? 1200 * Math.log2(freq / octRefFreq) : info.cents;

      $('#val-note').textContent = latestNote;
      $('#val-hz').textContent = `${freq.toFixed(1)} Hz`;
      $('#val-cents').textContent = `${latestCents >= 0 ? '+' : ''}${latestCents.toFixed(1)}¢`;

      const isHum = checkMainsHum(freq);
      $('#badge-hum').classList.toggle('hidden', !isHum);
      $('#state-badge').textContent = isHum ? 'MAINS HUM' : (Math.abs(latestCents) <= 2 ? 'LOCKED' : `TONE ${latestNote}`);

      // Saddle Calculation
      const dMm = calcSaddleMm(latestCents);
      const pitch = parseFloat($('#screw-pitch').value);
      const turns = Math.abs(dMm) / pitch;
      if (Math.abs(dMm) < 0.08) {
        $('#val-saddle').textContent = 'SADDLE: JUST (±0.00mm)';
      } else {
        const dir = dMm > 0 ? `後ろ +${dMm.toFixed(2)}mm` : `前 ${dMm.toFixed(2)}mm`;
        $('#val-saddle').textContent = `${dir} (${turns.toFixed(1)}回転)`;
      }
      $('#badge-tom').classList.toggle('hidden', !($('#bridge-type').value === 'tom' && dMm > 4.5));

      // Auto-Sweep Fret Tracking (Live Audio)
      if (isLive && autoSweep && $('.side-tab.active').dataset.tab === 'fret') {
        const openHz = OPEN_STRINGS[selStr].freq;
        const fret = Math.round(12 * Math.log2(freq / openHz));
        if (fret >= 0 && fret <= 24) {
          selectFret(selStr, fret);
          const st = latestRatios.high > 42 ? 'buzz' : 'ok';
          markFret(st);
        }
      }
    } else {
      latestFreq = -1;
      latestNote = '--';
      $('#val-note').textContent = '--';
      $('#val-hz').textContent = '0.0 Hz';
      $('#val-cents').textContent = '0.0¢';
      $('#badge-hum').classList.add('hidden');
      $('#state-badge').textContent = isLive ? 'IDLE' : 'SIM';
    }

    // Draw Canvas
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const c = getColors();
    if (vizMode === 'scope') drawScope(w, h, dom, c);
    else if (vizMode === 'strobe') drawStrobe(w, h, latestCents, rmsMain, latestRatios, c);
    else drawWheel(w, h, rmsL, rmsM, rmsH, latestCents, c);
  }

  /* --- Events --- */
  function bindEvents() {
    $$('.mode-btn').forEach((b) => {
      b.addEventListener('click', () => {
        vizMode = b.dataset.mode;
        $$('.mode-btn').forEach((x) => x.classList.toggle('active', x === b));
      });
    });

    $$('.side-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        $$('.side-tab').forEach((x) => x.classList.toggle('active', x === tab));
        $$('.side-content').forEach((p) => p.classList.toggle('active', p.id === `pane-${tab.dataset.tab}`));
      });
    });

    $$('.band-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const b = chip.dataset.band;
        bandVisible[b] = !bandVisible[b];
        chip.classList.toggle('muted', !bandVisible[b]);
      });
    });

    $('#btn-time').addEventListener('click', () => {
      timeScale = timeScale === 1 ? 2 : (timeScale === 2 ? 4 : 1);
      $('#btn-time').textContent = `TIME ${timeScale}x`;
    });

    $('#btn-gain').addEventListener('click', () => {
      gainScale = gainScale === 1 ? 2 : (gainScale === 2 ? 4 : 1);
      $('#btn-gain').textContent = `GAIN ${gainScale}x`;
    });

    // Control Deck
    $('#btn-audio').addEventListener('click', () => (isLive ? stopAudio() : startAudio()));

    $('#btn-hold').addEventListener('click', () => {
      isHold = !isHold;
      $('#btn-hold').classList.toggle('warn', isHold);
      $('#hold-overlay').classList.toggle('hidden', !isHold);
    });

    $('#btn-ref').addEventListener('click', toggleRef);
    $('#btn-log').addEventListener('click', recordLog);

    // Sim Controls
    $('#sim-oct-sharp').addEventListener('click', () => { simMode = 'tone_sharp'; });
    $('#sim-oct-zero').addEventListener('click', () => { simMode = 'tone_zero'; });
    $('#sim-hum').addEventListener('click', () => { simMode = 'hum'; });
    $('#sim-touch').addEventListener('click', () => {
      simTouch = !simTouch;
      $('#sim-touch').textContent = `弦タッチ: ${simTouch ? 'ON' : 'OFF'}`;
      $('#sim-touch').classList.toggle('active', simTouch);
    });
    $('#sim-spike').addEventListener('click', () => {
      spikeCount++;
      spikeFlash = 10;
      potSpikes.add(Number($('#pot-pos-slider').value));
      renderPotCells();
      $('#val-spikes').textContent = `SPIKE: ${spikeCount}`;
      $('#val-spikes').classList.add('has-spike');
    });

    // Fretboard Controls
    $$('.str-btn').forEach((b) => {
      b.addEventListener('click', () => selectFret(Number(b.dataset.str), selFret));
    });
    $('#btn-autosweep').addEventListener('click', () => {
      autoSweep = !autoSweep;
      $('#btn-autosweep').textContent = `AUTO-SWEEP: ${autoSweep ? 'ON' : 'OFF'}`;
      $('#btn-autosweep').classList.toggle('active', autoSweep);
    });
    $('#btn-demo-sweep').addEventListener('click', runDemoSweep);
    $('#btn-mark-ok').addEventListener('click', () => markFret('ok'));
    $('#btn-mark-buzz').addEventListener('click', () => markFret('buzz'));
    $('#btn-mark-choke').addEventListener('click', () => markFret('choke'));
    $('#btn-mark-clr').addEventListener('click', () => {
      Object.keys(fretMap).forEach((k) => delete fretMap[k]);
      refreshNeck();
    });

    $('#pot-pos-slider').addEventListener('input', (e) => {
      $('#pot-pos-val').textContent = `POS: ${e.target.value}`;
    });

    // Log Panel
    $('#btn-clear-log').addEventListener('click', () => {
      logs = [];
      saveLogs();
      renderLogs();
    });
    $('#log-list').addEventListener('click', (e) => {
      const row = e.target.closest('.log-row');
      if (!row) return;
      const entry = logs[Number(row.dataset.idx)];
      if (entry) openSnapshot(entry);
    });

    // Tools Drawer
    $('#btn-tools').addEventListener('click', () => $('#tools-drawer').classList.remove('hidden'));
    $('#btn-close-tools').addEventListener('click', () => $('#tools-drawer').classList.add('hidden'));
    $('#drawer-backdrop').addEventListener('click', () => $('#tools-drawer').classList.add('hidden'));

    $$('.theme-btn').forEach((b) => {
      b.addEventListener('click', () => setTheme(b.dataset.theme));
    });

    $$('.scale-btn').forEach((b) => {
      b.addEventListener('click', () => {
        $$('.scale-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        scaleMm = Number(b.dataset.scale);
        $('#custom-scale').value = scaleMm;
        $('#lbl-scale').textContent = `${scaleMm}mm`;
      });
    });

    $('#custom-scale').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      if (v >= 500 && v <= 900) {
        scaleMm = v;
        $('#lbl-scale').textContent = `${scaleMm}mm`;
      }
    });

    $('#guitar-model').addEventListener('input', (e) => localStorage.setItem(STORAGE_MODEL, e.target.value));

    $('#btn-copy-csv').addEventListener('click', () => {
      navigator.clipboard.writeText(buildCsv()).then(() => {
        $('#btn-copy-csv').textContent = 'COPIED';
        setTimeout(() => ($('#btn-copy-csv').textContent = 'COPY CSV'), 1200);
      });
    });

    $('#btn-dl-csv').addEventListener('click', () => {
      const blob = new Blob([buildCsv()], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `elektel-dx-report-${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });

    $('#btn-print').addEventListener('click', printReport);

    // Modal
    $('#btn-close-snap').addEventListener('click', () => $('#snap-modal').classList.add('hidden'));
    $('#snap-backdrop').addEventListener('click', () => $('#snap-modal').classList.add('hidden'));

    // Keyboard Shortcuts (PC Workbench)
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        $('#btn-hold').click();
      } else if (e.code === 'Enter') {
        e.preventDefault();
        recordLog();
      } else if (e.key >= '1' && e.key <= '6') {
        selectFret(Number(e.key), selFret);
      } else if (e.key.toLowerCase() === 'g') {
        toggleRef();
      }
    });
  }

  function toggleRef() {
    if (octRefFreq !== null || gndRefDb !== null) {
      octRefFreq = null;
      gndRefDb = null;
      $('#btn-ref').classList.remove('active');
      $('#badge-oct').classList.add('hidden');
      $('#guide-bar').textContent = 'REF 解除しました';
      return;
    }
    if (latestFreq > 75 && !checkMainsHum(latestFreq)) {
      octRefFreq = latestFreq;
      $('#btn-ref').classList.add('active');
      $('#badge-oct').classList.remove('hidden');
      $('#guide-bar').textContent = `12F基準 (${octRefFreq.toFixed(1)}Hz) ロック中 — 12F実音を弾くとサドル移動量を表示`;
    } else {
      gndRefDb = latestDb;
      $('#btn-ref').classList.add('active');
      $('#guide-bar').textContent = `アース基準 (${gndRefDb.toFixed(1)}dB) ロック中 — 弦に触れてノイズ減衰を確認してください`;
    }
  }

  function runDemoSweep() {
    if (sweepTimer) {
      clearInterval(sweepTimer);
      sweepTimer = null;
      $('#btn-demo-sweep').textContent = '▶ DEMO';
      return;
    }
    let f = 0;
    $('#btn-demo-sweep').textContent = '■ STOP';
    sweepTimer = setInterval(() => {
      selectFret(selStr, f);
      const st = (f === 7 || f === 12) ? 'buzz' : (f === 17 ? 'choke' : 'ok');
      markFret(st);
      const cell = $(`.nk-cell[data-str="${selStr}"][data-fret="${f}"]`);
      if (cell) cell.scrollIntoView({ block: 'nearest' });
      f++;
      if (f > 24) {
        clearInterval(sweepTimer);
        sweepTimer = null;
        $('#btn-demo-sweep').textContent = '▶ DEMO';
      }
    }, 140);
  }

  function buildCsv() {
    const h = 'Time,Type,Target,Detail,Level_dB,Status,Prescription\n';
    return h + logs.map((l) =>
      `${l.time},${l.type},"${l.target}","${String(l.detail).replace(/"/g, '""')}",${l.db},${l.status},"${l.rx.replace(/"/g, '""')}"`
    ).join('\n');
  }

  function printReport() {
    $('#print-model').textContent = 'MODEL: ' + ($('#guitar-model').value || '未入力');
    $('#print-date').textContent = 'DATE: ' + new Date().toLocaleString('ja-JP');
    $('#print-tbody').innerHTML = logs.map((l) => `
      <tr>
        <td>${l.time}</td><td>${l.type}</td><td>${escapeHtml(l.target)}</td>
        <td>${escapeHtml(l.detail)}</td><td>${l.status.toUpperCase()}</td><td>${escapeHtml(l.rx)}</td>
      </tr>
    `).join('');
    window.print();
  }

  // Init
  function init() {
    setTheme(localStorage.getItem(STORAGE_THEME) || 'std');
    $('#guitar-model').value = localStorage.getItem(STORAGE_MODEL) || '';
    loadLogs();
    buildNeckGrid();
    buildPotCells();
    bindEvents();
    renderLogs();
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    loop();
  }

  init();
})();
