/*!
 * SkibidiFitness · aplicación
 * Datos locales (IndexedDB), sin cuentas, sin servidores y sin analítica.
 */
(function () {
  'use strict';

  const C = window.SkibidiCore;
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const APP_NAME = 'SkibidiFitness';
  const DB_NAME = 'skibidifitness';
  const DB_VERSION = 1;
  const LS_KEY = 'skibidifitness-state-v1';
  const PHOTO_TYPE_LABELS = { frente: 'Frente', perfil: 'Perfil', espalda: 'Espalda', detalle: 'Detalle', otro: 'Otra' };

  let state = null;
  let db = null;
  let dbAvailable = true;
  let storageWarningShown = false;
  let modalApi = null;
  let deferredInstallPrompt = null;
  let saveTimer = null;
  let saveChain = Promise.resolve();
  let localWriteTimer = null;
  let toastCounter = 0;
  let renderToken = 0;
  let chartObservers = [];
  let confirmResolver = null;
  let currentPhotoBlobUrls = [];
  let lightboxPhotoId = null;
  let suppressOnboarding = false;

  const thumbUrls = new Map();
  const displayUrls = new Map();
  const photoRecordCache = new Map();

  const ui = {
    profileMetric: 'weight',
    profileRange: '3m',
    historyUnit: 'month',
    historyAnchor: C.todayISO(),
    historyStatus: 'all',
    exerciseFilter: 'all',
    exerciseMuscle: 'all',
    exerciseQuery: '',
    exerciseChart: 'weight',
    cardioGroup: 'all',
    cardioMetric: 'distance',
    recordsGroup: 'all',
    measurementLimit: 12
  };

  const routeMeta = {
    perfil: { kicker: 'MI PERFIL', title: 'Tu progreso' },
    medidas: { kicker: 'MI PERFIL', title: 'Medidas' },
    fotos: { kicker: 'MI PERFIL', title: 'Fotos de progreso' },
    bascula: { kicker: 'MI PERFIL', title: 'Báscula' },
    objetivos: { kicker: 'MI PERFIL', title: 'Objetivos' },
    entrenamiento: { kicker: 'ENTRENAMIENTO', title: 'Tu diario' },
    historial: { kicker: 'ENTRENAMIENTO', title: 'Historial' },
    ejercicios: { kicker: 'ENTRENAMIENTO', title: 'Fuerza' },
    cardio: { kicker: 'ENTRENAMIENTO', title: 'Cardio' },
    'entrenamiento-objetivos': { kicker: 'ENTRENAMIENTO', title: 'Objetivos deportivos' },
    records: { kicker: 'ENTRENAMIENTO', title: 'Récords' },
    sesion: { kicker: 'ENTRENAMIENTO', title: 'Sesión' },
    ejercicio: { kicker: 'ENTRENAMIENTO', title: 'Progreso del ejercicio' },
    ajustes: { kicker: 'AJUSTES', title: 'Tu app' }
  };

  /* ------------------------------------------------------------------ *
   * Utilidades de interfaz
   * ------------------------------------------------------------------ */

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function attrc(value) { return esc(value); }

  function icon(name, cls) {
    return '<svg class="' + (cls || '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  function plural(n, singular, pluralForm) {
    return n === 1 ? singular : (pluralForm || singular + 's');
  }

  function initials(name) {
    const clean = String(name || '').trim();
    if (!clean) return 'SF';
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function firstName(name) {
    return String(name || '').trim().split(/\s+/)[0] || '';
  }

  function ageFromBirth(date) {
    const d = C.parseISODate(date);
    if (!d) return null;
    const today = new Date();
    let age = today.getFullYear() - d.getFullYear();
    const m = today.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < d.getDate())) age -= 1;
    return age > 0 && age < 120 ? age : null;
  }

  function wUnit() { return (state && state.settings.weightUnit) || 'kg'; }
  function dUnit() { return (state && state.settings.distanceUnit) || 'km'; }
  function hUnit() { return (state && state.settings.heightUnit) || 'cm'; }
  function fmtW(kg, decimals) { return C.formatWeight(kg, wUnit(), decimals); }
  function fmtD(km, unit, decimals) { return C.formatDistance(km, unit || dUnit(), decimals); }
  function fmtVol(kg, unit, decimals) {
    if (kg == null) return '—';
    const target = unit || wUnit();
    return C.fmtNumber(C.kgToUnit(kg, target), decimals == null ? 0 : decimals) + ' ' + C.weightUnitLabel(target);
  }
  function fmtH(cm, decimals) { return C.formatLength(cm, hUnit(), decimals); }
  function fmtPct(value) { return value == null ? '—' : C.fmtNumber(value, 1) + ' %'; }
  function fmtCm(value) { return value == null ? '—' : C.fmtNumber(value, 1) + ' cm'; }
  function fmtNum(value, decimals) { return C.fmtNumber(value, decimals == null ? 1 : decimals); }
  function inputNum(value, decimals) {
    if (value == null || value === '' || Number.isNaN(Number(value))) return '';
    return String(C.round(Number(value), decimals == null ? 2 : decimals));
  }
  function fmtTime(sec) { return C.formatDuration(sec || 0); }
  function iso(date) { return C.todayISO(date); }
  function currentWeekRange() { return C.periodRange('week', C.todayISO(), state.settings.weekStartsOn); }
  function bodyGoal() { return C.bodyGoalProgress(state); }
  function latestM() { return C.latestMeasurement(state.measurements); }
  function sortedWorkouts() { return state.workouts.slice().sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt))); }
  function workoutById(id) { return state.workouts.find((w) => w.id === id); }
  function exerciseById(id) { return state.exercises.find((e) => e.id === id); }
  function hasTrainingData() { return state.workouts.length > 0; }

  function deltaChip(delta, unit, decimals, inverse) {
    if (delta == null || Number.isNaN(delta)) return '<span class="delta delta--neutral">—</span>';
    const positive = delta > 0;
    const tone = Math.abs(delta) < 0.05 ? 'neutral' : (positive !== Boolean(inverse) ? 'up' : 'down');
    return '<span class="delta delta--' + tone + '">' + (positive ? '+' : '') + C.fmtNumber(delta, decimals == null ? 1 : decimals) + (unit ? ' ' + unit : '') + '</span>';
  }

  function toast(message, options) {
    const opts = options || {};
    const id = 'toast-' + (++toastCounter);
    const stack = $('#toast-stack');
    const el = document.createElement('div');
    el.className = 'toast' + (opts.tone ? ' toast--' + opts.tone : '');
    el.id = id;
    const iconName = opts.tone === 'error' ? 'alert' : opts.tone === 'info' ? 'info' : 'check-circle';
    el.innerHTML = '<span class="toast-icon">' + icon(iconName) + '</span><span class="toast-copy">' + esc(message) + '</span>' + (opts.action ? '<button type="button" class="toast-action" data-toast-action>' + esc(opts.action.label) + '</button>' : '') + '<button type="button" class="toast-close" aria-label="Cerrar aviso">' + icon('x') + '</button>';
    while (stack.children.length >= 3) stack.firstElementChild.remove();
    stack.appendChild(el);
    const close = () => {
      if (!el.isConnected) return;
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 220);
    };
    const timer = setTimeout(close, opts.duration || 4200);
    $('.toast-close', el).addEventListener('click', () => { clearTimeout(timer); close(); });
    if (opts.action) {
      $('[data-toast-action]', el).addEventListener('click', () => {
        clearTimeout(timer);
        close();
        opts.action.onClick();
      });
    }
    return close;
  }

  function setSaveStatus(status) {
    const el = $('#save-indicator');
    if (!el) return;
    el.classList.remove('is-saving', 'is-error', 'is-saved');
    el.classList.add('is-' + status);
    const text = $('.save-text', el);
    if (text) text.textContent = status === 'saving' ? 'Guardando' : status === 'error' ? 'Sin guardar' : 'Guardado';
  }

  function markSaving() {
    setSaveStatus('saving');
  }

  /* ------------------------------------------------------------------ *
   * Persistencia
   * ------------------------------------------------------------------ */

  function requestPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transacción cancelada'));
    });
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB no está disponible'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains('kv')) database.createObjectStore('kv');
        if (!database.objectStoreNames.contains('photos')) database.createObjectStore('photos');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('La base de datos está bloqueada en otra pestaña'));
    });
  }

  async function initDatabase() {
    try {
      db = await openDatabase();
      dbAvailable = true;
      try {
        if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
      } catch (_) { /* opcional */ }
    } catch (error) {
      dbAvailable = false;
      console.warn('SkibidiFitness: sin IndexedDB, se usa localStorage.', error);
    }
  }

  function readLocalState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function writeLocalState(snapshot) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
    } catch (error) {
      console.warn('No se pudo guardar en localStorage', error);
      if (!storageWarningShown) {
        storageWarningShown = true;
        toast('No se han podido guardar los datos en este navegador. Exporta una copia con frecuencia.', { tone: 'error', duration: 8000 });
      }
    }
  }

  async function loadStateFromStorage() {
    let stored = null;
    if (db) {
      try {
        const tx = db.transaction('kv', 'readonly');
        stored = await requestPromise(tx.objectStore('kv').get('state'));
        await txDone(tx);
      } catch (error) {
        console.warn('No se pudo leer IndexedDB', error);
      }
    }
    if (!stored) stored = readLocalState();
    return stored ? C.sanitizeState(stored) : null;
  }

  function scheduleSave(immediate) {
    markSaving();
    clearTimeout(saveTimer);
    clearTimeout(localWriteTimer);
    localWriteTimer = setTimeout(() => {
      if (!dbAvailable || !db) writeLocalState(state);
    }, 900);
    saveTimer = setTimeout(() => {
      persistState();
    }, immediate ? 0 : 260);
  }

  function persistState() {
    if (!state) return saveChain;
    const snapshot = JSON.parse(JSON.stringify(state));
    saveChain = saveChain.then(async () => {
      if (dbAvailable && db) {
        try {
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(snapshot, 'state');
          await txDone(tx);
          setSaveStatus('saved');
          return;
        } catch (error) {
          console.warn('Error al guardar en IndexedDB', error);
          dbAvailable = false;
        }
      }
      writeLocalState(snapshot);
      setSaveStatus('saved');
    }).catch((error) => {
      console.error('No se pudo guardar el estado', error);
      setSaveStatus('error');
    });
    return saveChain;
  }

  async function saveNow() {
    clearTimeout(saveTimer);
    markSaving();
    await persistState();
  }

  async function photoPut(id, record) {
    if (!dbAvailable || !db) throw new Error('El almacenamiento de fotos no está disponible en este navegador.');
    const clean = { display: record.display, thumb: record.thumb, mime: record.mime || 'image/jpeg' };
    const tx = db.transaction('photos', 'readwrite');
    tx.objectStore('photos').put(clean, id);
    await txDone(tx);
  }

  async function photoGet(id) {
    if (photoRecordCache.has(id)) return photoRecordCache.get(id);
    if (!dbAvailable || !db) return null;
    try {
      const tx = db.transaction('photos', 'readonly');
      const record = await requestPromise(tx.objectStore('photos').get(id));
      await txDone(tx);
      if (record) photoRecordCache.set(id, record);
      return record || null;
    } catch (_) { return null; }
  }

  async function photoDelete(id) {
    photoRecordCache.delete(id);
    revokePhotoUrls(id);
    if (!dbAvailable || !db) return;
    try {
      const tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos').delete(id);
      await txDone(tx);
    } catch (_) { /* la metadata ya se ha borrado */ }
  }

  function revokePhotoUrls(id) {
    const t = thumbUrls.get(id);
    if (t) URL.revokeObjectURL(t);
    const d = displayUrls.get(id);
    if (d) URL.revokeObjectURL(d);
    thumbUrls.delete(id);
    displayUrls.delete(id);
  }

  async function ensureThumbUrls() {
    if (!dbAvailable || !db) return;
    const missing = state.photos.filter((p) => !thumbUrls.has(p.id));
    await Promise.all(missing.map(async (photo) => {
      const record = await photoGet(photo.id);
      if (!record) return;
      const blob = record.thumb || record.display;
      if (blob) thumbUrls.set(photo.id, URL.createObjectURL(blob));
    }));
  }

  async function getDisplayUrl(photoId) {
    if (displayUrls.has(photoId)) return displayUrls.get(photoId);
    const record = await photoGet(photoId);
    if (!record) return null;
    const blob = record.display || record.thumb;
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    displayUrls.set(photoId, url);
    return url;
  }

  function thumbSrc(photo) {
    return thumbUrls.get(photo.id) || '';
  }

  /* ------------------------------------------------------------------ *
   * Formatos, archivos y procesos
   * ------------------------------------------------------------------ */

  async function loadScriptOnce(src, check) {
    if (check && check()) return;
    return new Promise((resolve, reject) => {
      const existing = $$('script[data-vendor]').find((s) => s.src.endsWith(src));
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('No se pudo cargar la librería.')));
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.dataset.vendor = 'true';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('No se pudo cargar la librería ' + src));
      document.head.appendChild(script);
    });
  }

  function isHeic(file) {
    const name = (file.name || '').toLowerCase();
    const type = (file.type || '').toLowerCase();
    return type.includes('heic') || type.includes('heif') || /\.(heic|heif)$/.test(name);
  }

  function isImageFile(file) {
    const type = (file.type || '').toLowerCase();
    const name = (file.name || '').toLowerCase();
    return type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp|tiff)$/.test(name);
  }

  function isPdfFile(file) {
    return (file.type || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('No se pudo leer el archivo'));
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl || '').split(',');
    if (parts.length < 2) return null;
    const meta = parts[0].match(/data:([^;]+);base64/i);
    const mime = meta ? meta[1] : 'application/octet-stream';
    const binary = atob(parts[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function decodeHeic(file) {
    showBusy('Preparando el HEIC…');
    try {
      await loadScriptOnce('assets/vendor/heic2any.min.js', () => Boolean(window.heic2any));
      if (!window.heic2any) throw new Error('La librería HEIC no ha cargado.');
      const output = await window.heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9, multiple: false });
      return Array.isArray(output) ? output[0] : output;
    } finally {
      hideBusy();
    }
  }

  function loadImageElement(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('No se pudo interpretar la imagen.'));
      };
      img.src = url;
    });
  }

  async function compressPhoto(file) {
    if (!isImageFile(file)) throw new Error('El archivo no es una imagen compatible.');
    if (file.size > 35 * 1024 * 1024) throw new Error('La imagen supera los 35 MB. Prueba con una versión más pequeña.');
    let source = file;
    let converted = false;
    if (isHeic(file)) {
      try {
        source = await decodeHeic(file);
        converted = true;
      } catch (error) {
        throw new Error('No se ha podido convertir el HEIC/HEIF. Prueba a exportarlo como JPG desde tu dispositivo. ' + error.message);
      }
    }
    let image;
    try {
      image = await loadImageElement(source);
    } catch (_) {
      throw new Error('El formato de imagen no es compatible con este navegador. Prueba con JPG, PNG o WebP.');
    }
    const maxSide = 1800;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const w = Math.max(1, Math.round(image.naturalWidth * scale));
    const h = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f4f1e7';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(image, 0, 0, w, h);
    const display = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    const thumbCanvas = document.createElement('canvas');
    const tScale = Math.min(1, 640 / Math.max(w, h));
    thumbCanvas.width = Math.max(1, Math.round(w * tScale));
    thumbCanvas.height = Math.max(1, Math.round(h * tScale));
    const tctx = thumbCanvas.getContext('2d');
    tctx.fillStyle = '#f4f1e7';
    tctx.fillRect(0, 0, thumbCanvas.width, thumbCanvas.height);
    tctx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
    const thumb = await new Promise((resolve) => thumbCanvas.toBlob(resolve, 'image/jpeg', 0.72));
    if (!display || !thumb) throw new Error('No se pudo procesar la imagen.');
    return { display, thumb, width: w, height: h, converted, originalMime: file.type || 'image/jpeg' };
  }

  async function extractPdfText(file) {
    showBusy('Leyendo el PDF…');
    try {
      await loadScriptOnce('assets/vendor/pdf.min.js', () => Boolean(window.pdfjsLib));
      if (!window.pdfjsLib) throw new Error('No se pudo cargar el lector de PDF.');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('assets/vendor/pdf.worker.min.js', window.location.href).href;
      const buffer = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: buffer, isEvalSupported: false }).promise;
      const lines = [];
      for (let p = 1; p <= pdf.numPages; p += 1) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const rows = new Map();
        content.items.forEach((item) => {
          if (!item.str) return;
          const y = Math.round((item.transform && item.transform[5]) || 0);
          if (!rows.has(y)) rows.set(y, []);
          rows.get(y).push({ x: item.transform[4], str: item.str });
        });
        Array.from(rows.entries()).sort((a, b) => b[0] - a[0]).forEach((entry) => {
          const line = entry[1].sort((a, b) => a.x - b.x).map((i) => i.str).join(' ').replace(/\s{2,}/g, ' ').trim();
          if (line) lines.push(line);
        });
        lines.push('\n');
      }
      return { text: lines.join('\n'), pages: pdf.numPages };
    } finally {
      hideBusy();
    }
  }

  function showBusy(message) {
    let el = $('#busy-overlay');
    if (!el) {
      el = document.createElement('div');
      el.id = 'busy-overlay';
      el.className = 'busy-overlay';
      el.innerHTML = '<div class="busy-card"><span class="spinner"></span><p></p></div>';
      document.body.appendChild(el);
    }
    $('p', el).textContent = message || 'Procesando…';
    el.classList.add('is-visible');
  }

  function hideBusy() {
    const el = $('#busy-overlay');
    if (el) el.classList.remove('is-visible');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  /* ------------------------------------------------------------------ *
   * Tema, instalación y navegación
   * ------------------------------------------------------------------ */

  function resolvedTheme() {
    const setting = state && state.settings.theme ? state.settings.theme : 'system';
    if (setting === 'light' || setting === 'dark') return setting;
    try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (_) { return 'light'; }
  }

  function applyTheme() {
    if (!state) return;
    const theme = resolvedTheme();
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0e100b' : '#14160f');
  }

  function parseHash() {
    const raw = (window.location.hash || '#/perfil').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean).map((p) => {
      try { return decodeURIComponent(p); } catch (_) { return p; }
    });
    const section = parts[0] || 'perfil';
    if (section === 'perfil') {
      return { section: 'perfil', sub: parts[1] || 'resumen', param: parts[2] || null, key: 'perfil' };
    }
    if (section === 'entrenamiento') {
      const sub = parts[1] || 'diario';
      return { section: 'entrenamiento', sub, param: parts[2] || null, key: 'entrenamiento' };
    }
    if (section === 'ajustes') return { section: 'ajustes', sub: parts[1] || 'general', param: parts[2] || null, key: 'ajustes' };
    return { section: 'perfil', sub: 'resumen', param: null, key: 'perfil' };
  }

  function resolveRouteMeta(route) {
    if (route.section === 'perfil') {
      if (route.sub === 'medidas') return routeMeta.medidas;
      if (route.sub === 'fotos') return routeMeta.fotos;
      if (route.sub === 'bascula') return routeMeta.bascula;
      if (route.sub === 'objetivos') return routeMeta.objetivos;
      return routeMeta.perfil;
    }
    if (route.section === 'ajustes') return routeMeta.ajustes;
    if (route.sub === 'historial') return routeMeta.historial;
    if (route.sub === 'ejercicios') {
      return route.param ? routeMeta.ejercicio : routeMeta.ejercicios;
    }
    if (route.sub === 'cardio') return routeMeta.cardio;
    if (route.sub === 'objetivos') return routeMeta['entrenamiento-objetivos'];
    if (route.sub === 'records') return routeMeta.records;
    if (route.sub === 'sesion') return routeMeta.sesion;
    return routeMeta.entrenamiento;
  }

  function updateShell() {
    const route = parseHash();
    $$('[data-nav]').forEach((link) => {
      const active = link.dataset.nav === route.key;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const meta = resolveRouteMeta(route);
    $('#context-kicker').textContent = meta.kicker;
    $('#context-title').textContent = meta.title;
    $('#avatar-initials').textContent = initials(state.profile.name);
    const btn = $('#avatar-btn');
    if (btn) btn.title = state.profile.name ? 'Perfil de ' + state.profile.name : 'Configurar perfil';
    renderSidebarFeature();
    renderInstallState();
    if (route.section === 'perfil') document.title = 'Perfil · ' + APP_NAME;
    else if (route.section === 'ajustes') document.title = 'Ajustes · ' + APP_NAME;
    else document.title = meta.title + ' · ' + APP_NAME;
  }

  function renderInstallState() {
    const btn = $('#install-btn');
    if (!btn) return;
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone;
    btn.hidden = Boolean(standalone);
  }

  function renderSidebarFeature() {
    const container = $('#sidebar-feature');
    if (!container) return;
    const goal = bodyGoal();
    if (goal && goal.progress != null) {
      const display = C.formatMetric(goal.metric, goal.currentValue, state.settings);
      const target = C.formatMetric(goal.metric, goal.targetValue, state.settings);
      container.innerHTML =
        '<p class="side-feature-eyebrow">' + icon('target') + ' Objetivo activo</p>' +
        '<p class="side-feature-title">' + esc(goal.metricLabel) + ' · ' + esc(target) + '</p>' +
        '<div class="side-feature-track"><span style="width:' + Math.round(goal.progress * 100) + '%"></span></div>' +
        '<div class="side-feature-meta"><span>' + Math.round(goal.progress * 100) + '%</span><span>Ahora ' + esc(display) + '</span></div>' +
        '<a href="#/perfil/objetivos">Ver objetivo ' + icon('arrow-right') + '</a>';
    } else if (hasTrainingData()) {
      const range = currentWeekRange();
      const summary = C.trainingSummary(state.workouts, range, 'done');
      container.innerHTML =
        '<p class="side-feature-eyebrow">' + icon('zap') + ' Esta semana</p>' +
        '<p class="side-feature-title">' + summary.sessions + ' ' + plural(summary.sessions, 'entreno') + ' · ' + summary.minutes + ' min</p>' +
        '<div class="side-feature-track"><span style="width:' + Math.min(100, (summary.sessions / 4) * 100) + '%"></span></div>' +
        '<div class="side-feature-meta"><span>' + (summary.sessions >= 4 ? 'Buen ritmo' : 'Sigue así') + '</span><span>' + summary.strengthSessions + ' fuerza · ' + summary.cardioSessions + ' cardio</span></div>' +
        '<a href="#/entrenamiento/objetivos">Poner un objetivo ' + icon('arrow-right') + '</a>';
    } else {
      container.innerHTML =
        '<p class="side-feature-eyebrow">' + icon('sparkles') + ' Empieza aquí</p>' +
        '<p class="side-feature-title">Un objetivo pequeño es suficiente para arrancar.</p>' +
        '<div class="side-feature-track"><span style="width:0%"></span></div>' +
        '<a href="#/perfil/objetivos">Definir objetivo ' + icon('arrow-right') + '</a>';
    }
  }

  function navigate(path) {
    const target = path.startsWith('#/') ? path : '#/' + String(path).replace(/^\/+/, '');
    if (window.location.hash === target) {
      renderRoute({ preserveScroll: false });
    } else {
      window.location.hash = target;
    }
  }

  async function renderRoute(options) {
    const opts = options || {};
    const token = ++renderToken;
    const view = $('#view');
    if (!view) return;
    const route = parseHash();
    updateShell();
    if (route.section === 'perfil' && route.sub === 'fotos') {
      showBusy('Cargando fotos…');
      await ensureThumbUrls();
      hideBusy();
    }
    if (token !== renderToken) return;
    const markup = renderView(route);
    if (token !== renderToken) return;
    view.innerHTML = markup;
    destroyCharts();
    if (!opts.preserveScroll) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
    initCharts();
    initPageEnhancements();
    updateShell();
    const heading = $('h1', view);
    if (heading) {
      heading.setAttribute('tabindex', '-1');
    }
    if (!opts.silentFocus && !opts.preserveScroll) {
      try { view.focus({ preventScroll: true }); } catch (_) { /* opcional */ }
    }
  }

  function refresh(options) {
    return renderRoute({ preserveScroll: true, silentFocus: true, ...(options || {}) });
  }

  function renderView(route) {
    if (!state.meta.onboarded && !state.measurements.length && !state.workouts.length) {
      // La bienvenida se abre como modal; el fondo sigue mostrando una vista útil.
    }
    if (route.section === 'perfil') {
      if (route.sub === 'medidas') return viewMeasurements();
      if (route.sub === 'fotos') return viewPhotos();
      if (route.sub === 'bascula') return viewScale();
      if (route.sub === 'objetivos') return viewBodyGoals();
      return viewProfile();
    }
    if (route.section === 'ajustes') return viewSettings();
    if (route.sub === 'historial') return viewTrainingHistory();
    if (route.sub === 'ejercicios') return route.param ? viewExerciseDetail(route.param) : viewStrength();
    if (route.sub === 'cardio') return viewCardio();
    if (route.sub === 'objetivos') return viewTrainingGoals();
    if (route.sub === 'records') return viewRecords();
    if (route.sub === 'sesion') return viewSession(route.param);
    return viewTraining();
  }

  /* ------------------------------------------------------------------ *
   * Componentes comunes
   * ------------------------------------------------------------------ */

  function pageHead(options) {
    return '<header class="page-head reveal">' +
      '<div class="page-head-copy">' +
      (options.kicker ? '<p class="page-kicker">' + options.kicker + '</p>' : '') +
      '<h1>' + options.title + '</h1>' +
      (options.subtitle ? '<p class="page-subtitle">' + options.subtitle + '</p>' : '') +
      '</div>' +
      (options.actions ? '<div class="page-actions">' + options.actions + '</div>' : '') +
      '</header>';
  }

  function profileSubnav(active) {
    const links = [
      { key: 'resumen', label: 'Resumen', href: '#/perfil' },
      { key: 'medidas', label: 'Medidas', href: '#/perfil/medidas' },
      { key: 'fotos', label: 'Fotos', href: '#/perfil/fotos' },
      { key: 'bascula', label: 'Báscula', href: '#/perfil/bascula' },
      { key: 'objetivos', label: 'Objetivos', href: '#/perfil/objetivos' }
    ];
    return '<nav class="subnav reveal" aria-label="Secciones del perfil">' + links.map((l) =>
      '<a class="subnav-link' + (active === l.key ? ' is-active' : '') + '" href="' + l.href + '"' + (active === l.key ? ' aria-current="page"' : '') + '>' + l.label + '</a>'
    ).join('') + '</nav>';
  }

  function trainingSubnav(active) {
    const links = [
      { key: 'diario', label: 'Diario', href: '#/entrenamiento' },
      { key: 'historial', label: 'Historial', href: '#/entrenamiento/historial' },
      { key: 'ejercicios', label: 'Fuerza', href: '#/entrenamiento/ejercicios' },
      { key: 'cardio', label: 'Cardio', href: '#/entrenamiento/cardio' },
      { key: 'objetivos', label: 'Objetivos', href: '#/entrenamiento/objetivos' },
      { key: 'records', label: 'Récords', href: '#/entrenamiento/records' }
    ];
    return '<nav class="subnav reveal" aria-label="Secciones de entrenamiento">' + links.map((l) =>
      '<a class="subnav-link' + (active === l.key ? ' is-active' : '') + '" href="' + l.href + '"' + (active === l.key ? ' aria-current="page"' : '') + '>' + l.label + '</a>'
    ).join('') + '</nav>';
  }

  function segmented(options, active, attribute, extraClass) {
    return '<div class="segmented ' + (extraClass || '') + '" role="group" aria-label="' + attrc(options.aria || 'Opciones') + '">' +
      options.items.map((item) => '<button type="button" class="segment' + (item.value === active ? ' is-active' : '') + '" ' + attribute + '="' + attrc(item.value) + '" aria-pressed="' + (item.value === active ? 'true' : 'false') + '">' + esc(item.label) + '</button>').join('') +
      '</div>';
  }

  function metricTabs(active, action, options) {
    const labels = { weight: 'Peso', fat: 'Grasa', muscle: 'Músculo', waist: 'Cintura' };
    return '<div class="metric-tabs" role="tablist" aria-label="Métrica">' + (options || ['weight', 'fat', 'muscle', 'waist']).map((key) =>
      '<button type="button" role="tab" aria-selected="' + (active === key ? 'true' : 'false') + '" class="metric-tab metric-tab--' + key + (active === key ? ' is-active' : '') + '" ' + action + '="' + key + '"><span class="metric-dot"></span>' + labels[key] + '</button>'
    ).join('') + '</div>';
  }

  function emptyState(options) {
    return '<div class="empty-state ' + (options.compact ? 'empty-state--compact' : '') + '">' +
      '<span class="empty-icon">' + icon(options.icon || 'sparkles') + '</span>' +
      '<h3>' + options.title + '</h3>' +
      '<p>' + options.text + '</p>' +
      (options.action || '') +
      '</div>';
  }

  function sourceBadge(source) {
    if (source === 'scale') return '<span class="source-badge source-badge--scale">' + icon('scale') + 'Báscula</span>';
    if (source === 'import') return '<span class="source-badge source-badge--import">' + icon('download') + 'Importado</span>';
    return '<span class="source-badge">' + icon('edit') + 'Manual</span>';
  }

  function typeBadge(type) {
    const map = {
      strength: { label: 'Fuerza', iconName: 'dumbbell' },
      cardio: { label: 'Cardio', iconName: 'run' },
      mobility: { label: 'Movilidad', iconName: 'heart' },
      custom: { label: 'Personalizado', iconName: 'sparkles' }
    };
    const t = map[type] || map.custom;
    return '<span class="type-badge type-badge--' + esc(type) + '">' + icon(t.iconName) + t.label + '</span>';
  }

  function statusBadge(status) {
    return status === 'planned'
      ? '<span class="status-badge status-badge--planned"><span></span>Planificado</span>'
      : '<span class="status-badge status-badge--done"><span></span>Hecho</span>';
  }

  function activityIcon(group) {
    if (group === 'Correr' || group === 'Caminar') return 'run';
    if (group === 'Bici') return 'bike';
    if (group === 'Natación') return 'swim';
    if (group === 'Remo') return 'route';
    return 'activity';
  }

  function metricCard(label, value, unit, detail, iconName, tone) {
    return '<div class="metric-card ' + (tone ? 'metric-card--' + tone : '') + '">' +
      '<div class="metric-card-top"><span>' + label + '</span>' + (iconName ? icon(iconName) : '') + '</div>' +
      '<div class="metric-card-value">' + value + (unit ? '<small>' + unit + '</small>' : '') + '</div>' +
      (detail ? '<div class="metric-card-detail">' + detail + '</div>' : '') +
      '</div>';
  }

  function progressBar(percent, tone) {
    return '<div class="progress-track ' + (tone ? 'progress-track--' + tone : '') + '"><span style="width:' + C.clamp(percent * 100, 0, 100).toFixed(1) + '%"></span></div>';
  }

  function ring(percent, options) {
    const opts = options || {};
    const size = opts.size || 156;
    const stroke = opts.stroke || 11;
    const r = (size - stroke) / 2;
    const dash = 2 * Math.PI * r;
    const p = C.clamp(Number(percent) || 0, 0, 1);
    const color = opts.color || 'var(--lime)';
    return '<div class="ring ' + (opts.className || '') + '" style="--ring-size:' + size + 'px">' +
      '<svg viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="' + Math.round(p * 100) + ' por ciento">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="currentColor" stroke-width="' + stroke + '" class="ring-track"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + dash + '" stroke-dashoffset="' + (dash * (1 - p)) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')" class="ring-value"/>' +
      '</svg>' +
      '<div class="ring-label"><strong>' + Math.round(p * 100) + '<small>%</small></strong>' + (opts.label ? '<span>' + opts.label + '</span>' : '') + '</div>' +
      '</div>';
  }

  function progressRingSmall(percent, className) {
    const p = C.clamp(percent, 0, 1);
    const dash = 2 * Math.PI * 16;
    return '<svg class="mini-ring ' + (className || '') + '" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" stroke-width="4" class="ring-track"/><circle cx="20" cy="20" r="16" fill="none" stroke="var(--lime)" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + dash + '" stroke-dashoffset="' + (dash * (1 - p)) + '" transform="rotate(-90 20 20)"/></svg>';
  }

  function datePill(date, muted) {
    const d = C.parseISODate(date);
    if (!d) return '';
    return '<span class="date-pill' + (muted ? ' date-pill--muted' : '') + '"><strong>' + d.getDate() + '</strong><span>' + C.weekdayShort(date).toUpperCase().slice(0, 3) + '</span></span>';
  }

  function statusLine(source) {
    return '<div class="local-note">' + icon('lock') + '<span>Guardado solo en este dispositivo</span></div>';
  }

  function profileCompletion() {
    const checks = [state.profile.name, state.profile.heightCm, state.profile.birthDate, state.measurements.length, state.bodyGoal];
    return checks.filter(Boolean).length / checks.length;
  }

  function goalStatusClass(goal) {
    if (!goal) return 'neutral';
    if (goal.status === 'achieved' || goal.status === 'ahead') return 'good';
    if (goal.status === 'behind' || goal.status === 'expired') return 'warn';
    return 'neutral';
  }

  /* ------------------------------------------------------------------ *
   * Gráficas SVG responsivas
   * ------------------------------------------------------------------ */

  function destroyCharts() {
    chartObservers.forEach((observer) => { try { observer.disconnect(); } catch (_) { /* noop */ } });
    chartObservers = [];
  }

  function registerChart(container, draw) {
    draw();
    let lastWidth = container.clientWidth;
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => {
        const width = container.clientWidth;
        if (Math.abs(width - lastWidth) > 4) {
          lastWidth = width;
          draw();
        }
      });
      observer.observe(container);
      chartObservers.push(observer);
    }
  }

  function chartSvg(config) {
    const width = Math.max(260, Math.round(config.width || 700));
    const height = config.height || 250;
    const mobile = width < 430;
    const m = { top: 18, right: mobile ? 12 : 22, bottom: 32, left: mobile ? 42 : 52 };
    const innerW = width - m.left - m.right;
    const innerH = height - m.top - m.bottom;
    const points = (config.points || []).filter((p) => p && p.date && Number.isFinite(Number(p.value))).slice().sort((a, b) => a.date.localeCompare(b.date));
    const gradientId = 'chart-grad-' + Math.random().toString(36).slice(2, 8);
    if (!points.length) {
      return '<div class="chart-empty">' + icon('chart') + '<p>Sin datos todavía</p><span>' + (config.emptyText || 'Añade una medición para ver la evolución.') + '</span></div>';
    }
    const values = points.map((p) => Number(p.value));
    const goalValue = config.goalValue != null ? Number(config.goalValue) : null;
    let minValue = Math.min(...values, goalValue != null ? goalValue : Infinity);
    let maxValue = Math.max(...values, goalValue != null ? goalValue : -Infinity);
    if (maxValue === minValue) {
      maxValue += Math.max(1, Math.abs(maxValue) * 0.1);
      minValue -= Math.max(1, Math.abs(minValue) * 0.1);
    }
    const padding = (maxValue - minValue) * 0.14;
    minValue -= padding;
    maxValue += padding;
    if (config.zeroFloor && minValue > 0) minValue = 0;
    const dateTimes = points.map((p) => C.parseISODate(p.date).getTime());
    let minT = Math.min(...dateTimes);
    let maxT = Math.max(...dateTimes);
    if (minT === maxT) { minT -= C.DAY_MS * 3; maxT += C.DAY_MS * 3; }
    const x = (time) => m.left + ((time - minT) / (maxT - minT)) * innerW;
    const y = (value) => m.top + innerH - ((value - minValue) / (maxValue - minValue)) * innerH;
    const fmtValue = config.formatValue || ((v) => C.fmtNumber(v, 1));
    const yTicks = 4;
    let tickMarkup = '';
    for (let i = 0; i <= yTicks; i += 1) {
      const value = minValue + ((maxValue - minValue) / yTicks) * i;
      const yy = y(value);
      tickMarkup += '<line x1="' + m.left + '" x2="' + (width - m.right) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '" class="chart-grid"/>';
      tickMarkup += '<text x="' + (m.left - 10) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end" class="chart-axis-label">' + esc(fmtValue(value, true)) + '</text>';
    }
    const labelCount = mobile ? 3 : 5;
    const tickIndexes = [];
    for (let i = 0; i < labelCount; i += 1) {
      const idx = Math.round((points.length - 1) * (i / (labelCount - 1)));
      if (!tickIndexes.includes(idx)) tickIndexes.push(idx);
    }
    let xMarkup = '';
    tickIndexes.forEach((idx) => {
      const p = points[idx];
      const d = C.parseISODate(p.date);
      const label = mobile ? String(d.getDate()) + '/' + (d.getMonth() + 1) : C.formatDate(p.date, 'short', false).replace(/ de /, ' ');
      xMarkup += '<text x="' + x(dateTimes[idx]).toFixed(1) + '" y="' + (height - 10) + '" text-anchor="middle" class="chart-axis-label">' + esc(label) + '</text>';
    });
    const coords = points.map((p, i) => ({ x: x(dateTimes[i]), y: y(Number(p.value)), point: p }));
    let path = '';
    if (coords.length === 1) {
      path = 'M ' + coords[0].x + ' ' + coords[0].y;
    } else {
      path = 'M ' + coords[0].x.toFixed(1) + ' ' + coords[0].y.toFixed(1);
      for (let i = 1; i < coords.length; i += 1) {
        const prev = coords[i - 1];
        const cur = coords[i];
        const midX = (prev.x + cur.x) / 2;
        path += ' C ' + midX.toFixed(1) + ' ' + prev.y.toFixed(1) + ', ' + midX.toFixed(1) + ' ' + cur.y.toFixed(1) + ', ' + cur.x.toFixed(1) + ' ' + cur.y.toFixed(1);
      }
    }
    const areaPath = path + ' L ' + coords[coords.length - 1].x.toFixed(1) + ' ' + (m.top + innerH) + ' L ' + coords[0].x.toFixed(1) + ' ' + (m.top + innerH) + ' Z';
    let goalMarkup = '';
    if (goalValue != null && Number.isFinite(goalValue)) {
      const gy = y(goalValue);
      goalMarkup = '<line x1="' + m.left + '" x2="' + (width - m.right) + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '" class="chart-goal-line"/>' +
        '<g transform="translate(' + (m.left + 8) + ',' + Math.max(m.top + 4, gy - 7).toFixed(1) + ')"><rect width="' + (config.goalLabelWidth || 108) + '" height="17" rx="8.5" class="chart-goal-label-bg"/><text x="8" y="12" class="chart-goal-label">' + esc(config.goalLabel || 'Objetivo') + '</text></g>';
    }
    const dotMarkup = coords.map((c) => {
      const show = coords.length <= 26 || c === coords[coords.length - 1];
      return show ? '<circle cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="' + (c === coords[coords.length - 1] ? 4.6 : 2.6) + '" fill="' + (config.color || 'var(--lime)') + '" class="chart-dot"><title>' + esc(C.formatDate(c.point.date, 'long')) + ': ' + esc(config.tooltipValue ? config.tooltipValue(c.point.value) : fmtValue(c.point.value)) + '</title></circle>' : '';
    }).join('');
    const last = coords[coords.length - 1];
    const label = config.ariaLabel || 'Gráfica de evolución';
    return '<svg class="chart-svg" viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '" role="img" aria-label="' + attrc(label) + '">' +
      '<defs><linearGradient id="' + gradientId + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + (config.color || 'var(--lime)') + '" stop-opacity="0.28"/><stop offset="100%" stop-color="' + (config.color || 'var(--lime)') + '" stop-opacity="0"/></linearGradient></defs>' +
      tickMarkup + xMarkup + goalMarkup +
      '<path d="' + areaPath + '" fill="url(#' + gradientId + ')"/>' +
      '<path d="' + path + '" fill="none" stroke="' + (config.color || 'var(--lime)') + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      dotMarkup +
      '<line x1="' + last.x.toFixed(1) + '" x2="' + last.x.toFixed(1) + '" y1="' + (m.top + 6) + '" y2="' + (m.top + innerH) + '" class="chart-cursor"/>' +
      '</svg>';
  }

  function drawChart(selector, config) {
    const container = $(selector);
    if (!container) return;
    registerChart(container, () => {
      container.innerHTML = chartSvg({ ...config, width: container.clientWidth || 700 });
    });
  }

  function initCharts() {
    // Cada vista añade sus contenedores y llama a drawChart desde initPageEnhancements.
  }

  function initPageEnhancements() {
    const route = parseHash();
    if (route.section === 'perfil' && route.sub === 'resumen') drawProfileChart();
    if (route.section === 'perfil' && route.sub === 'medidas') drawProfileChart();
    if (route.section === 'perfil' && route.sub === 'fotos') hydratePhotoGrid();
    if (route.section === 'perfil' && route.sub === 'bascula') initScaleDropzone();
    if (route.section === 'entrenamiento') {
      if (route.sub === 'ejercicios' && route.param) drawExerciseChart();
      if (route.sub === 'ejercicios' && !route.param) initStrengthFilters();
      if (route.sub === 'cardio') drawCardioChart();
      if (route.sub === 'sesion') initSessionEnhancements();
      if (route.sub === 'historial') maybeRenderHistoryCalendar();
    }
    if (route.section === 'ajustes') initSettingsEnhancements();
  }

  function maybeRenderHistoryCalendar() { /* ampliación progresiva: el historial usa navegación por periodo */ }

  function drawProfileChart() {
    const chartEl = $('#profile-chart');
    if (!chartEl) return;
    const metric = ui.profileMetric;
    const daysMap = { '1m': 30, '3m': 90, '6m': 180, '1a': 365, all: null };
    const days = daysMap[ui.profileRange];
    let measurements = C.sortedMeasurements(state.measurements).filter((m) => C.measurementValue(m, metric) != null);
    if (days && measurements.length) {
      const cutoff = C.addDays(C.todayISO(), -days);
      measurements = measurements.filter((m) => m.date >= cutoff);
    }
    const points = measurements.map((m) => ({ date: m.date, value: C.measurementValue(m, metric) }));
    const info = C.metricInfo(metric);
    const goal = state.bodyGoal && state.bodyGoal.metric === metric ? C.bodyGoalProgress(state) : null;
    const unit = info.unit === 'weight' ? wUnit() : info.unit === 'length' ? hUnit() : info.unit === '%' ? '%' : '';
    const formatValue = (value, axis) => {
      if (info.unit === 'weight') return axis ? C.fmtNumber(C.kgToUnit(value, wUnit()), 0) : fmtW(value);
      if (info.unit === 'length') return axis ? C.fmtNumber(C.cmToUnit(value, hUnit()), 0) : fmtH(value);
      return C.fmtNumber(value, axis ? 0 : 1) + (unit === '%' ? '%' : unit ? ' ' + unit : '');
    };
    const config = {
      points,
      goalValue: goal ? goal.targetValue : null,
      goalLabel: goal ? 'Objetivo ' + formatValue(goal.targetValue) : '',
      color: metric === 'fat' ? 'var(--orange)' : metric === 'muscle' ? 'var(--teal)' : metric === 'waist' ? 'var(--violet)' : 'var(--ink)',
      formatValue,
      height: window.innerWidth < 480 ? 220 : 270,
      ariaLabel: 'Evolución de ' + info.label,
      emptyText: 'Añade tu primera medición para empezar a ver la tendencia.',
      tooltipValue: (value) => formatValue(value)
    };
    registerChart(chartEl, () => {
      chartEl.innerHTML = chartSvg({ ...config, width: chartEl.clientWidth || 700 });
    });
    const latest = points.length ? points[points.length - 1] : null;
    const first = points.length ? points[0] : null;
    const delta = latest && first ? latest.value - first.value : null;
    const summaryEl = $('#chart-summary');
    if (summaryEl) {
      const change = delta == null ? '—' : (delta > 0 ? '+' : '−') + formatValue(Math.abs(delta));
      summaryEl.innerHTML =
        '<div><span>Ahora</span><strong>' + (latest ? formatValue(latest.value) : '—') + '</strong></div>' +
        '<div><span>Cambio</span><strong class="' + (delta == null ? '' : delta > 0 ? 'text-up' : 'text-down') + '">' + change + '</strong></div>' +
        '<div><span>' + (goal ? 'Meta' : 'Periodo') + '</span><strong>' + (goal ? formatValue(goal.targetValue) : esc(ui.profileRange === 'all' ? 'Todo' : 'Últimos ' + ui.profileRange)) + '</strong></div>';
    }
  }

  /* ------------------------------------------------------------------ *
   * Perfil · resumen
   * ------------------------------------------------------------------ */

  function metricUnitText(metric) {
    const info = C.metricInfo(metric);
    if (info.unit === 'weight') return wUnit();
    if (info.unit === 'length') return hUnit();
    if (info.unit === '%') return '%';
    return '';
  }

  function metricRawDisplay(metric, value, decimals) {
    if (value == null) return '—';
    const info = C.metricInfo(metric);
    if (info.unit === 'weight') return C.fmtNumber(C.kgToUnit(value, wUnit()), decimals == null ? 1 : decimals);
    if (info.unit === 'length') return C.fmtNumber(C.cmToUnit(value, hUnit()), decimals == null ? 1 : decimals);
    return C.fmtNumber(value, decimals == null ? 1 : decimals);
  }

  function metricUnitLabel(metric) {
    const info = C.metricInfo(metric);
    if (info.unit === 'weight') return C.weightUnitLabel(wUnit());
    if (info.unit === 'length') return C.lengthUnitLabel(hUnit());
    return info.unit === '%' ? '%' : info.unit;
  }

  function metricDeltaChip(metric, days, extraClass) {
    const delta = C.measurementDelta(state.measurements, metric, days || 30);
    if (!delta) {
      return '<span class="delta delta--neutral ' + (extraClass || '') + '">' + icon('clock') + 'Sin comparativa</span>';
    }
    const change = C.measurementValue(latestM(), metric) - delta.previous;
    const lower = change < 0;
    let tone = 'neutral';
    if (Math.abs(change) > 0.04) {
      if (metric === 'muscle') tone = change > 0 ? 'good' : 'warn';
      else if (metric === 'fat' || metric === 'waist' || metric === 'weight') tone = change < 0 ? 'good' : 'neutral';
    }
    return '<span class="delta delta--' + tone + ' ' + (extraClass || '') + '">' + icon(lower ? 'trend-down' : 'trend-up') + (change > 0 ? '+' : '−') + metricRawDisplay(metric, Math.abs(change)) + ' ' + metricUnitLabel(metric) + ' <small>en ' + (days || 30) + ' d</small></span>';
  }

  function bodyGoalSummaryHTML(goal) {
    if (!goal) {
      return '<article class="goal-overview goal-overview--empty reveal">' +
        '<div class="goal-empty-top"><span class="goal-icon">' + icon('target') + '</span><span class="mini-label">SIN OBJETIVO ACTIVO</span></div>' +
        '<h2>Ponle una meta<br>a tu progreso.</h2>' +
        '<p>Define cuánto quieres cambiar y para cuándo. Verás si vas a tiempo, sin prisas imposibles.</p>' +
        '<button class="btn btn--lime btn--full" type="button" data-action="open-goal">' + icon('plus') + 'Crear mi objetivo</button>' +
        '</article>';
    }
    const info = C.metricInfo(goal.metric);
    const current = metricRawDisplay(goal.metric, goal.currentValue);
    const target = metricRawDisplay(goal.metric, goal.targetValue);
    const unit = metricUnitLabel(goal.metric);
    const daysLeft = goal.daysLeft;
    return '<article class="goal-overview reveal">' +
      '<div class="goal-overview-head"><span class="mini-label">OBJETIVO ACTIVO</span><span class="goal-status goal-status--' + goalStatusClass(goal) + '">' + esc(goal.statusLabel) + '</span></div>' +
      '<div class="goal-overview-main">' +
      ring(goal.progress || 0, { size: 144, stroke: 10, label: 'completado' }) +
      '<div class="goal-overview-copy">' +
      '<span class="goal-metric">' + esc(goal.metricLabel) + '</span>' +
      '<h2>' + esc(current) + ' <small>' + esc(unit) + '</small></h2>' +
      '<p>Meta: <strong>' + esc(target) + ' ' + esc(unit) + '</strong> · ' + C.formatDateShort(goal.targetDate) + '</p>' +
      '</div></div>' +
      '<div class="goal-overview-stats">' +
      '<div><span>Te quedan</span><strong>' + (goal.remaining == null ? '—' : metricRawDisplay(goal.metric, goal.remaining) + ' ' + unit) + '</strong></div>' +
      '<div><span>' + (daysLeft >= 0 ? 'Días restantes' : 'Días de retraso') + '</span><strong>' + Math.abs(daysLeft || 0) + '</strong></div>' +
      '<div><span>Ritmo semanal</span><strong>' + (goal.requiredPerWeek == null ? '—' : (goal.direction === 'lose' ? '−' : goal.direction === 'gain' ? '+' : '') + metricRawDisplay(goal.metric, Math.abs(goal.requiredPerWeek)) + ' ' + unit) + '</strong></div>' +
      '</div>' +
      '<div class="goal-overview-foot"><span>' + (goal.projectedDate ? 'Proyección: ' + C.formatDateShort(goal.projectedDate) : 'Añade más mediciones para proyectar') + '</span><button type="button" class="text-link" data-action="open-goal">Ajustar ' + icon('arrow-right') + '</button></div>' +
      '</article>';
  }

  function setupBanner() {
    const missing = [];
    if (!state.profile.name) missing.push('tu nombre');
    if (!state.profile.heightCm) missing.push('tu altura');
    if (!state.profile.birthDate) missing.push('tu fecha de nacimiento');
    if (!state.measurements.length) missing.push('tu primera medida');
    if (!state.bodyGoal) missing.push('un objetivo');
    if (!missing.length) return '';
    return '<div class="setup-banner reveal"><span class="setup-icon">' + icon('sparkles') + '</span><div class="setup-copy"><strong>Tu panel está casi listo</strong><p>Completa ' + esc(missing.slice(0, 2).join(' y ')) + (missing.length > 2 ? ' y algo más' : '') + ' para aprovechar todo el seguimiento.</p></div><button type="button" class="btn btn--small btn--secondary" data-action="open-profile">Completar perfil ' + icon('arrow-right') + '</button></div>';
  }

  function viewProfile() {
    const latest = latestM();
    const previous = latest ? C.previousMeasurement(state.measurements, latest) : null;
    const goal = bodyGoal();
    const bmi = latest ? (latest.bmi || C.calculateBMI(latest.weightKg, state.profile.heightCm)) : null;
    const bmiCat = C.bmiCategory(bmi);
    const analysis = latest ? C.analyzeMeasurement({ state, measurement: latest, previous }) : null;
    const week = currentWeekRange();
    const weekSummary = C.trainingSummary(state.workouts, week, 'done');
    const recentMeasurements = C.sortedMeasurements(state.measurements).slice(-4).reverse();
    const name = firstName(state.profile.name);
    const todayText = C.formatDate(C.todayISO(), 'long');
    const hasAny = latest || state.workouts.length;
    return pageHead({
      kicker: 'PERFIL · ' + todayText.toUpperCase(),
      title: name ? 'Hola, ' + esc(name) + '.<br><span class="title-soft">Esto es tu progreso.</span>' : 'Tu progreso,<br><span class="title-soft">en serio.</span>',
      subtitle: latest ? 'Una foto honesta de dónde estás y hacia dónde vas. Sin ruido, sin juicios.' : 'Empieza registrando una medida. La constancia vale más que la perfección.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-measurement">' + icon('plus') + 'Añadir medida</button>' +
        '<a class="btn btn--ghost btn--desktop" href="#/perfil/bascula">' + icon('scale') + 'Subir báscula</a>'
    }) + profileSubnav('resumen') + setupBanner() +
      '<div class="overview-grid reveal">' +
      '<article class="profile-hero">' +
      '<div class="profile-hero-top"><span class="mini-label">COMPOSICIÓN ACTUAL</span>' + (latest ? '<span class="hero-date">' + icon('calendar') + C.formatDateShort(latest.date) + '</span>' : '<span class="hero-date">Primera medida pendiente</span>') + '</div>' +
      '<div class="profile-weight-row">' +
      '<div class="profile-weight"><strong>' + (latest && latest.weightKg != null ? metricRawDisplay('weight', latest.weightKg) : '—') + '</strong><span>' + (latest && latest.weightKg != null ? metricUnitLabel('weight') : 'Añade tu peso') + '</span></div>' +
      (latest ? metricDeltaChip('weight', 30) : '') +
      '</div>' +
      '<p class="profile-hero-caption">' + (latest ? (previous ? 'Última medición frente a la anterior del ' + C.formatDateShort(previous.date) + '.' : 'Tu punto de partida. A partir de aquí, todo es progreso.') : 'Con una báscula o una cinta métrica basta para empezar.') + '</p>' +
      '<div class="hero-composition">' +
      '<div><span>Grasa</span><strong>' + (latest && latest.bodyFatPct != null ? C.fmtNumber(latest.bodyFatPct, 1) + '<small>%</small>' : '—') + '</strong>' + (latest ? metricDeltaChip('fat', 30, 'delta--sm') : '') + '</div>' +
      '<div><span>Músculo</span><strong>' + (latest && latest.muscleMassKg != null ? metricRawDisplay('muscle', latest.muscleMassKg) + '<small>' + metricUnitLabel('muscle') + '</small>' : '—') + '</strong>' + (latest ? metricDeltaChip('muscle', 30, 'delta--sm') : '') + '</div>' +
      '<div><span>Cintura</span><strong>' + (latest && latest.waistCm != null ? metricRawDisplay('waist', latest.waistCm) + '<small>' + metricUnitLabel('waist') + '</small>' : '—') + '</strong>' + (latest ? metricDeltaChip('waist', 30, 'delta--sm') : '') + '</div>' +
      '</div>' +
      '<div class="profile-hero-foot"><a class="hero-link" href="#/perfil/medidas">Ver todas las medidas ' + icon('arrow-right') + '</a><span class="hero-stamp">' + icon('dumbbell') + 'SF · ' + new Date().getFullYear() + '</span></div>' +
      '<span class="profile-hero-watermark" aria-hidden="true">' + icon('dumbbell') + '</span>' +
      '</article>' +
      bodyGoalSummaryHTML(goal) +
      '</div>' +

      '<article class="card chart-card reveal">' +
      '<div class="card-head card-head--chart"><div><span class="mini-label">EVOLUCIÓN</span><h2>Tu cuerpo, con perspectiva</h2></div>' +
      '<a class="text-link" href="#/perfil/medidas">Todas las medidas ' + icon('arrow-right') + '</a></div>' +
      '<div class="chart-toolbar">' +
      metricTabs(ui.profileMetric, 'data-metric') +
      '<div class="segmented segmented--compact" role="group" aria-label="Periodo de la gráfica">' +
      [['1m', '1M'], ['3m', '3M'], ['6m', '6M'], ['1a', '1A'], ['all', 'Todo']].map(([key, label]) => '<button type="button" class="segment' + (ui.profileRange === key ? ' is-active' : '') + '" data-chart-range="' + key + '" aria-pressed="' + (ui.profileRange === key ? 'true' : 'false') + '">' + label + '</button>').join('') +
      '</div></div>' +
      '<div class="chart-stage" id="profile-chart"></div>' +
      '<div class="chart-summary" id="chart-summary"></div>' +
      '<p class="chart-note">' + icon('info') + ' La línea verde discontinua marca tu objetivo. Las básculas de bioimpedancia pueden variar con la hidratación: mira la tendencia, no un único día.</p>' +
      '</article>' +

      '<div class="dashboard-row reveal">' +
      '<article class="card personal-card">' +
      '<div class="card-head"><div><span class="mini-label">FICHA PERSONAL</span><h2>Tus datos base</h2></div><button class="icon-btn" type="button" data-action="open-profile" aria-label="Editar datos personales">' + icon('edit') + '</button></div>' +
      '<div class="personal-facts">' +
      '<div class="personal-fact personal-fact--wide"><span>Altura</span><strong>' + (state.profile.heightCm ? fmtH(state.profile.heightCm) : 'Sin definir') + '</strong></div>' +
      '<div class="personal-fact"><span>Edad</span><strong>' + (ageFromBirth(state.profile.birthDate) ? ageFromBirth(state.profile.birthDate) + ' años' : '—') + '</strong></div>' +
      '<div class="personal-fact"><span>IMC</span><strong>' + (bmi ? fmtNum(bmi, 1) : '—') + '</strong><small class="tone-' + bmiCat.tone + '">' + esc(bmiCat.label) + '</small></div>' +
      '<div class="personal-fact"><span>Nivel de actividad</span><strong class="capitalize">' + esc(state.profile.activityLevel || '—') + '</strong></div>' +
      (latest && latest.bmrKcal ? '<div class="personal-fact"><span>TMB de báscula</span><strong>' + C.fmtNumber(latest.bmrKcal, 0) + ' kcal</strong></div>' : '') +
      '</div>' +
      '<div class="bmi-scale" aria-hidden="true"><span class="bmi-marker" style="left:' + (bmi ? C.clamp(((bmi - 15) / 20) * 100, 0, 100) : 0) + '%"></span></div>' +
      '<div class="bmi-legend"><span>15</span><span>18,5</span><span>25</span><span>30</span><span>35</span></div>' +
      '<p class="card-note">El IMC es una referencia poblacional, no una valoración médica individual.</p>' +
      '</article>' +

      '<article class="card insight-card">' +
      '<div class="card-head"><div><span class="mini-label">LECTURA OBJETIVA</span><h2>Lo que dicen tus datos</h2></div><span class="ai-dot" title="Análisis automático local">' + icon('sparkles') + '</span></div>' +
      (analysis && analysis.items.length ? '<div class="insight-list">' + analysis.items.slice(0, 4).map((item) =>
        '<div class="insight-item insight-item--' + esc(item.tone) + '"><span class="insight-bullet"></span><div><span>' + esc(item.label) + '</span><strong>' + esc(item.value) + '</strong><small>' + esc(item.detail) + '</small></div></div>'
      ).join('') + '</div>' : '<p class="muted">Añade una medición para recibir una lectura objetiva de tu evolución.</p>') +
      '<p class="card-note">' + icon('shield') + ' Análisis calculado en tu dispositivo. No sustituye una valoración sanitaria.</p>' +
      '</article>' +

      '<article class="card links-card">' +
      '<div class="card-head"><div><span class="mini-label">ATAJOS</span><h2>Sigue explorando</h2></div></div>' +
      '<div class="quick-links">' +
      '<a href="#/perfil/fotos"><span class="quick-icon">' + icon('camera') + '</span><div><strong>Fotos de progreso</strong><small>' + (state.photos.length ? state.photos.length + ' ' + plural(state.photos.length, 'foto') : 'El cambio que no ve la báscula') + '</small></div>' + icon('chevron-right') + '</a>' +
      '<a href="#/perfil/bascula"><span class="quick-icon quick-icon--orange">' + icon('scale') + '</span><div><strong>Importar báscula</strong><small>Autorrellena desde un PDF</small></div>' + icon('chevron-right') + '</a>' +
      '<a href="#/entrenamiento"><span class="quick-icon quick-icon--dark">' + icon('dumbbell') + '</span><div><strong>Entrenamiento de hoy</strong><small>' + (weekSummary.sessions ? weekSummary.sessions + ' ' + plural(weekSummary.sessions, 'sesión', 'sesiones') + ' esta semana' : 'Registra fuerza o cardio') + '</small></div>' + icon('chevron-right') + '</a>' +
      '</div>' +
      '</article>' +
      '</div>' +

      '<article class="card recent-card reveal">' +
      '<div class="card-head"><div><span class="mini-label">REGISTRO</span><h2>Últimas medidas</h2></div><div class="card-head-actions"><button type="button" class="btn btn--small btn--secondary" data-action="open-measurement">' + icon('plus') + 'Añadir</button><a class="text-link" href="#/perfil/medidas">Ver historial ' + icon('arrow-right') + '</a></div></div>' +
      (recentMeasurements.length ? '<div class="measurement-table measurement-table--full">' + measurementTableHeader() + recentMeasurements.map((m) => measurementRow(m, false)).join('') + '</div>' : emptyState({ icon: 'ruler', title: 'Aún no hay medidas', text: 'Registra tu peso y composición corporal desde la báscula o a mano. Tus datos nunca salen del navegador.', compact: true, action: '<button type="button" class="btn btn--primary btn--small" data-action="open-measurement">' + icon('plus') + 'Añadir primera medida</button>' })) +
      '</article>' +
      pageFooter();
  }

  function measurementTableHeader() {
    return '<div class="measurement-table-head"><span>Fecha</span><span>Peso</span><span>Grasa</span><span>Músculo</span><span>Cintura</span><span>Origen</span><span></span></div>';
  }

  function measurementRow(measurement, showActions) {
    return '<div class="measurement-row" data-measurement="' + attrc(measurement.id) + '">' +
      '<div class="m-date"><strong>' + C.formatDateShort(measurement.date) + '</strong><small>' + C.weekdayShort(measurement.date) + '</small></div>' +
      '<div class="m-value"><span class="mobile-label">Peso</span><strong>' + (measurement.weightKg != null ? metricRawDisplay('weight', measurement.weightKg) : '—') + '</strong><small>' + (measurement.weightKg != null ? metricUnitLabel('weight') : '') + '</small></div>' +
      '<div class="m-value"><span class="mobile-label">Grasa</span><strong>' + (measurement.bodyFatPct != null ? C.fmtNumber(measurement.bodyFatPct, 1) : '—') + '</strong><small>' + (measurement.bodyFatPct != null ? '%' : '') + '</small></div>' +
      '<div class="m-value"><span class="mobile-label">Músculo</span><strong>' + (measurement.muscleMassKg != null ? metricRawDisplay('muscle', measurement.muscleMassKg) : '—') + '</strong><small>' + (measurement.muscleMassKg != null ? metricUnitLabel('muscle') : '') + '</small></div>' +
      '<div class="m-value"><span class="mobile-label">Cintura</span><strong>' + (measurement.waistCm != null ? metricRawDisplay('waist', measurement.waistCm) : '—') + '</strong><small>' + (measurement.waistCm != null ? metricUnitLabel('waist') : '') + '</small></div>' +
      '<div class="m-source">' + sourceBadge(measurement.source) + '</div>' +
      '<div class="m-actions">' +
      (showActions ? '<button type="button" class="icon-btn icon-btn--sm" data-action="edit-measurement" data-id="' + attrc(measurement.id) + '" aria-label="Editar medida">' + icon('edit') + '</button><button type="button" class="icon-btn icon-btn--sm icon-btn--danger" data-action="delete-measurement" data-id="' + attrc(measurement.id) + '" aria-label="Eliminar medida">' + icon('trash') + '</button>' : '<button type="button" class="icon-btn icon-btn--sm" data-action="open-measurement-detail" data-id="' + attrc(measurement.id) + '" aria-label="Ver detalle">' + icon('chevron-right') + '</button>') +
      '</div></div>';
  }

  function analysisListHTML(analysis, limit) {
    if (!analysis) return '';
    const items = limit ? analysis.items.slice(0, limit) : analysis.items;
    return '<div class="analysis-list">' + items.map((item) =>
      '<div class="analysis-row"><span class="analysis-tone analysis-tone--' + esc(item.tone) + '"></span><div class="analysis-copy"><span>' + esc(item.label) + '</span><strong>' + esc(item.value) + '</strong><small>' + esc(item.detail) + '</small></div></div>'
    ).join('') + '</div>' +
      (analysis.flags && analysis.flags.length ? '<div class="analysis-flags">' + analysis.flags.map((flag) => '<p>' + icon('info') + '<span>' + esc(flag) + '</span></p>').join('') + '</div>' : '');
  }

  function pageFooter() {
    return '<footer class="page-footer"><span>' + icon('shield') + ' SkibidiFitness · Tus datos se quedan en este navegador.</span><a href="#/ajustes">Privacidad y copias de seguridad</a></footer>';
  }

  /* ------------------------------------------------------------------ *
   * Perfil · medidas
   * ------------------------------------------------------------------ */

  function viewMeasurements() {
    const latest = latestM();
    const sorted = C.sortedMeasurements(state.measurements).slice().reverse();
    const shown = sorted.slice(0, ui.measurementLimit);
    const goal = bodyGoal();
    return pageHead({
      kicker: 'PERFIL · MEDIDAS',
      title: 'Tu cuerpo,<br><span class="title-soft">medido con calma.</span>',
      subtitle: 'Peso, composición corporal y perímetros en un mismo lugar. Lo importante es la tendencia.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-measurement">' + icon('plus') + 'Nueva medida</button>' +
        '<a class="btn btn--ghost btn--desktop" href="#/perfil/bascula">' + icon('scale') + 'Importar PDF</a>'
    }) + profileSubnav('medidas') +
      '<div class="metric-strip reveal">' +
      metricCard('Peso actual', metricRawDisplay('weight', latest && latest.weightKg), latest && latest.weightKg != null ? metricUnitLabel('weight') : '', latest ? metricDeltaChip('weight', 30, 'delta--sm') : '<span class="metric-card-detail">Sin datos</span>', 'scale', 'dark') +
      metricCard('Grasa corporal', latest && latest.bodyFatPct != null ? C.fmtNumber(latest.bodyFatPct, 1) : '—', latest && latest.bodyFatPct != null ? '%' : '', latest ? metricDeltaChip('fat', 30, 'delta--sm') : 'Sin datos', 'chart') +
      metricCard('Masa muscular', metricRawDisplay('muscle', latest && latest.muscleMassKg), latest && latest.muscleMassKg != null ? metricUnitLabel('muscle') : '', latest ? metricDeltaChip('muscle', 30, 'delta--sm') : 'Sin datos', 'dumbbell', 'teal') +
      metricCard('Cintura', metricRawDisplay('waist', latest && latest.waistCm), latest && latest.waistCm != null ? metricUnitLabel('waist') : '', latest ? metricDeltaChip('waist', 30, 'delta--sm') : 'Sin datos', 'ruler') +
      '</div>' +
      '<article class="card chart-card reveal">' +
      '<div class="card-head card-head--chart"><div><span class="mini-label">EVOLUCIÓN CORPORAL</span><h2>La tendencia manda</h2></div>' + (goal ? '<span class="goal-inline">' + icon('target') + esc(goal.metricLabel) + ' · meta ' + metricRawDisplay(goal.metric, goal.targetValue) + ' ' + metricUnitLabel(goal.metric) + '</span>' : '') + '</div>' +
      '<div class="chart-toolbar">' + metricTabs(ui.profileMetric, 'data-metric') +
      '<div class="segmented segmented--compact" role="group" aria-label="Periodo">' +
      [['1m', '1M'], ['3m', '3M'], ['6m', '6M'], ['1a', '1A'], ['all', 'Todo']].map(([key, label]) => '<button type="button" class="segment' + (ui.profileRange === key ? ' is-active' : '') + '" data-chart-range="' + key + '" aria-pressed="' + (ui.profileRange === key ? 'true' : 'false') + '">' + label + '</button>').join('') +
      '</div></div>' +
      '<div class="chart-stage" id="profile-chart"></div><div class="chart-summary" id="chart-summary"></div>' +
      '</article>' +

      '<article class="card measurements-card reveal">' +
      '<div class="card-head"><div><span class="mini-label">HISTORIAL</span><h2>' + sorted.length + ' ' + plural(sorted.length, 'medición', 'mediciones') + '</h2></div><div class="card-head-actions"><a class="text-link" href="#/perfil/bascula">' + icon('scale') + 'Báscula PDF</a></div></div>' +
      (shown.length ? '<div class="measurement-table measurement-table--full">' + measurementTableHeader() + shown.map((m) => measurementRow(m, true)).join('') + '</div>' : emptyState({ icon: 'ruler', title: 'Tu historial empieza hoy', text: 'Añade peso y composición corporal para ver cómo evolucionan tus métricas.', action: '<button type="button" class="btn btn--primary btn--small" data-action="open-measurement">' + icon('plus') + 'Añadir medida</button>' })) +
      (sorted.length > shown.length ? '<div class="load-more-wrap"><button type="button" class="btn btn--ghost" data-action="show-more-measurements">Mostrar más medidas</button></div>' : '') +
      '</article>' +
      '<div class="two-col-info reveal">' +
      '<article class="card soft-card"><span class="mini-label">CÓMO MEDIRTE MEJOR</span><h3>Constancia antes que precisión</h3><ul class="check-list"><li>' + icon('check') + 'Pésate a la misma hora, preferiblemente por la mañana.</li><li>' + icon('check') + 'Hidrátate de forma habitual antes de usar bioimpedancia.</li><li>' + icon('check') + 'Mide la cintura sin apretar y a la altura del ombligo.</li><li>' + icon('check') + 'Compara semanas, no días sueltos.</li></ul></article>' +
      '<article class="card soft-card"><span class="mini-label">IMPORTAR SIN ESCRIBIR</span><h3>Tu báscula, directamente</h3><p>Sube el PDF del informe de tu báscula. SkibidiFitness busca peso, grasa, músculo, agua, grasa visceral, masa ósea y TMB, y te deja revisar todo antes de guardar.</p><a class="btn btn--secondary btn--small" href="#/perfil/bascula">' + icon('upload') + 'Importar báscula</a></article>' +
      '</div>' +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Perfil · fotos
   * ------------------------------------------------------------------ */

  function viewPhotos() {
    const photos = state.photos.slice().sort((a, b) => b.date.localeCompare(a.date));
    const groups = [];
    photos.forEach((photo) => {
      const key = photo.date.slice(0, 7);
      let group = groups.find((g) => g.key === key);
      if (!group) { group = { key, photos: [] }; groups.push(group); }
      group.photos.push(photo);
    });
    return pageHead({
      kicker: 'PERFIL · FOTOS',
      title: 'El cambio que<br><span class="title-soft">no ve la báscula.</span>',
      subtitle: 'Misma luz, misma pose, misma distancia. Las fotos cuentan una historia que los números no siempre capturan.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-photo-upload">' + icon('camera') + 'Añadir foto</button>' +
        (photos.length >= 2 ? '<button type="button" class="btn btn--ghost btn--desktop" data-action="open-compare">' + icon('compare') + 'Comparar</button>' : '')
    }) + profileSubnav('fotos') +
      (!photos.length ? '<div class="photo-empty reveal">' +
        '<div class="photo-empty-art"><span>' + icon('camera') + '</span><span>' + icon('photo') + '</span><span>' + icon('sparkles') + '</span></div>' +
        '<span class="mini-label">TU GALERÍA DE PROGRESO</span><h2>Una foto vale más<br>que mil gráficas.</h2>' +
        '<p>Guarda tu punto de partida y vuelve a mirarla dentro de unas semanas. Aceptamos JPG, PNG, WebP, AVIF y HEIC/HEIF: convertimos el HEIC en el propio dispositivo.</p>' +
        '<button type="button" class="btn btn--primary" data-action="open-photo-upload">' + icon('camera') + 'Subir mi primera foto</button>' +
        '<div class="format-chips"><span>JPG</span><span>PNG</span><span>HEIC / HEIF</span><span>WebP</span><span>AVIF</span></div>' +
        '<small>' + icon('lock') + ' Las fotos se guardan comprimidas y solo en este navegador.</small>' +
        '</div>' : '<div class="photos-layout reveal">' +
        '<aside class="photos-aside">' +
        '<div class="card photo-intro"><div class="photo-intro-icon">' + icon('sparkles') + '</div><span class="mini-label">CONSEJO DE FOTÓGRAFO</span><h3>Repite el encuadre</h3><p>Usa el mismo lugar, luz y postura. Si puedes, guarda una foto de frente y otra de perfil cada 3 o 4 semanas.</p>' +
        '<button type="button" class="btn btn--secondary btn--full btn--small" data-action="open-photo-upload">' + icon('plus') + 'Añadir otra foto</button>' +
        (photos.length >= 2 ? '<button type="button" class="btn btn--ghost btn--full btn--small" data-action="open-compare">' + icon('compare') + 'Comparar dos fotos</button>' : '') +
        '</div>' +
        '<div class="card photo-formats"><span class="mini-label">FORMATOS</span><p>JPG, PNG, HEIC/HEIF, WebP, AVIF y GIF. Procesamos las imágenes localmente y las optimizamos para que no ocupen de más.</p><span class="privacy-inline">' + icon('lock') + ' Cero subidas</span></div>' +
        '</aside>' +
        '<div class="photo-timeline">' + groups.map((group) => {
          const d = C.parseISODate(group.key + '-01');
          return '<section class="photo-month"><div class="photo-month-head"><h3>' + C.formatDate(group.key + '-01', 'month') + '</h3><span>' + group.photos.length + ' ' + plural(group.photos.length, 'foto') + '</span></div><div class="photo-grid">' +
            group.photos.map((photo) => {
              const src = thumbSrc(photo);
              return '<button type="button" class="photo-card" data-action="open-photo" data-id="' + attrc(photo.id) + '" aria-label="Abrir foto del ' + C.formatDateShort(photo.date) + '">' +
                '<span class="photo-media">' + (src ? '<img src="' + attrc(src) + '" alt="Foto de progreso del ' + attrc(C.formatDateShort(photo.date)) + '" loading="lazy">' : '<span class="photo-skeleton">' + icon('photo') + '</span>') + '<span class="photo-date">' + C.formatDateShort(photo.date) + '</span>' + (photo.weightKg != null ? '<span class="photo-weight">' + fmtW(photo.weightKg, 1) + '</span>' : '') + '</span>' +
                '<span class="photo-meta"><strong>' + esc(PHOTO_TYPE_LABELS[photo.type] || 'Foto') + '</strong><small>' + (photo.caption ? esc(photo.caption) : 'Sin nota') + '</small></span></button>';
            }).join('') + '</div></section>';
        }).join('') + '</div></div>') +
      pageFooter();
  }

  async function hydratePhotoGrid() {
    const imgs = $$('.photo-skeleton').map((el) => el.closest('.photo-card'));
    if (!imgs.length) return;
    await ensureThumbUrls();
    $$('.photo-card').forEach((card) => {
      const id = card.dataset.id;
      const photo = state.photos.find((p) => p.id === id);
      if (!photo) return;
      const src = thumbSrc(photo);
      const holder = $('.photo-skeleton', card);
      if (src && holder) {
        const img = document.createElement('img');
        img.src = src;
        img.alt = 'Foto de progreso del ' + C.formatDateShort(photo.date);
        img.loading = 'lazy';
        holder.replaceWith(img);
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Perfil · báscula
   * ------------------------------------------------------------------ */

  function viewScale() {
    const latest = latestM();
    const latestScale = C.sortedMeasurements(state.measurements).filter((m) => m.source === 'scale').slice(-1)[0] || null;
    const target = latestScale || latest;
    const previous = target ? C.previousMeasurement(state.measurements, target) : null;
    const analysis = target ? C.analyzeMeasurement({ state, measurement: target, previous }) : null;
    const scaleHistory = C.sortedMeasurements(state.measurements).filter((m) => m.source === 'scale').slice().reverse();
    return pageHead({
      kicker: 'PERFIL · BÁSCULA',
      title: 'Tu báscula,<br><span class="title-soft">sin teclear nada.</span>',
      subtitle: 'Sube el PDF del informe de tu báscula. Detectamos los valores y tú decides qué se guarda.',
      actions: '<button type="button" class="btn btn--primary" data-action="pick-scale-file">' + icon('upload') + 'Subir PDF</button>'
    }) + profileSubnav('bascula') +
      '<div class="scale-layout reveal">' +
      '<article class="scale-upload-card" id="scale-dropzone">' +
      '<div class="scale-upload-glow" aria-hidden="true"></div>' +
      '<span class="scale-upload-icon">' + icon('file') + '</span>' +
      '<span class="mini-label">INFORME DE BÁSCULA · PDF</span>' +
      '<h2>Arrastra el PDF aquí<br>o elige un archivo.</h2>' +
      '<p>Compatible con informes en español e inglés. Leemos texto, nunca enviamos el archivo a internet.</p>' +
      '<div class="scale-upload-actions"><button type="button" class="btn btn--lime" data-action="pick-scale-file">' + icon('upload') + 'Elegir PDF</button><span class="upload-or">o</span><button type="button" class="btn btn--dark-ghost" data-action="open-measurement">' + icon('edit') + 'Introducir a mano</button></div>' +
      '<input type="file" id="scale-file-input" accept="application/pdf,.pdf" hidden>' +
      '<div class="scale-privacy">' + icon('lock') + ' El PDF se procesa en tu navegador y no se guarda.</div>' +
      '</article>' +
      '<aside class="scale-side">' +
      '<article class="card scale-how"><span class="mini-label">CÓMO FUNCIONA</span><h3>De PDF a progreso en 3 pasos</h3><ol class="number-list"><li><span>01</span><div><strong>Sube el informe</strong><small>El PDF que genera tu báscula al pesarte.</small></div></li><li><span>02</span><div><strong>Revisa lo detectado</strong><small>Peso, grasa, músculo, agua, visceral, hueso y TMB.</small></div></li><li><span>03</span><div><strong>Guarda y compara</strong><small>Se suma a tu evolución y recibes una lectura objetiva.</small></div></li></ol></article>' +
      '<article class="card scale-tip"><span class="scale-tip-icon">' + icon('info') + '</span><div><strong>¿PDF escaneado o foto?</strong><p>Si el PDF es una imagen sin texto seleccionable, no podremos extraer los datos automáticamente. Puedes introducirlos a mano en segundos.</p></div></article>' +
      '</aside>' +
      '</div>' +

      (target ? '<div class="scale-analysis-grid reveal">' +
        '<article class="card scale-latest"><div class="card-head"><div><span class="mini-label">ÚLTIMO ANÁLISIS' + (target.source === 'scale' ? ' · BÁSCULA' : '') + '</span><h2>' + C.formatDate(target.date, 'long') + '</h2></div>' + sourceBadge(target.source) + '</div>' +
        '<div class="scale-reading-main"><div><span>Peso</span><strong>' + (target.weightKg != null ? metricRawDisplay('weight', target.weightKg) : '—') + '</strong><small>' + metricUnitLabel('weight') + '</small></div>' +
        (target.bodyFatPct != null ? '<div><span>Grasa</span><strong>' + C.fmtNumber(target.bodyFatPct, 1) + '</strong><small>%</small></div>' : '') +
        (target.muscleMassKg != null ? '<div><span>Músculo</span><strong>' + metricRawDisplay('muscle', target.muscleMassKg) + '</strong><small>' + metricUnitLabel('muscle') + '</small></div>' : '') +
        (target.waterPct != null ? '<div><span>Agua</span><strong>' + C.fmtNumber(target.waterPct, 1) + '</strong><small>%</small></div>' : '') + '</div>' +
        '<div class="scale-tags">' + (target.visceralFat != null ? '<span>Visceral <strong>' + C.fmtNumber(target.visceralFat, 0) + '</strong></span>' : '') + (target.boneMassKg != null ? '<span>Masa ósea <strong>' + fmtW(target.boneMassKg, 1) + '</strong></span>' : '') + (target.bmrKcal != null ? '<span>TMB <strong>' + C.fmtNumber(target.bmrKcal, 0) + ' kcal</strong></span>' : '') + (target.bmi != null ? '<span>IMC <strong>' + C.fmtNumber(target.bmi, 1) + '</strong></span>' : '') + '</div>' +
        '<div class="analysis-feedback"><div class="analysis-heading"><span class="ai-dot">' + icon('sparkles') + '</span><div><strong>Lectura objetiva</strong><small>' + esc(analysis.headline) + '</small></div></div>' + analysisListHTML(analysis, 6) + '</div>' +
        '</article>' +
        '<article class="card scale-context"><span class="mini-label">LECTURA DE LA BÁSCULA</span><h3>Contexto, no veredicto</h3><p>La bioimpedancia estima la composición corporal a partir de una corriente eléctrica muy débil. La hidratación, la comida, el ejercicio reciente o la hora del día pueden cambiar los resultados entre 1 y 2 kg.</p><div class="context-compare">' +
        '<div><span>IMC</span><strong>' + (analysis.bmi ? fmtNum(analysis.bmi, 1) : '—') + '</strong><small>' + esc(analysis.bmiCategory ? analysis.bmiCategory.label : 'Sin altura') + '</small></div>' +
        '<div><span>Progreso del objetivo</span><strong>' + (bodyGoal() && bodyGoal().progress != null ? Math.round(bodyGoal().progress * 100) + '%' : '—') + '</strong><small>' + (bodyGoal() ? esc(bodyGoal().statusLabel) : 'Sin objetivo') + '</small></div>' +
        '</div><p class="card-note">' + icon('shield') + ' Esta lectura es informativa y no constituye diagnóstico médico.</p></article>' +
        '</div>' : '') +

      (scaleHistory.length ? '<article class="card scale-history reveal"><div class="card-head"><div><span class="mini-label">INFORMES IMPORTADOS</span><h2>Historial de báscula</h2></div><span class="muted-small">' + scaleHistory.length + ' ' + plural(scaleHistory.length, 'registro') + '</span></div>' +
        '<div class="scale-history-list">' + scaleHistory.map((m) => {
          const prev = C.previousMeasurement(state.measurements, m);
          const d = prev && prev.weightKg && m.weightKg ? m.weightKg - prev.weightKg : null;
          return '<button type="button" class="scale-history-row" data-action="open-measurement-detail" data-id="' + attrc(m.id) + '"><span class="scale-history-date">' + C.formatDateShort(m.date) + '</span><span class="scale-history-values"><strong>' + (m.weightKg != null ? fmtW(m.weightKg) : '—') + '</strong><small>Grasa ' + (m.bodyFatPct != null ? fmtPct(m.bodyFatPct) : '—') + ' · Músculo ' + (m.muscleMassKg != null ? fmtW(m.muscleMassKg) : '—') + '</small></span><span class="scale-history-delta">' + (d == null ? '' : (d > 0 ? '+' : '−') + fmtW(Math.abs(d), 1)) + icon('chevron-right') + '</span></button>';
        }).join('') + '</div></article>' : '') +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Perfil · objetivos corporales
   * ------------------------------------------------------------------ */

  function viewBodyGoals() {
    const goal = bodyGoal();
    const trainingGoals = state.goals.filter((g) => !g.archived).map((g) => C.trainingGoalProgress(g, state, C.todayISO(), state.settings.weekStartsOn));
    return pageHead({
      kicker: 'PERFIL · OBJETIVOS',
      title: 'Un rumbo claro.<br><span class="title-soft">Sin atajos.</span>',
      subtitle: 'Elige una meta de peso, grasa, músculo o cintura, y una fecha realista. La app calcula el ritmo necesario y lo compara con tu evolución.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-goal">' + icon(goal ? 'edit' : 'plus') + (goal ? 'Editar objetivo' : 'Crear objetivo') + '</button>'
    }) + profileSubnav('objetivos') +
      (goal ? '<div class="bodygoal-layout reveal">' +
        '<article class="bodygoal-hero">' +
        '<div class="bodygoal-hero-head"><span class="mini-label">OBJETIVO PRINCIPAL</span><span class="goal-status goal-status--' + goalStatusClass(goal) + '">' + esc(goal.statusLabel) + '</span></div>' +
        '<div class="bodygoal-main">' + ring(goal.progress || 0, { size: 208, stroke: 14, label: 'del objetivo' }) +
        '<div class="bodygoal-values"><span>' + esc(goal.metricLabel) + '</span><div class="bodygoal-current"><strong>' + metricRawDisplay(goal.metric, goal.currentValue) + '</strong><small>' + metricUnitLabel(goal.metric) + '</small></div><div class="bodygoal-target">' + icon('target') + ' Meta <strong>' + metricRawDisplay(goal.metric, goal.targetValue) + ' ' + metricUnitLabel(goal.metric) + '</strong> · ' + C.formatDateShort(goal.targetDate) + '</div></div>' +
        '</div>' +
        '<div class="bodygoal-progress-track"><span style="width:' + ((goal.progress || 0) * 100).toFixed(1) + '%"></span><i style="left:' + (goal.elapsedPct * 100).toFixed(1) + '%" title="Dónde deberías ir por tiempo"></i></div><div class="bodygoal-progress-legend"><span>Inicio ' + C.formatDateShort(goal.startDate) + '</span><span>' + Math.round(goal.elapsedPct * 100) + '% del tiempo transcurrido</span><span>' + C.formatDateShort(goal.targetDate) + '</span></div>' +
        '<div class="bodygoal-stat-grid">' +
        '<div><span>Punto de partida</span><strong>' + metricRawDisplay(goal.metric, goal.startValue) + ' ' + metricUnitLabel(goal.metric) + '</strong></div>' +
        '<div><span>Cambio conseguido</span><strong>' + (goal.actualChange == null ? '—' : metricRawDisplay(goal.metric, goal.actualChange) + ' ' + metricUnitLabel(goal.metric)) + '</strong></div>' +
        '<div><span>Distancia a la meta</span><strong>' + (goal.remaining == null ? '—' : metricRawDisplay(goal.metric, goal.remaining) + ' ' + metricUnitLabel(goal.metric)) + '</strong></div>' +
        '<div><span>Ritmo actual / semana</span><strong>' + (goal.pacePerWeek == null ? '—' : (goal.direction === 'lose' ? '−' : goal.direction === 'gain' ? '+' : '') + metricRawDisplay(goal.metric, Math.abs(goal.pacePerWeek)) + ' ' + metricUnitLabel(goal.metric)) + '</strong></div>' +
        '</div>' +
        '<div class="bodygoal-footer"><div><strong>' + (goal.daysLeft >= 0 ? goal.daysLeft + ' días restantes' : Math.abs(goal.daysLeft) + ' días de retraso') + '</strong><span>' + (goal.projectedDate ? 'A este ritmo llegarías el ' + C.formatDate(goal.projectedDate, 'medium') : 'Añade más mediciones para calcular una proyección.') + '</span></div><a class="btn btn--secondary btn--small" href="#/perfil/medidas">Ver mis medidas ' + icon('arrow-right') + '</a></div>' +
        '</article>' +
        '<aside class="bodygoal-aside">' +
        '<article class="card goal-realistic"><span class="mini-label">¿ES REALISTA?</span><h3>' + (goal.feasibility === 'muy_exigente' ? 'Más despacio sería más sostenible' : goal.feasibility === 'exigente' ? 'Exigente, pero posible' : 'Un plan razonable') + '</h3><p>' + (goal.feasibility === 'muy_exigente' ? 'El ritmo necesario está por encima de lo que suele mantenerse con comodidad. Valora ampliar la fecha o reducir la meta.' : goal.feasibility === 'exigente' ? 'El ritmo necesario es alto. Prioriza constancia y recuperación; la fecha puede moverse.' : 'El ritmo que pide tu objetivo entra dentro de un rango sostenible. Céntrate en la constancia.') + '</p>' +
        '<div class="feasibility-meter feasibility-meter--' + (goal.feasibility || 'none') + '"><span></span><span></span><span></span></div>' +
        '<p class="card-note">' + icon('info') + ' Referencia general, no una recomendación individual. Si tienes una condición de salud, consulta con un profesional.</p>' +
        '</article>' +
        '<article class="card goal-metrics-card"><span class="mini-label">OTROS DATOS</span><h3>Sigue el conjunto</h3><p>El peso no lo cuenta todo. Revisa también grasa, músculo y cintura para entender el cambio.</p><div class="goal-metric-links"><a href="#/perfil/medidas">' + icon('chart') + 'Evolución corporal' + icon('chevron-right') + '</a><a href="#/perfil/bascula">' + icon('scale') + 'Importar nueva báscula' + icon('chevron-right') + '</a></div></article>' +
        '</aside></div>' : '<div class="goal-empty-hero reveal"><div class="goal-empty-illustration">' + icon('target') + '</div><span class="mini-label">AÚN SIN OBJETIVO PRINCIPAL</span><h2>¿Qué quieres cambiar<br>en los próximos meses?</h2><p>Un objetivo claro convierte los datos sueltos en una dirección. Elige una métrica, una meta y una fecha. Siempre podrás ajustarlo.</p><button type="button" class="btn btn--primary" data-action="open-goal">' + icon('plus') + 'Crear mi objetivo corporal</button><div class="goal-suggestion-row">' + (latestM() && latestM().weightKg ? '<span>Perder 4 kg en 3 meses</span><span>Ganar 2 kg de músculo</span><span>Bajar 5 cm de cintura</span>' : '<span>Peso</span><span>Grasa corporal</span><span>Músculo</span><span>Cintura</span>') + '</div></div>') +

      '<article class="card training-goals-cross reveal"><div class="card-head"><div><span class="mini-label">MÁS ALLÁ DEL CUERPO</span><h2>Objetivos deportivos</h2></div><a class="text-link" href="#/entrenamiento/objetivos">Gestionar ' + icon('arrow-right') + '</a></div>' +
      (trainingGoals.length ? '<div class="cross-goals-grid">' + trainingGoals.slice(0, 3).map((p) => {
        const display = C.trainingGoalDisplay(p, state, dUnit(), wUnit());
        return '<a class="cross-goal" href="#/entrenamiento/objetivos"><div><span>' + esc(p.goal.title) + '</span><strong>' + display.current + ' <small>/ ' + display.target + '</small></strong></div>' + progressBar(p.progress, 'lime') + '<small>' + esc(p.label) + ' · ' + Math.round(p.percentage * 100) + '%</small></a>';
      }).join('') + '</div>' : '<div class="cross-goal-empty"><p>Aún no has creado objetivos de entrenamiento. Puedes proponerte, por ejemplo, correr 25 km a la semana.</p><a class="btn btn--small btn--secondary" href="#/entrenamiento/objetivos">Crear objetivo deportivo</a></div>') +
      '</article>' +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Entrenamiento · componentes
   * ------------------------------------------------------------------ */

  function workoutSummaryLine(workout) {
    if (!workout) return '';
    if (workout.type === 'cardio' && workout.cardio) {
      const parts = [];
      if (workout.cardio.distanceKm) parts.push(fmtD(workout.cardio.distanceKm, workout.cardio.distanceUnit || dUnit()));
      if (workout.cardio.durationSec) parts.push(fmtTime(workout.cardio.durationSec));
      if (workout.cardio.distanceKm && workout.cardio.durationSec) {
        parts.push(C.formatPace(workout.cardio.distanceKm, workout.cardio.durationSec, workout.cardio.distanceUnit || dUnit()));
        parts.push(C.formatSpeed(C.speedKmh(workout.cardio.distanceKm, workout.cardio.durationSec), workout.cardio.distanceUnit || dUnit()));
      }
      return parts.join(' · ') || workout.cardio.activity;
    }
    const exercises = workout.exercises ? workout.exercises.length : 0;
    const sets = C.workoutSets(workout);
    const parts = [exercises + ' ' + plural(exercises, 'ejercicio'), sets + ' ' + plural(sets, 'serie')];
    if (workout.durationMin) parts.push(workout.durationMin + ' min');
    else if (!exercises) parts.push('Sin ejercicios todavía');
    return parts.join(' · ');
  }

  function sessionCard(workout, options) {
    const opts = options || {};
    const isCardio = workout.type === 'cardio' && workout.cardio;
    const group = isCardio ? workout.cardio.activityGroup : '';
    return '<a class="session-card session-card--' + esc(workout.type) + (opts.compact ? ' session-card--compact' : '') + '" href="#/entrenamiento/sesion/' + encodeURIComponent(workout.id) + '">' +
      '<span class="session-type-icon">' + icon(isCardio ? activityIcon(group) : workout.type === 'strength' ? 'dumbbell' : 'heart') + '</span>' +
      '<span class="session-main"><span class="session-tags">' + typeBadge(workout.type) + statusBadge(workout.status) + (isCardio ? '<span class="subtle-tag">' + esc(workout.cardio.activity) + '</span>' : '') + '</span>' +
      '<strong>' + esc(workout.title) + '</strong><small>' + esc(workoutSummaryLine(workout)) + '</small></span>' +
      '<span class="session-side"><span class="session-date">' + C.formatDateShort(workout.date) + '</span>' + (opts.metric || '') + icon('chevron-right') + '</span>' +
      '</a>';
  }

  function weekStripHTML(anchor) {
    const wso = state.settings.weekStartsOn;
    const start = C.startOfWeek(anchor, wso);
    const days = Array.from({ length: 7 }, (_, i) => C.addDays(start, i));
    const workoutDates = new Set(state.workouts.filter((w) => w.status === 'done').map((w) => w.date));
    const plannedDates = new Set(state.workouts.filter((w) => w.status === 'planned').map((w) => w.date));
    const today = C.todayISO();
    return '<div class="week-strip">' + days.map((day) => {
      const d = C.parseISODate(day);
      const isToday = day === today;
      return '<div class="week-day' + (isToday ? ' is-today' : '') + (workoutDates.has(day) ? ' has-workout' : '') + (plannedDates.has(day) ? ' has-planned' : '') + '">' +
        '<span>' + C.weekdayShort(day).slice(0, 2).toUpperCase() + '</span><strong>' + d.getDate() + '</strong><i></i></div>';
    }).join('') + '</div>';
  }

  function todayPlannedWorkout() {
    const today = C.todayISO();
    const todaySessions = state.workouts.filter((w) => w.date === today);
    return todaySessions.find((w) => w.status === 'planned') || todaySessions[0] || sortedWorkouts().find((w) => w.status === 'planned' && w.date >= today && w.date <= C.addDays(today, 7)) || null;
  }

  function weekBarChart() {
    const range = currentWeekRange();
    const days = Array.from({ length: 7 }, (_, i) => C.addDays(range.start, i));
    const values = days.map((day) => state.workouts.filter((w) => w.date === day && w.status === 'done').reduce((sum, w) => sum + (C.workoutDurationSec(w) || 0) / 60, 0));
    const max = Math.max(60, ...values);
    return '<div class="week-bars" role="img" aria-label="Minutos de entrenamiento de esta semana">' + days.map((day, i) => {
      const value = values[i];
      const h = value ? Math.max(6, (value / max) * 100) : 2;
      const isToday = day === C.todayISO();
      return '<div class="week-bar' + (isToday ? ' is-today' : '') + '"><span class="week-bar-value">' + (value ? Math.round(value) : '') + '</span><div class="week-bar-track"><span style="height:' + h + '%"></span></div><small>' + C.weekdayShort(day).slice(0, 1).toUpperCase() + '</small></div>';
    }).join('') + '</div>';
  }

  /* ------------------------------------------------------------------ *
   * Entrenamiento · diario
   * ------------------------------------------------------------------ */

  function viewTraining() {
    const range = currentWeekRange();
    const summary = C.trainingSummary(state.workouts, range, 'done');
    const streak = C.workoutStreak(state.workouts);
    const next = todayPlannedWorkout();
    const today = C.todayISO();
    const todayDone = C.filterWorkouts(state.workouts, today, today, { status: 'done' });
    const recent = sortedWorkouts().filter((w) => w.status === 'done').slice(0, 4);
    const activeGoals = state.goals.filter((g) => !g.archived).map((g) => C.trainingGoalProgress(g, state, C.todayISO(), state.settings.weekStartsOn)).filter(Boolean);
    const records = C.personalRecords(state.workouts);
    const goal = bodyGoal();
    const nextIsToday = next && next.date === today;
    const firstNameValue = firstName(state.profile.name);
    return pageHead({
      kicker: 'ENTRENAMIENTO · ' + C.formatDate(today, 'long').toUpperCase(),
      title: (nextIsToday ? 'Hoy toca.' : todayDone.length ? 'Trabajo hecho.' : '¿Qué toca hoy?') + '<br><span class="title-soft">' + (firstNameValue ? 'Vamos, ' + esc(firstNameValue) + '.' : 'Tu constancia, tu ventaja.') + '</span>',
      subtitle: 'Registra la sesión, apunta las series y deja que la progresión hable por ti.',
      actions: '<button type="button" class="btn btn--lime" data-action="open-workout">' + icon('plus') + 'Nuevo entreno</button>' +
        '<a class="btn btn--ghost btn--desktop" href="#/entrenamiento/historial">' + icon('calendar') + 'Historial</a>'
    }) + trainingSubnav('diario') +
      '<article class="training-hero reveal">' +
      '<div class="training-hero-main">' +
      '<span class="mini-label mini-label--light">' + (next ? (nextIsToday ? 'PLAN DE HOY' : 'PRÓXIMA SESIÓN') : 'SEMANA ' + C.isoWeekNumber(today)) + '</span>' +
      '<h2>' + (next ? esc(next.title) : 'Tu próxima sesión<br>empieza aquí.') + '</h2>' +
      '<div class="training-hero-meta">' + (next ? typeBadge(next.type) + '<span>' + C.formatDate(next.date, 'weekday') + '</span><span>' + esc(workoutSummaryLine(next)) + '</span>' : '<span>Fuerza, cardio o ambas. Tú decides el plan.</span>') + '</div>' +
      '<div class="training-hero-actions">' + (next ? '<a class="btn btn--lime" href="#/entrenamiento/sesion/' + encodeURIComponent(next.id) + '">' + icon('play') + (nextIsToday ? 'Abrir entrenamiento' : 'Ver sesión') + '</a>' : '<button type="button" class="btn btn--lime" data-action="open-workout">' + icon('plus') + 'Crear entrenamiento</button>') +
      '<button type="button" class="btn btn--dark-ghost" data-action="open-cardio">' + icon('run') + 'Solo cardio</button></div>' +
      '</div>' +
      '<div class="training-hero-side"><div class="training-hero-week"><span>ESTA SEMANA</span>' + weekStripHTML(today) + '</div>' +
      '<div class="training-hero-stats"><div><span>Minutos</span><strong>' + summary.minutes + '</strong></div><div><span>Sesiones</span><strong>' + summary.sessions + '</strong></div><div><span>Volumen</span><strong>' + fmtVol(summary.volumeKg) + '</strong></div></div></div>' +
      '<span class="training-hero-word" aria-hidden="true">PUSH</span>' +
      '</article>' +

      '<div class="training-stat-row reveal">' +
      '<article class="stat-tile"><span class="stat-icon">' + icon('dumbbell') + '</span><div><span>Fuerza esta semana</span><strong>' + summary.strengthSessions + ' <small>' + plural(summary.strengthSessions, 'sesión', 'sesiones') + '</small></strong></div><span class="stat-trend">' + progressRingSmall(summary.sessions / 4) + '</span></article>' +
      '<article class="stat-tile"><span class="stat-icon stat-icon--orange">' + icon('route') + '</span><div><span>Cardio esta semana</span><strong>' + fmtD(summary.distanceKm) + '</strong></div><span class="stat-note">' + summary.cardioSessions + ' ' + plural(summary.cardioSessions, 'salida') + '</span></article>' +
      '<article class="stat-tile"><span class="stat-icon stat-icon--teal">' + icon('clock') + '</span><div><span>Tiempo activo</span><strong>' + summary.minutes + ' <small>min</small></strong></div><span class="stat-note">' + summary.sets + ' series</span></article>' +
      '<article class="stat-tile"><span class="stat-icon stat-icon--violet">' + icon('flame') + '</span><div><span>Racha actual</span><strong>' + streak.current + ' <small>' + plural(streak.current, 'día') + '</small></strong></div><span class="stat-note">Mejor: ' + streak.best + '</span></article>' +
      '</div>' +

      '<div class="training-content-grid reveal">' +
      '<div class="training-main">' +
      '<article class="card recent-training-card"><div class="card-head"><div><span class="mini-label">TU DIARIO</span><h2>Últimos entrenamientos</h2></div><a class="text-link" href="#/entrenamiento/historial">Ver historial ' + icon('arrow-right') + '</a></div>' +
      (recent.length ? '<div class="session-list">' + recent.map((w) => sessionCard(w)).join('') + '</div>' : emptyState({ icon: 'dumbbell', title: 'Tu primera sesión te espera', text: 'Añade un entrenamiento de fuerza o una salida de cardio. Puedes planificarlo antes o registrarlo después.', compact: true, action: '<button type="button" class="btn btn--primary btn--small" data-action="open-workout">' + icon('plus') + 'Añadir entrenamiento</button>' })) +
      '</article>' +
      '<article class="card week-rhythm-card"><div class="card-head"><div><span class="mini-label">RITMO SEMANAL</span><h2>Minutos por día</h2></div><span class="muted-small">' + C.formatDateShort(range.start) + ' – ' + C.formatDateShort(range.end) + '</span></div>' + weekBarChart() + '<div class="rhythm-foot"><span>' + icon('zap') + (summary.sessions ? 'Ya has entrenado ' + summary.sessions + ' ' + plural(summary.sessions, 'vez', 'veces') + ' esta semana.' : 'Aún no hay sesiones esta semana. Un paseo también cuenta para empezar.') + '</span><a href="#/entrenamiento/cardio">Añadir cardio ' + icon('arrow-right') + '</a></div></article>' +
      '</div>' +
      '<aside class="training-side">' +
      '<article class="card goals-mini-card"><div class="card-head"><div><span class="mini-label">OBJETIVOS</span><h2>En marcha</h2></div><a class="icon-btn icon-btn--sm" href="#/entrenamiento/objetivos" aria-label="Gestionar objetivos">' + icon('plus') + '</a></div>' +
      (activeGoals.length ? '<div class="goal-mini-list">' + activeGoals.slice(0, 3).map((p) => {
        const display = C.trainingGoalDisplay(p, state, dUnit(), wUnit());
        return '<a class="goal-mini" href="#/entrenamiento/objetivos"><div class="goal-mini-head"><span class="goal-mini-icon">' + icon(p.goal.kind === 'exercise_weight' ? 'dumbbell' : p.goal.kind === 'sessions' ? 'calendar' : p.goal.kind === 'duration' ? 'clock' : 'route') + '</span><div><strong>' + esc(p.goal.title) + '</strong><small>' + esc(p.label) + '</small></div><span>' + Math.round(p.percentage * 100) + '%</span></div>' + progressBar(p.progress, 'lime') + '<div class="goal-mini-values"><span>' + display.current + '</span><span>' + display.target + '</span></div></a>';
      }).join('') + '</div>' : '<div class="mini-empty"><p>Sin objetivos activos. Elige una meta concreta y esta tarjeta te dirá cómo vas.</p><a class="btn btn--small btn--secondary" href="#/entrenamiento/objetivos">Crear objetivo</a></div>') +
      '</article>' +
      '<article class="record-mini-card">' +
      '<span class="mini-label mini-label--light">RÉCORD PERSONAL</span>' +
      (records.strength.length ? '<div class="record-mini-main">' + icon('trophy') + '<div><strong>' + fmtW(records.strength[0].bestWeight.bestWeightKg) + '</strong><span>' + esc(records.strength[0].name) + ' · ' + (records.strength[0].bestWeight.bestSet ? records.strength[0].bestWeight.bestSet.reps : '') + ' reps</span></div></div>' : '<div class="record-mini-main">' + icon('trophy') + '<div><strong>Tu primer récord</strong><span>Se guardará al completar una serie.</span></div></div>') +
      '<a href="#/entrenamiento/records">Ver todos los récords ' + icon('arrow-right') + '</a>' +
      '</article>' +
      (goal ? '<article class="card body-mini-card"><div class="card-head"><div><span class="mini-label">CUERPO</span><h2>Objetivo corporal</h2></div><a class="icon-btn icon-btn--sm" href="#/perfil/objetivos" aria-label="Ver objetivo corporal">' + icon('arrow-up-right') + '</a></div><div class="body-mini-main">' + ring(goal.progress || 0, { size: 84, stroke: 7 }) + '<div><strong>' + esc(goal.metricLabel) + '</strong><span>' + metricRawDisplay(goal.metric, goal.currentValue) + ' → ' + metricRawDisplay(goal.metric, goal.targetValue) + ' ' + metricUnitLabel(goal.metric) + '</span><small>' + esc(goal.statusLabel) + '</small></div></div></article>' : '') +
      '</aside>' +
      '</div>' +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Entrenamiento · historial
   * ------------------------------------------------------------------ */

  function viewTrainingHistory() {
    const wso = state.settings.weekStartsOn;
    const range = C.periodRange(ui.historyUnit, ui.historyAnchor, wso);
    const list = C.filterWorkouts(state.workouts, range.start, range.end, ui.historyStatus === 'all' ? {} : { status: ui.historyStatus }).sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)));
    const summary = C.trainingSummary(state.workouts, range, 'done');
    const today = C.todayISO();
    const inRangeToday = today >= range.start && today <= range.end;
    const grouped = {};
    if (ui.historyUnit === 'year') {
      list.forEach((w) => {
        const key = w.date.slice(0, 7);
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(w);
      });
    }
    const unitButtons = [['day', 'Día'], ['week', 'Semana'], ['month', 'Mes'], ['year', 'Año']];
    return pageHead({
      kicker: 'ENTRENAMIENTO · HISTORIAL',
      title: 'Todo lo que has<br><span class="title-soft">puesto en el marcador.</span>',
      subtitle: 'Filtra por día, semana, mes o año y abre cualquier sesión para revisar cada serie.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-workout">' + icon('plus') + 'Nuevo entreno</button>'
    }) + trainingSubnav('historial') +
      '<article class="card history-controls reveal">' +
      '<div class="history-controls-top">' +
      '<div class="segmented" role="group" aria-label="Agrupar historial">' + unitButtons.map(([key, label]) => '<button type="button" class="segment' + (ui.historyUnit === key ? ' is-active' : '') + '" data-history-unit="' + key + '">' + label + '</button>').join('') + '</div>' +
      '<div class="status-filter"><select id="history-status" class="select select--compact" aria-label="Estado del entrenamiento"><option value="all"' + (ui.historyStatus === 'all' ? ' selected' : '') + '>Todos</option><option value="done"' + (ui.historyStatus === 'done' ? ' selected' : '') + '>Hechos</option><option value="planned"' + (ui.historyStatus === 'planned' ? ' selected' : '') + '>Planificados</option></select></div>' +
      '</div>' +
      '<div class="period-nav"><button type="button" class="period-arrow" data-history-prev aria-label="Periodo anterior">' + icon('chevron-left') + '</button><div class="period-nav-label"><span>' + esc(C.periodLabel(ui.historyUnit, range.start)) + '</span><small>' + C.formatDateShort(range.start) + ' — ' + C.formatDateShort(range.end) + '</small></div><button type="button" class="period-arrow" data-history-next aria-label="Periodo siguiente">' + icon('chevron-right') + '</button>' + (!inRangeToday ? '<button type="button" class="btn btn--small btn--ghost" data-history-today>Hoy</button>' : '') + '</div>' +
      '<div class="history-summary"><div><span>Sesiones</span><strong>' + summary.sessions + '</strong></div><div><span>Tiempo</span><strong>' + summary.minutes + ' <small>min</small></strong></div><div><span>Distancia</span><strong>' + fmtD(summary.distanceKm) + '</strong></div><div><span>Volumen</span><strong>' + fmtVol(summary.volumeKg) + '</strong></div><div><span>' + (ui.historyStatus === 'planned' ? 'Planificados' : 'Completados') + '</span><strong>' + list.length + '</strong></div></div>' +
      '</article>' +
      (list.length ? (ui.historyUnit === 'year'
        ? Object.entries(grouped).map(([month, workouts]) => '<section class="history-month reveal"><div class="history-month-head"><h2>' + C.formatMonthYear(month + '-01') + '</h2><span>' + workouts.length + ' ' + plural(workouts.length, 'sesión', 'sesiones') + '</span></div><div class="session-list">' + workouts.map((w) => sessionCard(w)).join('') + '</div></section>').join('')
        : '<div class="card history-list-card reveal"><div class="session-list session-list--history">' + list.map((w) => sessionCard(w)).join('') + '</div></div>')
        : '<div class="card history-empty reveal">' + emptyState({ icon: 'calendar', title: 'Sin entrenamientos en este periodo', text: ui.historyStatus !== 'all' ? 'Prueba con otro estado o cambia de periodo.' : 'Registra una sesión nueva o navega a otro periodo. Todo se guarda en tu historial.', action: '<button type="button" class="btn btn--primary btn--small" data-action="open-workout">' + icon('plus') + 'Añadir entrenamiento</button>' }) + '</div>') +
      '<div class="history-hint reveal">' + icon('info') + '<span>Consejo: usa las flechas para revisar semanas anteriores, o cambia a “Año” para ver tu evolución completa.</span></div>' +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Entrenamiento · fuerza
   * ------------------------------------------------------------------ */

  function miniSparkline(values, color) {
    if (!values || values.length < 2) return '<span class="sparkline-empty"></span>';
    const w = 120;
    const h = 34;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const pts = values.map((v, i) => ((i / (values.length - 1)) * w).toFixed(1) + ',' + (h - 4 - ((v - min) / range) * (h - 8)).toFixed(1)).join(' ');
    return '<svg class="sparkline" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="' + (color || 'var(--teal)') + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  function exerciseCard(exercise) {
    const stats = exercise;
    const history = stats.record ? stats.record.history : [];
    const values = history.slice(-8).map((h) => exercise.type === 'bodyweight' ? h.reps : (h.bestWeightKg || 0));
    const last = history[history.length - 1];
    return '<a class="exercise-card" href="#/entrenamiento/ejercicios/' + encodeURIComponent(exercise.id) + '" data-exercise-card data-name="' + attrc(exercise.name.toLowerCase()) + '" data-type="' + attrc(exercise.type) + '" data-muscle="' + attrc(exercise.muscle) + '">' +
      '<div class="exercise-card-top"><span class="exercise-glyph exercise-glyph--' + (exercise.type === 'bodyweight' ? 'body' : 'weight') + '">' + icon('dumbbell') + '</span><div class="exercise-badges">' + (exercise.type === 'bodyweight' ? '<span class="soft-tag">Peso corporal</span>' : '<span class="soft-tag">Con peso</span>') + (exercise.custom ? '<span class="soft-tag soft-tag--custom">Propio</span>' : '') + '</div></div>' +
      '<h3>' + esc(exercise.name) + '</h3><p>' + esc(exercise.muscle) + ' · ' + esc(exercise.equipment) + '</p>' +
      '<div class="exercise-card-data">' +
      (exercise.type === 'bodyweight'
        ? '<div><span>Mejor sesión</span><strong>' + (stats.record && stats.record.bestReps ? stats.record.bestReps.reps + ' reps' : '—') + '</strong></div>'
        : '<div><span>Mejor peso</span><strong>' + (stats.record && stats.record.bestWeight ? fmtW(stats.record.bestWeight.bestWeightKg) : '—') + '</strong></div>') +
      '<div><span>Sesiones</span><strong>' + (stats.sessions || 0) + '</strong></div>' +
      '</div>' +
      '<div class="exercise-card-foot"><span>' + (last ? 'Última: ' + C.formatDateShort(last.date) : 'Aún sin registrar') + '</span>' + miniSparkline(values, exercise.type === 'bodyweight' ? 'var(--orange)' : 'var(--teal)') + '</div>' +
      '</a>';
  }

  function viewStrength() {
    const exercises = C.exerciseListWithStats(state).sort((a, b) => (b.sessions || 0) - (a.sessions || 0) || a.name.localeCompare(b.name, 'es'));
    const custom = exercises.filter((e) => e.custom);
    const totalSessions = new Set(exercises.flatMap((e) => e.record ? e.record.history.map((h) => h.workoutId) : [])).size;
    const totalVolume = C.personalRecords(state.workouts).totalVolumeKg;
    return pageHead({
      kicker: 'ENTRENAMIENTO · FUERZA',
      title: 'Más fuerte,<br><span class="title-soft">serie a serie.</span>',
      subtitle: 'Tus máquinas y ejercicios, con su progresión de peso y repeticiones. Sin compararte con nadie más.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-exercise">' + icon('plus') + 'Nuevo ejercicio</button>'
    }) + trainingSubnav('ejercicios') +
      '<div class="strength-head-row reveal">' +
      metricCard('Ejercicios en tu biblioteca', String(exercises.length), '', (custom.length ? custom.length + ' personalizados' : 'Base lista para empezar'), 'dumbbell', 'dark') +
      metricCard('Sesiones con fuerza', String(totalSessions), '', 'Con al menos un ejercicio', 'chart', 'teal') +
      metricCard('Volumen histórico', C.fmtNumber(C.kgToUnit(totalVolume, wUnit()), 0), C.weightUnitLabel(wUnit()), 'Peso × repeticiones', 'flame', 'orange') +
      '<article class="strength-tip"><span class="mini-label">PROGRESIÓN</span><p>Sube peso o repeticiones cuando completes tus series con buena técnica. No hace falta batir un récord cada día.</p></article>' +
      '</div>' +
      '<div class="library-toolbar reveal">' +
      '<div class="search-field">' + icon('search') + '<input type="search" id="exercise-search" placeholder="Buscar ejercicio…" autocomplete="off" aria-label="Buscar ejercicio" value="' + attrc(ui.exerciseQuery) + '"></div>' +
      '<div class="segmented segmented--compact" role="group" aria-label="Tipo de ejercicio"><button type="button" class="segment' + (ui.exerciseFilter === 'all' ? ' is-active' : '') + '" data-extype="all">Todos</button><button type="button" class="segment' + (ui.exerciseFilter === 'weighted' ? ' is-active' : '') + '" data-extype="weighted">Con peso</button><button type="button" class="segment' + (ui.exerciseFilter === 'bodyweight' ? ' is-active' : '') + '" data-extype="bodyweight">Peso corporal</button></div>' +
      '<select class="select select--compact" id="exercise-muscle" aria-label="Filtrar por grupo muscular"><option value="all">Todos los músculos</option>' + C.MUSCLE_GROUPS.map((g) => '<option value="' + attrc(g) + '"' + (ui.exerciseMuscle === g ? ' selected' : '') + '>' + esc(g) + '</option>').join('') + '</select>' +
      '</div>' +
      '<div class="exercise-grid reveal" id="exercise-grid">' + exercises.map((e) => exerciseCard(e)).join('') + '</div>' +
      '<div class="no-exercise-results" id="no-exercise-results" hidden>' + emptyState({ icon: 'search', title: 'Sin resultados', text: 'Prueba con otro nombre, tipo o grupo muscular.', compact: true }) + '</div>' +
      '<div class="library-foot reveal"><span>' + icon('info') + ' Los ejercicios personalizados son tuyos. Los de base siempre estarán disponibles.</span><button type="button" class="btn btn--ghost btn--small" data-action="open-exercise">' + icon('plus') + 'Añadir máquina o ejercicio</button></div>' +
      pageFooter();
  }

  function drawExerciseChart() {
    const route = parseHash();
    const exercise = exerciseById(route.param);
    const chartEl = $('#exercise-chart');
    if (!exercise || !chartEl) return;
    const history = C.exerciseProgress(state.workouts, exercise.id);
    let points = [];
    if (ui.exerciseChart === 'reps') points = history.map((h) => ({ date: h.date, value: h.reps }));
    else if (ui.exerciseChart === 'volume') points = history.map((h) => ({ date: h.date, value: h.volumeKg }));
    else if (exercise.type === 'bodyweight') points = history.map((h) => ({ date: h.date, value: h.reps }));
    else points = history.map((h) => ({ date: h.date, value: h.bestWeightKg || 0 }));
    const color = ui.exerciseChart === 'volume' ? 'var(--orange)' : ui.exerciseChart === 'reps' ? 'var(--violet)' : 'var(--teal)';
    const formatValue = (v, axis) => ui.exerciseChart === 'volume'
      ? C.fmtNumber(C.kgToUnit(v, wUnit()), 0) + (axis ? '' : ' ' + C.weightUnitLabel(wUnit()))
      : ui.exerciseChart === 'reps' || exercise.type === 'bodyweight'
        ? C.fmtNumber(v, 0) + (axis ? '' : ' reps')
        : C.fmtNumber(C.kgToUnit(v, wUnit()), axis ? 0 : 1) + (axis ? '' : ' ' + C.weightUnitLabel(wUnit()));
    registerChart(chartEl, () => {
      chartEl.innerHTML = chartSvg({ points, width: chartEl.clientWidth || 700, height: 240, color, formatValue, ariaLabel: 'Progresión de ' + exercise.name, emptyText: 'Registra una sesión con este ejercicio para ver la progresión.' });
    });
  }

  function viewExerciseDetail(id) {
    const exercise = exerciseById(id);
    if (!exercise) {
      return pageHead({ kicker: 'ENTRENAMIENTO · FUERZA', title: 'Ejercicio no encontrado', subtitle: 'Puede que se haya eliminado.', actions: '<a class="btn btn--primary" href="#/entrenamiento/ejercicios">' + icon('arrow-left') + 'Volver a fuerza</a>' });
    }
    if (exercise.type === 'bodyweight') ui.exerciseChart = 'reps';
    else if (!['weight', 'volume', 'reps'].includes(ui.exerciseChart)) ui.exerciseChart = 'weight';
    const record = C.personalRecordForExercise(state.workouts, exercise.id);
    const history = record ? record.history.slice().reverse() : [];
    const best = record ? record.bestWeight : null;
    const last = history[0];
    const metrics = exercise.type === 'bodyweight' ? [['reps', 'Repeticiones']] : [['weight', 'Peso'], ['volume', 'Volumen'], ['reps', 'Repes']];
    return pageHead({
      kicker: 'ENTRENAMIENTO · ' + esc(exercise.muscle).toUpperCase(),
      title: esc(exercise.name) + '<span class="title-soft"> · detalle.</span>',
      subtitle: esc(exercise.equipment) + ' · ' + (exercise.type === 'bodyweight' ? 'Ejercicio de peso corporal: progresa con repeticiones.' : 'Ejercicio con peso: controla kilos y repeticiones.'),
      actions: '<a class="btn btn--ghost" href="#/entrenamiento/ejercicios">' + icon('arrow-left') + 'Fuerza</a>' + (exercise.custom ? '<button type="button" class="btn btn--secondary" data-action="edit-exercise" data-id="' + attrc(exercise.id) + '">' + icon('edit') + 'Editar</button>' : '')
    }) + trainingSubnav('ejercicios') +
      '<div class="exercise-detail-grid reveal">' +
      '<article class="exercise-hero">' +
      '<div class="exercise-hero-top"><span class="exercise-glyph exercise-glyph--xl">' + icon('dumbbell') + '</span><div class="exercise-hero-badges"><span class="soft-tag">' + (exercise.type === 'bodyweight' ? 'Peso corporal' : 'Con peso') + '</span><span class="soft-tag">' + esc(exercise.muscle) + '</span><span class="soft-tag">' + esc(exercise.equipment) + '</span></div></div>' +
      '<div class="exercise-hero-stats">' +
      (exercise.type === 'weighted' ? '<div><span>Mejor peso</span><strong>' + (best ? fmtW(best.bestWeightKg) : '—') + '</strong><small>' + (best ? best.bestSet.reps + ' reps · ' + C.formatDateShort(best.date) : 'Sin registros') + '</small></div>' : '<div><span>Mejor sesión</span><strong>' + (record && record.bestReps ? record.bestReps.reps : '—') + '</strong><small>repeticiones</small></div>') +
      '<div><span>1RM estimado</span><strong>' + (record && record.estimated1RM ? fmtW(record.estimated1RM) : '—') + '</strong><small>fórmula de Epley</small></div>' +
      '<div><span>Mejor volumen</span><strong>' + (record && record.bestVolume ? fmtVol(record.bestVolume.volumeKg) : '—') + '</strong><small>' + (record && record.bestVolume ? C.formatDateShort(record.bestVolume.date) : 'sin datos') + '</small></div>' +
      '<div><span>Sesiones</span><strong>' + (record ? record.sessions : 0) + '</strong><small>' + (last ? 'Última ' + C.formatDateShort(last.date) : 'Aún sin registrar') + '</small></div>' +
      '</div></article>' +
      '<aside class="exercise-side card"><span class="mini-label">TU OBJETIVO CON ESTE EJERCICIO</span><h3>Constancia con progresión</h3><p>Intenta mantener la técnica y subir una variable a la vez. Puedes usar el margen de repeticiones como red de seguridad.</p><button type="button" class="btn btn--secondary btn--small btn--full" data-action="open-exercise-goal" data-id="' + attrc(exercise.id) + '">' + icon('target') + 'Crear objetivo de fuerza</button></aside>' +
      '</div>' +
      '<article class="card chart-card reveal"><div class="card-head card-head--chart"><div><span class="mini-label">EVOLUCIÓN DEL EJERCICIO</span><h2>Progresión por sesión</h2></div>' +
      '<div class="segmented segmented--compact" role="group" aria-label="Métrica de progresión">' + metrics.map(([key, label]) => '<button type="button" class="segment' + (ui.exerciseChart === key ? ' is-active' : '') + '" data-exchart="' + key + '">' + label + '</button>').join('') + '</div></div>' +
      '<div class="chart-stage chart-stage--exercise" id="exercise-chart"></div></article>' +
      '<article class="card exercise-history-card reveal"><div class="card-head"><div><span class="mini-label">SERIE A SERIE</span><h2>Historial del ejercicio</h2></div><span class="muted-small">' + history.length + ' ' + plural(history.length, 'sesión', 'sesiones') + '</span></div>' +
      (history.length ? '<div class="exercise-history-table"><div class="exercise-history-head"><span>Fecha</span><span>Sesión</span><span>Mejor set</span><span>Series × reps</span><span>Volumen</span><span></span></div>' +
        history.map((h) => '<div class="exercise-history-row"><span>' + C.formatDateShort(h.date) + '</span><strong>' + esc(h.workoutTitle) + '</strong><span>' + (exercise.type === 'bodyweight' ? h.reps + ' reps' : h.bestSet && h.bestSet.weightKg ? fmtW(h.bestSet.weightKg) + ' × ' + h.bestSet.reps : '—') + '</span><span>' + h.sets + ' × ' + h.reps + '</span><span>' + fmtVol(h.volumeKg) + '</span><a class="icon-btn icon-btn--sm" href="#/entrenamiento/sesion/' + encodeURIComponent(h.workoutId) + '" aria-label="Abrir sesión">' + icon('chevron-right') + '</a></div>').join('') + '</div>' : emptyState({ icon: 'dumbbell', title: 'Todavía no hay series', text: 'Añade este ejercicio a un entrenamiento para empezar a ver fuerza y repeticiones.', compact: true, action: '<a class="btn btn--primary btn--small" href="#/entrenamiento">' + icon('plus') + 'Ir a entrenar</a>' })) +
      '</article>' +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Entrenamiento · cardio
   * ------------------------------------------------------------------ */

  function cardioSessionsForGroup(group) {
    return state.workouts.filter((w) => w.status === 'done' && w.cardio && (group === 'all' || w.cardio.activityGroup === group)).sort((a, b) => a.date.localeCompare(b.date));
  }

  function drawCardioChart() {
    const chartEl = $('#cardio-chart');
    if (!chartEl) return;
    const sessions = cardioSessionsForGroup(ui.cardioGroup);
    const points = sessions.map((w) => ({
      date: w.date,
      value: ui.cardioMetric === 'pace'
        ? (C.paceSecondsPerKm(w.cardio.distanceKm, w.cardio.durationSec) != null ? C.paceSecondsPerKm(w.cardio.distanceKm, w.cardio.durationSec) * (dUnit() === 'mi' ? 1.609344 : 1) : null)
        : C.kmToUnit(w.cardio.distanceKm || 0, dUnit())
    })).filter((p) => p.value != null && p.value > 0);
    const isPace = ui.cardioMetric === 'pace';
    const chartUnit = dUnit();
    const formatValue = (v, axis) => isPace
      ? (Math.floor(v / 60) + ':' + String(Math.round(v % 60)).padStart(2, '0') + (axis ? '' : ' /' + chartUnit))
      : (axis ? C.fmtNumber(v, 0) : fmtD(C.distanceToKm(v, chartUnit), chartUnit, 2));
    registerChart(chartEl, () => {
      chartEl.innerHTML = chartSvg({ points, width: chartEl.clientWidth || 700, height: 250, color: 'var(--orange)', formatValue, zeroFloor: !isPace, ariaLabel: 'Progresión de cardio', emptyText: 'Añade una sesión de cardio para ver la evolución.' });
    });
  }

  function viewCardio() {
    const groups = C.CARDIO_GROUPS.map((g) => ({ group: g, sessions: state.workouts.filter((w) => w.cardio && w.cardio.activityGroup === g).length })).filter((g) => g.sessions > 0);
    const sessions = cardioSessionsForGroup(ui.cardioGroup).slice().reverse();
    const done = sessions.filter((w) => w.status === 'done');
    const totalDistance = done.reduce((s, w) => s + (w.cardio.distanceKm || 0), 0);
    const totalTime = done.reduce((s, w) => s + (w.cardio.durationSec || 0), 0);
    const longest = done.slice().sort((a, b) => (b.cardio.distanceKm || 0) - (a.cardio.distanceKm || 0))[0];
    const paceSessions = done.filter((w) => w.cardio.distanceKm && w.cardio.durationSec);
    const bestPace = paceSessions.slice().sort((a, b) => C.paceSecondsPerKm(a.cardio.distanceKm, a.cardio.durationSec) - C.paceSecondsPerKm(b.cardio.distanceKm, b.cardio.durationSec))[0];
    return pageHead({
      kicker: 'ENTRENAMIENTO · CARDIO',
      title: 'Kilómetros que<br><span class="title-soft">suman de verdad.</span>',
      subtitle: 'Correr en cinta o al aire libre, caminar, bici, natación… Con ritmo, tiempo y distancia en tus unidades.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-cardio">' + icon('plus') + 'Nueva sesión</button><button type="button" class="btn btn--ghost btn--desktop" data-action="open-strava-import">' + icon('upload') + 'Importar Strava</button>'
    }) + trainingSubnav('cardio') +
      (!state.workouts.some((w) => w.cardio) ? '<div class="cardio-empty reveal">' +
        '<div class="cardio-empty-visual"><span class="run-line"></span>' + icon('run') + '<span class="run-distance">10K</span></div>' +
        '<span class="mini-label">CARDIO SIN COMPLICACIONES</span><h2>El cronómetro empieza<br>cuando tú digas.</h2><p>Registra una salida a pie, una sesión de cinta, bici o natación. Calculamos ritmo medio, velocidad y duración automáticamente.</p>' +
        '<div class="empty-actions"><button type="button" class="btn btn--primary" data-action="open-cardio">' + icon('plus') + 'Añadir primera sesión</button><button type="button" class="btn btn--ghost" data-action="open-strava-import">' + icon('upload') + 'Importar desde Strava</button></div>' +
        '<small>' + icon('lock') + ' También puedes importar el CSV o GPX de tu cuenta de Strava.</small></div>' :
        '<div class="cardio-filters reveal"><div class="group-chips"><button type="button" class="group-chip' + (ui.cardioGroup === 'all' ? ' is-active' : '') + '" data-cardio-group="all">' + icon('activity') + 'Todo el cardio</button>' + groups.map((g) => '<button type="button" class="group-chip' + (ui.cardioGroup === g.group ? ' is-active' : '') + '" data-cardio-group="' + attrc(g.group) + '">' + icon(activityIcon(g.group)) + esc(g.group) + ' <small>' + g.sessions + '</small></button>').join('') + '</div><div class="cardio-actions"><button type="button" class="btn btn--secondary btn--small" data-action="open-strava-import">' + icon('upload') + 'Strava</button><button type="button" class="btn btn--primary btn--small" data-action="open-cardio">' + icon('plus') + 'Añadir</button></div></div>' +
        '<div class="metric-strip metric-strip--four reveal">' +
        metricCard('Distancia total', C.fmtNumber(C.kmToUnit(totalDistance, dUnit()), 1), C.distanceUnitLabel(dUnit()), fmtTime(totalTime) + ' en movimiento', 'route', 'orange') +
        metricCard('Salidas', String(done.length), '', ui.cardioGroup === 'all' ? 'Todas las disciplinas' : esc(ui.cardioGroup), 'run') +
        metricCard('Salida más larga', longest ? C.fmtNumber(C.kmToUnit(longest.cardio.distanceKm, longest.cardio.distanceUnit || dUnit()), 2) : '—', longest ? C.distanceUnitLabel(longest.cardio.distanceUnit || dUnit()) : '', longest ? C.formatDateShort(longest.date) : 'Sin datos', 'trophy', 'dark') +
        metricCard('Mejor ritmo', bestPace ? C.formatPace(bestPace.cardio.distanceKm, bestPace.cardio.durationSec, bestPace.cardio.distanceUnit || dUnit()) : '—', '', bestPace ? bestPace.cardio.activity : 'Sin datos', 'zap', 'teal') +
        '</div>' +
        '<article class="card chart-card reveal"><div class="card-head card-head--chart"><div><span class="mini-label">PROGRESIÓN CARDIO</span><h2>' + (ui.cardioMetric === 'pace' ? 'Ritmo por sesión' : 'Distancia por sesión') + '</h2></div><div class="segmented segmented--compact" role="group" aria-label="Métrica de cardio"><button type="button" class="segment' + (ui.cardioMetric === 'distance' ? ' is-active' : '') + '" data-cardio-metric="distance">Distancia</button><button type="button" class="segment' + (ui.cardioMetric === 'pace' ? ' is-active' : '') + '" data-cardio-metric="pace">Ritmo</button></div></div><div class="chart-stage" id="cardio-chart"></div></article>' +
        '<div class="cardio-bottom reveal"><article class="card cardio-history"><div class="card-head"><div><span class="mini-label">SALIDAS</span><h2>Tus sesiones de cardio</h2></div><span class="muted-small">' + sessions.length + ' ' + plural(sessions.length, 'sesión', 'sesiones') + '</span></div>' + (sessions.length ? '<div class="cardio-session-list">' + sessions.map((w) => {
          const c = w.cardio;
          return '<a class="cardio-session" href="#/entrenamiento/sesion/' + encodeURIComponent(w.id) + '"><span class="cardio-session-icon">' + icon(activityIcon(c.activityGroup)) + '</span><div class="cardio-session-main"><strong>' + esc(c.activity) + '</strong><small>' + C.formatDateShort(w.date) + (w.title && !w.title.includes(C.formatDateShort(w.date)) ? ' · ' + esc(w.title) : '') + '</small></div><div class="cardio-session-stat"><span>' + fmtD(c.distanceKm, c.distanceUnit || dUnit()) + '</span><small>' + fmtTime(c.durationSec) + '</small></div><div class="cardio-session-stat"><span>' + C.formatPace(c.distanceKm, c.durationSec, c.distanceUnit || dUnit()) + '</span><small>ritmo medio</small></div>' + icon('chevron-right') + '</a>';
        }).join('') + '</div>' : emptyState({ icon: 'run', title: 'Sin sesiones en este grupo', text: 'Cambia el filtro o añade una nueva salida.', compact: true })) + '</article>' +
        '<aside class="cardio-side"><article class="strava-card"><div class="strava-badge"><span class="strava-mark">S</span><span>STRAVA</span></div><h3>Tu Strava,<br>en tu historial.</h3><p>Exporta tus actividades desde Strava y súbelas aquí. Aceptamos el CSV de tu cuenta, GPX de rutas y JSON de actividades.</p><button type="button" class="btn btn--lime btn--small btn--full" data-action="open-strava-import">' + icon('upload') + 'Importar actividades</button><small>Importación manual y local, sin conectar cuentas.</small></article>' +
        '<article class="card cardio-tip"><span class="mini-label">BUENAS PRÁCTICAS</span><ul class="check-list"><li>' + icon('check') + 'Calienta 5–10 min antes de exigir el ritmo.</li><li>' + icon('check') + 'Compite contra tu promedio, no contra un solo día.</li><li>' + icon('check') + 'Combina sesiones suaves y de calidad.</li></ul></article></aside></div>') +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Entrenamiento · objetivos
   * ------------------------------------------------------------------ */

  function trainingGoalIcon(kind) {
    if (kind === 'distance') return 'route';
    if (kind === 'duration') return 'clock';
    if (kind === 'exercise_weight') return 'dumbbell';
    return 'calendar';
  }

  function trainingGoalCard(goalProgress) {
    const p = goalProgress;
    const display = C.trainingGoalDisplay(p, state, dUnit(), wUnit());
    const g = p.goal;
    return '<article class="training-goal-card">' +
      '<div class="training-goal-top"><span class="goal-kind-icon">' + icon(trainingGoalIcon(g.kind)) + '</span><div><span class="mini-label">' + esc(goalPeriodLabel(g.period)) + '</span><h3>' + esc(g.title) + '</h3></div><div class="goal-actions"><button type="button" class="icon-btn icon-btn--sm" data-action="edit-goal" data-id="' + attrc(g.id) + '" aria-label="Editar objetivo">' + icon('edit') + '</button><button type="button" class="icon-btn icon-btn--sm icon-btn--danger" data-action="delete-goal" data-id="' + attrc(g.id) + '" aria-label="Eliminar objetivo">' + icon('trash') + '</button></div></div>' +
      '<div class="training-goal-main">' + ring(p.percentage, { size: 112, stroke: 9, label: p.reached ? 'completado' : 'del objetivo' }) +
      '<div class="training-goal-values"><div class="goal-progress-numbers"><strong>' + display.current + '</strong><span>/ ' + display.target + '</span></div><p>' + esc(p.label) + (p.reached ? ' · ¡objetivo cumplido!' : ' · quedan ' + p.daysLeft + ' ' + plural(p.daysLeft, 'día')) + '</p>' + progressBar(p.progress, p.reached ? 'lime' : 'orange') + (p.remaining > 0 ? '<small>Necesitas ' + formatGoalPace(p) + ' para llegar.</small>' : '<small>Meta alcanzada. Puedes subir el listón cuando quieras.</small>') + '</div></div>' +
      '</article>';
  }

  function goalPeriodLabel(period) {
    return period === 'week' ? 'ESTA SEMANA' : period === 'month' ? 'ESTE MES' : 'ESTE AÑO';
  }

  function formatGoalPace(p) {
    const g = p.goal;
    if (g.kind === 'distance') return C.formatDistance(C.distanceToKm(p.paceNeeded, g.displayUnit || 'km'), g.displayUnit || 'km') + ' / semana';
    if (g.kind === 'duration') return C.formatDuration(p.paceNeeded * 60) + ' / semana';
    if (g.kind === 'exercise_weight') return fmtW(p.paceNeeded) + ' / semana';
    return C.fmtNumber(p.paceNeeded, 1) + ' sesiones / semana';
  }

  function viewTrainingGoals() {
    const progresses = state.goals.filter((g) => !g.archived).map((g) => C.trainingGoalProgress(g, state, C.todayISO(), state.settings.weekStartsOn)).filter(Boolean);
    const body = bodyGoal();
    return pageHead({
      kicker: 'ENTRENAMIENTO · OBJETIVOS',
      title: 'Metas que se<br><span class="title-soft">pueden medir.</span>',
      subtitle: 'Distancia, tiempo, número de sesiones o kilos en un ejercicio. Se reinician cada semana, mes o año.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-training-goal">' + icon('plus') + 'Nuevo objetivo</button>'
    }) + trainingSubnav('objetivos') +
      (progresses.length ? '<div class="training-goals-grid reveal">' + progresses.map(trainingGoalCard).join('') + '</div>' : '<div class="card training-goals-empty reveal">' + emptyState({ icon: 'target', title: 'Pon una meta concreta', text: 'Por ejemplo: correr 25 km a la semana, entrenar 4 días o llegar a 100 kg en press banca.', action: '<button type="button" class="btn btn--primary btn--small" data-action="open-training-goal">' + icon('plus') + 'Crear primer objetivo</button>' }) + '<div class="goal-ideas"><span>Correr 10 km / semana</span><span>Entrenar 4 días / semana</span><span>Nadar 5 km / mes</span><span>Press banca 100 kg</span></div></div>') +
      '<div class="goals-bottom-grid reveal">' +
      '<article class="card goal-help-card"><span class="mini-label">CÓMO SE CALCULA</span><h2>Un objetivo vivo</h2><p>Los objetivos deportivos miran solo el periodo en curso. Cada lunes (o el día que empieza tu semana) la barra vuelve a cero y la meta sigue esperándote.</p><ul class="check-list"><li>' + icon('check') + 'Distancia: suma los km del grupo elegido.</li><li>' + icon('check') + 'Tiempo: suma la duración de las sesiones de cardio.</li><li>' + icon('check') + 'Sesiones: cuenta entrenamientos completados.</li><li>' + icon('check') + 'Fuerza: mejor serie del ejercicio en el periodo.</li></ul></article>' +
      '<article class="card goal-body-cross"><span class="mini-label">TAMBIÉN TE PUEDE INTERESAR</span><h2>Objetivo corporal</h2>' + (body ? '<p>Ahora vas por el <strong>' + Math.round((body.progress || 0) * 100) + '%</strong> de tu meta de ' + esc(body.metricLabel.toLowerCase()) + '.</p><div class="cross-goal-inline">' + ring(body.progress || 0, { size: 82, stroke: 7 }) + '<div><strong>' + metricRawDisplay(body.metric, body.currentValue) + ' → ' + metricRawDisplay(body.metric, body.targetValue) + '</strong><span>' + esc(body.statusLabel) + ' · ' + (body.daysLeft >= 0 ? body.daysLeft + ' días' : 'fecha superada') + '</span></div></div><a class="btn btn--secondary btn--small" href="#/perfil/objetivos">Ver objetivo corporal ' + icon('arrow-right') + '</a>' : '<p>Aún no tienes un objetivo de peso, grasa o músculo.</p><a class="btn btn--secondary btn--small" href="#/perfil/objetivos">Crear objetivo corporal ' + icon('arrow-right') + '</a>') + '</article>' +
      '</div>' +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Entrenamiento · récords
   * ------------------------------------------------------------------ */

  function viewRecords() {
    const records = C.personalRecords(state.workouts);
    const cardio = C.cardioRecords(state.workouts, state.settings.weekStartsOn);
    const filteredCardio = ui.recordsGroup === 'all' ? cardio : cardio.filter((c) => c.group === ui.recordsGroup);
    const groupsWithData = cardio.map((c) => c.group);
    return pageHead({
      kicker: 'ENTRENAMIENTO · RÉCORDS',
      title: 'Tus mejores días,<br><span class="title-soft">en un solo sitio.</span>',
      subtitle: 'La marca que ya has conseguido. No es una comparación con nadie: es tu historia.',
      actions: '<button type="button" class="btn btn--ghost" data-action="open-workout">' + icon('plus') + 'Sumar otra sesión</button>'
    }) + trainingSubnav('records') +
      (!records.totalSessions ? '<div class="card records-empty reveal">' + emptyState({ icon: 'trophy', title: 'El primer récord está a una sesión', text: 'Cuando completes un entrenamiento, tus mejores pesos, distancias y semanas aparecerán aquí.', action: '<button type="button" class="btn btn--primary btn--small" data-action="open-workout">' + icon('plus') + 'Crear entrenamiento</button>' }) + '</div>' :
      '<article class="records-hero reveal"><div class="records-hero-copy"><span class="mini-label mini-label--light">TU HISTORIAL EN CIFRAS</span><h2>Lo que ya has<br>construido.</h2><p>Récords personales calculados a partir de tus sesiones completadas.</p></div><div class="records-hero-stats"><div><span>Sesiones</span><strong>' + records.totalSessions + '</strong></div><div><span>Peso total movido</span><strong>' + C.fmtNumber(C.kgToUnit(records.totalVolumeKg, wUnit()), 0) + '<small>' + C.weightUnitLabel(wUnit()) + '</small></strong></div><div><span>Distancia total</span><strong>' + C.fmtNumber(C.kmToUnit(records.totalDistanceKm, dUnit()), 1) + '<small>' + C.distanceUnitLabel(dUnit()) + '</small></strong></div><div><span>Tiempo</span><strong>' + C.fmtNumber(records.totalMinutes, 0) + '<small>min</small></strong></div></div><span class="records-hero-icon" aria-hidden="true">' + icon('trophy') + '</span></article>' +

      '<div class="records-layout reveal">' +
      '<article class="card strength-records-card"><div class="card-head"><div><span class="mini-label">FUERZA</span><h2>Récords por ejercicio</h2></div><span class="muted-small">Mejor marca</span></div>' +
      (records.strength.length ? '<div class="strength-records-list">' + records.strength.slice(0, 8).map((r, i) => {
        const best = r.bestWeight;
        const repsRecord = r.bestReps;
        if (!best && !repsRecord) return '';
        return '<a class="strength-record-row" href="#/entrenamiento/ejercicios/' + encodeURIComponent(r.exerciseId) + '"><span class="record-rank">' + String(i + 1).padStart(2, '0') + '</span><div class="record-exercise"><strong>' + esc(r.name) + '</strong><small>' + C.formatDateShort(best ? best.date : repsRecord.date) + ' · ' + (best && best.bestSet ? best.bestSet.reps + ' reps' : 'peso corporal') + '</small></div><div class="record-weight"><strong>' + (best ? fmtW(best.bestWeightKg) : repsRecord.reps + ' reps') + '</strong><small>' + (best && r.estimated1RM ? '1RM ≈ ' + fmtW(r.estimated1RM) : (best ? '' : 'mejor sesión')) + '</small></div>' + icon('chevron-right') + '</a>';
      }).join('') + '</div>' : '<p class="muted">Aún no hay series con peso registradas.</p>') +
      '</article>' +
      '<aside class="record-days"><article class="record-day-card record-day-card--dark"><span class="mini-label mini-label--light">MEJOR DÍA POR SESIONES</span><strong>' + (records.bestWorkoutDay ? records.bestWorkoutDay.sessions : '—') + '</strong><span>' + (records.bestWorkoutDay ? C.formatDate(records.bestWorkoutDay.date, 'long') : 'Aún sin datos') + '</span></article>' +
      '<article class="record-day-card"><span class="mini-label">MEJOR DÍA DE FUERZA</span><strong>' + (records.bestVolumeDay ? fmtVol(records.bestVolumeDay.volumeKg) : '—') + '</strong><span>' + (records.bestVolumeDay ? C.formatDate(records.bestVolumeDay.date, 'long') : 'Aún sin datos') + '</span></article>' +
      '<article class="record-day-card"><span class="mini-label">MEJOR DÍA DE CARDIO</span><strong>' + (records.bestDistanceDay ? fmtD(records.bestDistanceDay.distanceKm) : '—') + '</strong><span>' + (records.bestDistanceDay ? C.formatDate(records.bestDistanceDay.date, 'long') : 'Aún sin datos') + '</span></article></aside>' +
      '</div>' +

      '<article class="card cardio-records-card reveal"><div class="card-head card-head--chart"><div><span class="mini-label">CARDIO</span><h2>Mejores marcas por disciplina</h2></div><div class="group-chips group-chips--small"><button type="button" class="group-chip' + (ui.recordsGroup === 'all' ? ' is-active' : '') + '" data-records-group="all">Todas</button>' + groupsWithData.map((g) => '<button type="button" class="group-chip' + (ui.recordsGroup === g ? ' is-active' : '') + '" data-records-group="' + attrc(g) + '">' + esc(g) + '</button>').join('') + '</div></div>' +
      (filteredCardio.length ? filteredCardio.map((c) => '<section class="cardio-record-group"><div class="cardio-group-head"><span class="cardio-group-icon">' + icon(activityIcon(c.group)) + '</span><div><h3>' + esc(c.group) + '</h3><small>' + c.sessions + ' ' + plural(c.sessions, 'salida') + ' · ' + C.fmtNumber(C.kmToUnit(c.totalDistanceKm, dUnit()), 1) + ' ' + C.distanceUnitLabel(dUnit()) + ' acumulados</small></div></div>' +
        '<div class="cardio-record-grid">' +
        '<div class="record-tile"><span>' + icon('route') + 'Salida más larga</span><strong>' + (c.longest ? fmtD(c.longest.distanceKm) : '—') + '</strong><small>' + (c.longest ? C.formatDateShort(c.longest.date) + ' · ' + esc(c.longest.activity) : '') + '</small></div>' +
        '<div class="record-tile"><span>' + icon('zap') + 'Mejor ritmo</span><strong>' + (c.fastestPace ? C.formatPace(c.fastestPace.distanceKm, c.fastestPace.durationSec, dUnit()) : '—') + '</strong><small>' + (c.fastestPace ? C.formatDateShort(c.fastestPace.date) + ' · ' + fmtD(c.fastestPace.distanceKm) : '') + '</small></div>' +
        '<div class="record-tile"><span>' + icon('clock') + 'Más tiempo</span><strong>' + (c.longestDuration ? fmtTime(c.longestDuration.durationSec) : '—') + '</strong><small>' + (c.longestDuration ? C.formatDateShort(c.longestDuration.date) : '') + '</small></div>' +
        '<div class="record-tile"><span>' + icon('calendar') + 'Mejor día</span><strong>' + (c.bestDay ? fmtD(c.bestDay.distanceKm) : '—') + '</strong><small>' + (c.bestDay ? C.formatDateShort(c.bestDay.key) : '') + '</small></div>' +
        '<div class="record-tile"><span>' + icon('calendar') + 'Mejor semana</span><strong>' + (c.bestWeek ? fmtD(c.bestWeek.distanceKm) : '—') + '</strong><small>' + (c.bestWeek ? C.periodLabel('week', c.bestWeek.key) : '') + '</small></div>' +
        '<div class="record-tile"><span>' + icon('trophy') + 'Mejor mes</span><strong>' + (c.bestMonth ? fmtD(c.bestMonth.distanceKm) : '—') + '</strong><small>' + (c.bestMonth ? C.periodLabel('month', c.bestMonth.key) : '') + '</small></div>' +
        '</div></section>').join('') : emptyState({ icon: 'run', title: 'Sin récords de cardio todavía', text: 'Registra una salida o importa tu historial de Strava para empezar a llenar esta vitrina.', compact: true })) +
      '</article>' +
      '<p class="records-note reveal">' + icon('info') + ' Los récords se recalculan automáticamente al editar o eliminar entrenamientos. El 1RM es una estimación (Epley) y no sustituye una prueba real.</p>') +
      pageFooter();
  }

  /* ------------------------------------------------------------------ *
   * Entrenamiento · sesión
   * ------------------------------------------------------------------ */

  function viewSession(id) {
    const workout = workoutById(id);
    if (!workout) {
      return pageHead({ kicker: 'ENTRENAMIENTO', title: 'Sesión no encontrada', subtitle: 'Puede que se haya eliminado o que el enlace no sea correcto.', actions: '<a class="btn btn--primary" href="#/entrenamiento/historial">' + icon('arrow-left') + 'Volver al historial</a>' }) + pageFooter();
    }
    const isCardio = workout.type === 'cardio';
    const volume = C.workoutVolume(workout);
    const sets = C.workoutSets(workout);
    const reps = C.workoutReps(workout);
    const exercises = workout.exercises || [];
    const distance = C.workoutDistanceKm(workout);
    return '<div class="session-page">' +
      '<div class="back-row reveal"><a class="back-link" href="#/entrenamiento/historial">' + icon('arrow-left') + 'Historial</a><span class="back-divider"></span><span>' + C.formatDate(workout.date, 'long') + '</span></div>' +
      '<article class="session-hero session-hero--' + esc(workout.type) + ' reveal">' +
      '<div class="session-hero-copy"><div class="session-tags">' + typeBadge(workout.type) + statusBadge(workout.status) + (workout.cardio && workout.cardio.source === 'strava' ? '<span class="soft-tag soft-tag--strava">Strava</span>' : '') + '</div><h1>' + esc(workout.title) + '</h1><p>' + esc(workoutSummaryLine(workout)) + '</p>' +
      '<div class="session-hero-actions"><button type="button" class="btn btn--lime" data-action="toggle-workout" data-id="' + attrc(workout.id) + '">' + icon(workout.status === 'done' ? 'check-circle' : 'check') + (workout.status === 'done' ? 'Marcar como planificado' : 'Marcar como hecho') + '</button><button type="button" class="btn btn--dark-ghost" data-action="edit-workout" data-id="' + attrc(workout.id) + '">' + icon('edit') + 'Editar datos</button><button type="button" class="icon-btn icon-btn--danger-on-dark" data-action="delete-workout" data-id="' + attrc(workout.id) + '" aria-label="Eliminar entrenamiento">' + icon('trash') + '</button></div></div>' +
      '<div class="session-hero-stats">' +
      (isCardio ? '<div><span>Distancia</span><strong>' + fmtD(distance, workout.cardio.distanceUnit || dUnit()) + '</strong></div><div><span>Tiempo</span><strong>' + fmtTime(workout.cardio.durationSec) + '</strong></div><div><span>Ritmo medio</span><strong>' + C.formatPace(workout.cardio.distanceKm, workout.cardio.durationSec, workout.cardio.distanceUnit || dUnit()) + '</strong></div><div><span>Desnivel</span><strong>' + (workout.cardio.elevationM != null ? C.fmtNumber(workout.cardio.elevationM, 0) + ' m' : '—') + '</strong></div>'
        : '<div><span>Volumen</span><strong>' + fmtVol(volume, workout.weightUnit) + '</strong></div><div><span>Series</span><strong>' + sets + '</strong></div><div><span>Repeticiones</span><strong>' + reps + '</strong></div><div><span>Duración</span><strong>' + (workout.durationMin ? workout.durationMin + ' min' : '—') + '</strong></div>') +
      '</div></article>' +

      '<div class="session-detail-layout reveal">' +
      '<div class="session-detail-main">' +
      (isCardio ? cardioEditorCard(workout) : workout.type === 'strength' ? strengthEditor(workout) : customWorkoutEditor(workout)) +
      '</div>' +
      '<aside class="session-detail-side">' +
      '<article class="card session-meta-card"><div class="card-head"><div><span class="mini-label">DETALLES</span><h2>La letra pequeña</h2></div></div>' +
      '<form id="session-meta-form" data-id="' + attrc(workout.id) + '">' +
      '<label class="field"><span>Duración total (min)</span><input class="input" type="number" name="durationMin" inputmode="numeric" min="0" max="1440" step="1" value="' + (workout.durationMin || '') + '" placeholder="Ej. 60"></label>' +
      '<label class="field"><span>Notas de la sesión</span><textarea class="textarea" name="notes" rows="4" placeholder="Sensaciones, técnica, molestias…">' + esc(workout.notes) + '</textarea></label>' +
      '<button class="btn btn--secondary btn--full btn--small" type="submit">' + icon('check') + 'Guardar detalles</button>' +
      '</form></article>' +
      '<article class="card session-summary-card"><span class="mini-label">RESUMEN</span><div class="summary-stats"><div><span>Tipo</span><strong>' + esc(workout.type === 'strength' ? 'Fuerza' : workout.type === 'cardio' ? 'Cardio' : workout.type === 'mobility' ? 'Movilidad' : 'Personalizado') + '</strong></div><div><span>Fecha</span><strong>' + C.formatDateShort(workout.date) + '</strong></div><div><span>Estado</span><strong>' + (workout.status === 'done' ? 'Hecho' : 'Planificado') + '</strong></div><div><span>Ejercicios</span><strong>' + exercises.length + '</strong></div></div></article>' +
      '<p class="session-tip">' + icon('sparkles') + (workout.status === 'planned' ? 'Este es tu plan. Puedes ajustar pesos y repeticiones y marcar la sesión como hecha cuando termines.' : 'Sesión guardada. Si cambias una serie, tus récords se recalculan al instante.') + '</p>' +
      '</aside>' +
      '</div></div>' + pageFooter();
  }

  function strengthEditor(workout) {
    return '<article class="card strength-editor"><div class="card-head"><div><span class="mini-label">TRABAJO DE FUERZA</span><h2>Ejercicios y series</h2></div><button type="button" class="btn btn--primary btn--small" data-action="add-session-exercise" data-id="' + attrc(workout.id) + '">' + icon('plus') + 'Añadir ejercicio</button></div>' +
      ((workout.exercises || []).length ? '<div class="session-exercise-list">' + workout.exercises.map((exercise, index) => sessionExerciseBlock(exercise, workout, index)).join('') + '</div>' : emptyState({ icon: 'dumbbell', title: 'Añade tu primer ejercicio', text: 'Elige de tu biblioteca o crea una máquina/ejercicio nuevo. Después apunta peso y repeticiones.', action: '<button type="button" class="btn btn--primary btn--small" data-action="add-session-exercise" data-id="' + attrc(workout.id) + '">' + icon('plus') + 'Añadir ejercicio</button>' })) +
      '<div class="add-exercise-foot"><button type="button" class="btn btn--ghost btn--full" data-action="add-session-exercise" data-id="' + attrc(workout.id) + '">' + icon('plus') + 'Añadir otro ejercicio</button></div></article>';
  }

  function sessionExerciseBlock(exercise, workout, index) {
    const volume = C.workoutExerciseVolume(exercise);
    const unit = workout.weightUnit || wUnit();
    const unitLabel = C.weightUnitLabel(unit);
    return '<section class="session-exercise" data-exercise="' + attrc(exercise.id) + '">' +
      '<header class="session-exercise-head"><span class="exercise-index">' + String(index + 1).padStart(2, '0') + '</span><div class="session-exercise-title"><h3>' + esc(exercise.name) + '</h3><p>' + (exercise.type === 'bodyweight' ? 'Peso corporal' : esc(exercise.equipment || 'Con peso')) + (exercise.muscle ? ' · ' + esc(exercise.muscle) : '') + '</p></div><div class="session-exercise-meta"><span>' + exercise.sets.length + ' series</span><span>' + fmtVol(volume, unit) + ' vol.</span></div><button type="button" class="icon-btn icon-btn--sm icon-btn--danger" data-action="remove-session-exercise" data-id="' + attrc(workout.id) + '" data-exercise="' + attrc(exercise.id) + '" aria-label="Quitar ejercicio">' + icon('trash') + '</button></header>' +
      '<div class="set-table' + (exercise.type === 'bodyweight' ? ' set-table--bodyweight' : '') + '">' +
      '<div class="set-head"><span>#</span>' + (exercise.type === 'weighted' ? '<span>Peso (' + unitLabel + ')</span>' : '') + '<span>Reps</span><span>RPE</span><span>Volumen</span><span></span></div>' +
      (exercise.sets.length ? exercise.sets.map((set, i) => {
        const weightDisplay = set.weightKg != null ? inputNum(C.kgToUnit(set.weightKg, unit), 2) : '';
        const setVolume = exercise.type === 'bodyweight' ? 0 : (set.weightKg || 0) * (set.reps || 0);
        return '<div class="set-row" data-set="' + attrc(set.id) + '"><span class="set-number">' + (i + 1) + '</span>' +
          (exercise.type === 'weighted' ? '<label class="set-input-wrap"><span class="mobile-label">Peso</span><input class="set-input" type="number" inputmode="decimal" step="0.5" min="0" data-set-field="weightKg" data-workout="' + attrc(workout.id) + '" data-exercise="' + attrc(exercise.id) + '" data-set="' + attrc(set.id) + '" value="' + weightDisplay + '" placeholder="' + unitLabel + '"></label>' : '') +
          '<label class="set-input-wrap"><span class="mobile-label">Reps</span><input class="set-input" type="number" inputmode="numeric" step="1" min="0" data-set-field="reps" data-workout="' + attrc(workout.id) + '" data-exercise="' + attrc(exercise.id) + '" data-set="' + attrc(set.id) + '" value="' + (set.reps || '') + '" placeholder="reps"></label>' +
          '<label class="set-input-wrap"><span class="mobile-label">RPE</span><input class="set-input set-input--rpe" type="number" inputmode="decimal" step="0.5" min="1" max="10" data-set-field="rpe" data-workout="' + attrc(workout.id) + '" data-exercise="' + attrc(exercise.id) + '" data-set="' + attrc(set.id) + '" value="' + (set.rpe || '') + '" placeholder="1–10"></label>' +
          '<span class="set-volume">' + (exercise.type === 'weighted' ? fmtVol(setVolume, unit) : '—') + '</span>' +
          '<button type="button" class="icon-btn icon-btn--sm" data-action="delete-set" data-workout="' + attrc(workout.id) + '" data-exercise="' + attrc(exercise.id) + '" data-set="' + attrc(set.id) + '" aria-label="Eliminar serie">' + icon('x') + '</button></div>';
      }).join('') : '<p class="set-empty">Todavía no hay series. Añade la primera abajo.</p>') +
      '</div>' +
      '<div class="set-add-row"><button type="button" class="btn btn--small btn--secondary" data-action="add-set" data-workout="' + attrc(workout.id) + '" data-exercise="' + attrc(exercise.id) + '">' + icon('plus') + 'Añadir serie</button><span>Los cambios se guardan al salir del campo.</span></div>' +
      '</section>';
  }

  function cardioEditorCard(workout) {
    const c = workout.cardio || {};
    const unit = c.distanceUnit || dUnit();
    const distanceDisplay = c.distanceKm != null ? inputNum(C.kmToUnit(c.distanceKm, unit), 2) : '';
    return '<article class="card cardio-editor"><div class="card-head"><div><span class="mini-label">SESIÓN DE CARDIO</span><h2>Datos de la actividad</h2></div>' + (c.source === 'strava' ? '<span class="soft-tag soft-tag--strava">Importado de Strava</span>' : '') + '</div>' +
      '<form id="session-cardio-form" data-id="' + attrc(workout.id) + '">' +
      '<div class="form-grid form-grid--2">' +
      '<label class="field"><span>Actividad</span><select class="select" name="activity">' + C.ACTIVITY_PRESETS.map((a) => '<option value="' + attrc(a.name) + '" data-group="' + attrc(a.group) + '"' + ((c.activity || '') === a.name ? ' selected' : '') + '>' + esc(a.name) + '</option>').join('') + '</select></label>' +
      '<label class="field"><span>Distancia</span><div class="input-affix"><input class="input" name="distance" type="number" inputmode="decimal" step="0.01" min="0" value="' + distanceDisplay + '" placeholder="0,00"><select class="affix-select" name="distanceUnit" aria-label="Unidad de distancia"><option value="km"' + (unit === 'km' ? ' selected' : '') + '>km</option><option value="mi"' + (unit === 'mi' ? ' selected' : '') + '>mi</option><option value="m"' + (unit === 'm' ? ' selected' : '') + '>m</option></select></div></label>' +
      '<label class="field"><span>Duración</span><input class="input" name="duration" type="text" inputmode="numeric" value="' + (c.durationSec ? C.formatDuration(c.durationSec) : '') + '" placeholder="HH:MM:SS o 45:00"><small>Puedes escribir 45:30 (min:seg) o 1:10:00.</small></label>' +
      '<label class="field"><span>Desnivel positivo (m)</span><input class="input" name="elevation" type="number" inputmode="decimal" step="1" min="0" value="' + (c.elevationM != null ? c.elevationM : '') + '" placeholder="0"></label>' +
      '<label class="field"><span>Frecuencia cardiaca media</span><input class="input" name="avgHr" type="number" inputmode="numeric" min="30" max="250" value="' + (c.avgHr || '') + '" placeholder="ppm"></label>' +
      '<label class="field"><span>Frecuencia cardiaca máxima</span><input class="input" name="maxHr" type="number" inputmode="numeric" min="30" max="250" value="' + (c.maxHr || '') + '" placeholder="ppm"></label>' +
      '<label class="field"><span>Calorías</span><input class="input" name="calories" type="number" inputmode="numeric" min="0" value="' + (c.calories || '') + '" placeholder="kcal"></label>' +
      '<label class="field"><span>Inclinación media (%)</span><input class="input" name="inclinePct" type="number" inputmode="decimal" step="0.1" value="' + (c.inclinePct != null ? c.inclinePct : '') + '" placeholder="Solo cinta"></label>' +
      '<label class="field"><span>Ritmo medio calculado</span><div class="readonly-pill">' + (c.distanceKm && c.durationSec ? C.formatPace(c.distanceKm, c.durationSec, unit) : 'Se calcula al guardar') + '</div></label>' +
      '<label class="field"><span>Velocidad media calculada</span><div class="readonly-pill">' + (c.distanceKm && c.durationSec ? C.formatSpeed(C.speedKmh(c.distanceKm, c.durationSec), unit) : 'Se calcula al guardar') + '</div></label>' +
      '</div>' +
      '<div class="form-actions"><button type="submit" class="btn btn--primary">' + icon('check') + 'Guardar datos del cardio</button></div>' +
      '</form></article>';
  }

  function customWorkoutEditor(workout) {
    return '<article class="card custom-editor"><div class="card-head"><div><span class="mini-label">' + esc((workout.customLabel || (workout.type === 'mobility' ? 'Movilidad' : 'Entrenamiento personalizado')).toUpperCase()) + '</span><h2>Tu sesión, a tu manera</h2></div>' + icon('sparkles') + '</div><p class="muted">Este tipo de sesión no calcula series ni distancia, pero puedes anotar la duración y las sensaciones en los detalles de la derecha.</p><div class="custom-placeholder">' + icon('heart') + '<div><strong>Lo importante es que te muevas.</strong><span>Registra lo que necesites para recordar la sesión.</span></div></div></article>';
  }

  /* ------------------------------------------------------------------ *
   * Ajustes
   * ------------------------------------------------------------------ */

  function viewSettings() {
    const installed = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone;
    const birth = state.profile.birthDate;
    const age = ageFromBirth(birth);
    return pageHead({
      kicker: 'AJUSTES',
      title: 'Tu app,<br><span class="title-soft">a tu manera.</span>',
      subtitle: 'Unidades, apariencia y copias de seguridad. Todo funciona en local y sin cuentas.',
      actions: '<button type="button" class="btn btn--primary" data-action="open-profile">' + icon('user') + 'Editar perfil</button>'
    }) +
      '<div class="settings-grid reveal">' +
      '<section class="settings-column">' +
      '<article class="card settings-card" id="settings-units"><div class="settings-card-head"><span class="settings-icon">' + icon('ruler') + '</span><div><span class="mini-label">UNIDADES</span><h2>Cómo mides el mundo</h2><p>Cambia la unidad de visualización en toda la app. Los datos guardados se convierten al vuelo.</p></div></div>' +
      '<div class="settings-fields">' +
      '<label class="field"><span>Peso</span><select class="select" data-setting="weightUnit"><option value="kg"' + (state.settings.weightUnit === 'kg' ? ' selected' : '') + '>Kilogramos (kg)</option><option value="lb"' + (state.settings.weightUnit === 'lb' ? ' selected' : '') + '>Libras (lb)</option></select><small>Se usa también en la fuerza y los récords.</small></label>' +
      '<label class="field"><span>Distancia</span><select class="select" data-setting="distanceUnit"><option value="km"' + (state.settings.distanceUnit === 'km' ? ' selected' : '') + '>Kilómetros (km)</option><option value="mi"' + (state.settings.distanceUnit === 'mi' ? ' selected' : '') + '>Millas (mi)</option></select><small>El ritmo se muestra en min/km o min/mi.</small></label>' +
      '<label class="field"><span>Altura y perímetros</span><select class="select" data-setting="heightUnit"><option value="cm"' + (state.settings.heightUnit === 'cm' ? ' selected' : '') + '>Centímetros (cm)</option><option value="in"' + (state.settings.heightUnit === 'in' ? ' selected' : '') + '>Pulgadas (in)</option></select></label>' +
      '<label class="field"><span>La semana empieza en</span><select class="select" data-setting="weekStartsOn"><option value="1"' + (String(state.settings.weekStartsOn) === '1' ? ' selected' : '') + '>Lunes</option><option value="0"' + (String(state.settings.weekStartsOn) === '0' ? ' selected' : '') + '>Domingo</option></select><small>Afecta a objetivos semanales y resúmenes.</small></label>' +
      '</div>' +
      '<div class="unit-preview"><span>Así se verá una marca</span><strong>' + fmtW(82.5) + ' · ' + fmtD(10) + ' · ' + C.formatPace(10, 3000, dUnit()) + '</strong></div>' +
      '</article>' +

      '<article class="card settings-card"><div class="settings-card-head"><span class="settings-icon settings-icon--violet">' + icon('palette') + '</span><div><span class="mini-label">APARIENCIA</span><h2>Tu ambiente</h2><p>La app sigue el tema del dispositivo salvo que elijas uno.</p></div></div>' +
      '<div class="theme-choices" role="group" aria-label="Tema de la aplicación">' +
      [['system', 'Automático', 'Sigue al sistema', 'moon'], ['light', 'Claro', 'Fondo cálido', 'sun'], ['dark', 'Oscuro', 'Más contraste', 'moon']].map(([key, label, desc, ic]) => '<button type="button" class="theme-choice' + (state.settings.theme === key ? ' is-active' : '') + '" data-theme-choice="' + key + '" aria-pressed="' + (state.settings.theme === key ? 'true' : 'false') + '"><span class="theme-swatch theme-swatch--' + key + '">' + icon(ic) + '</span><strong>' + label + '</strong><small>' + desc + '</small></button>').join('') +
      '</div></article>' +

      '<article class="card settings-card"><div class="settings-card-head"><span class="settings-icon settings-icon--orange">' + icon('refresh') + '</span><div><span class="mini-label">AUTOGUARDADO</span><h2>Todo al día, sin botones</h2><p>Cada cambio se guarda automáticamente en este navegador mientras usas la app.</p></div></div>' +
      '<div class="reminder-row"><div><strong>Guardado local activo</strong><span id="autosave-copy">' + (dbAvailable ? 'IndexedDB disponible · sin conexión necesaria' : 'Guardado compatible con este navegador') + '</span></div><span class="feature-status">' + icon('check') + 'Activo</span></div>' +
      '<p class="card-note">' + icon('info') + ' Aun así, exporta una copia de vez en cuando: si borras los datos del navegador o cambias de dispositivo, no se sincronizan solos.</p></article>' +
      '</section>' +

      '<section class="settings-column">' +
      '<article class="card settings-card profile-settings"><div class="settings-card-head"><span class="settings-icon settings-icon--dark">' + icon('user') + '</span><div><span class="mini-label">PERFIL</span><h2>' + (state.profile.name ? esc(state.profile.name) : 'Tu identidad') + '</h2><p>Datos personales para calcular IMC y contextualizar tu progreso.</p></div></div>' +
      '<div class="profile-settings-facts"><div><span>Altura</span><strong>' + (state.profile.heightCm ? fmtH(state.profile.heightCm) : 'Sin definir') + '</strong></div><div><span>Edad</span><strong>' + (age ? age + ' años' : '—') + '</strong></div><div><span>Actividad</span><strong class="capitalize">' + esc(state.profile.activityLevel || '—') + '</strong></div><div><span>Medidas</span><strong>' + state.measurements.length + '</strong></div></div>' +
      '<button type="button" class="btn btn--secondary btn--small" data-action="open-profile">' + icon('edit') + 'Editar datos personales</button></article>' +

      '<article class="card settings-card install-settings"><div class="install-illustration"><span class="brand-mark"><svg viewBox="0 0 32 32"><use href="#i-logo"></use></svg></span><span class="install-arrow">' + icon('arrow-right') + '</span><span class="phone-outline">' + icon('install') + '</span></div><div><span class="mini-label">APLICACIÓN INSTALABLE</span><h2>' + (installed ? 'Ya la tienes instalada' : 'Llévala en tu pantalla de inicio') + '</h2><p>' + (installed ? 'Estás usando SkibidiFitness como aplicación. Funciona sin conexión y tus datos siguen en este dispositivo.' : 'Añádela como aplicación para abrirla más rápido, a pantalla completa y sin barra del navegador.') + '</p><button type="button" class="btn btn--primary btn--small" data-action="install-app">' + icon('install') + (installed ? 'Ver instrucciones' : 'Instalar SkibidiFitness') + '</button></div></article>' +

      '<article class="card settings-card"><div class="settings-card-head"><span class="settings-icon settings-icon--teal">' + icon('database') + '</span><div><span class="mini-label">TUS DATOS</span><h2>Copias y control</h2><p>Tus registros, fotos y entrenamientos viven en este navegador. Descarga una copia de vez en cuando.</p></div></div>' +
      '<div class="storage-meter"><div><span>Uso local estimado</span><strong id="storage-usage">Calculando…</strong></div><div class="storage-bar"><span id="storage-bar-fill"></span></div><small id="storage-note">Peso, fotos y entrenamientos ocupan espacio en este dispositivo.</small></div>' +
      '<div class="settings-actions"><button type="button" class="btn btn--primary btn--small" data-action="export-backup">' + icon('download') + 'Exportar copia' + '</button><button type="button" class="btn btn--secondary btn--small" data-action="import-backup">' + icon('upload') + 'Importar copia</button><button type="button" class="btn btn--ghost btn--small" data-action="export-csv">' + icon('file') + 'Exportar CSV</button></div>' +
      '<input type="file" id="backup-import-input" accept="application/json,.json" hidden>' +
      '<p class="card-note">' + icon('lock') + ' La copia incluye tus fotos y se genera en tu dispositivo. Guárdala en un lugar seguro.</p></article>' +

      '<article class="card settings-card settings-danger"><div class="settings-card-head"><span class="settings-icon settings-icon--danger">' + icon('refresh') + '</span><div><span class="mini-label">ZONA DE MANTENIMIENTO</span><h2>Empezar de nuevo</h2><p>Prueba la app con datos de ejemplo o borra todo para empezar limpio.</p></div></div>' +
      '<div class="settings-actions"><button type="button" class="btn btn--ghost btn--small" data-action="load-demo">' + icon('sparkles') + 'Cargar datos de ejemplo</button><button type="button" class="btn btn--danger-ghost btn--small" data-action="reset-data">' + icon('trash') + 'Borrar todos mis datos</button></div>' +
      '<p class="card-note">Cargar los ejemplos reemplazará los datos actuales. Exporta antes una copia si no quieres perderlos.</p></article>' +
      '</section>' +

      '<section class="settings-column settings-about-column">' +
      '<article class="card privacy-card"><span class="privacy-shield">' + icon('shield') + '</span><div><span class="mini-label">PRIVACIDAD POR DISEÑO</span><h2>Nada sale de aquí.</h2><p>Sin cuentas, sin servidores, sin analítica y sin anuncios. Tus medidas, fotos y entrenamientos se almacenan en IndexedDB dentro de este navegador.</p><ul class="check-list"><li>' + icon('check') + 'La lectura de PDF y HEIC ocurre en tu dispositivo.</li><li>' + icon('check') + 'Puedes exportar una copia completa y borrarla cuando quieras.</li><li>' + icon('check') + 'Si borras los datos del sitio, la información también se borra.</li></ul></div></article>' +
      '<article class="card about-card"><div class="about-brand"><span class="brand-mark"><svg viewBox="0 0 32 32"><use href="#i-logo"></use></svg></span><div><strong>Skibidi<span>Fitness</span></strong><small>Versión 1.0 · PWA local</small></div></div><p>Una libreta de progreso honesta. Hecha para mirar tus datos sin agobios y entrenar un poco mejor cada semana.</p><div class="about-links"><button type="button" class="text-link" data-action="open-install-help">Instalar en mi dispositivo</button><button type="button" class="text-link" data-action="open-format-help">Formatos compatibles</button></div><p class="about-legal">SkibidiFitness no ofrece consejo médico. Las lecturas y proyecciones son informativas; ante cualquier duda de salud, consulta con un profesional.</p></article>' +
      '<article class="card settings-formats"><span class="mini-label">COMPATIBILIDAD</span><div class="format-chips"><span>PDF de báscula</span><span>JPG</span><span>PNG</span><span>HEIC / HEIF</span><span>WebP</span><span>AVIF</span><span>CSV / GPX / JSON de Strava</span></div><p>Recomendado: Chrome, Edge o Safari actualizados. La instalación y el modo offline requieren abrir la app desde una dirección web (http/https).</p></article>' +
      '</section>' +
      '</div>' +
      '<p class="settings-version">' + icon('lock') + ' SkibidiFitness · datos privados · v1.0 · ' + new Date().getFullYear() + '</p>' +
      pageFooter();
  }

  async function initSettingsEnhancements() {
    const usageEl = $('#storage-usage');
    const barEl = $('#storage-bar-fill');
    if (!usageEl) return;
    try {
      let bytes = 0;
      if (navigator.storage && navigator.storage.estimate) {
        const estimate = await navigator.storage.estimate();
        bytes = estimate.usage || 0;
      }
      usageEl.textContent = bytes ? formatBytes(bytes) : 'Datos locales';
      const photosBytes = state.photos.length * 350000;
      const pct = C.clamp(((bytes || photosBytes) / (25 * 1024 * 1024)) * 100, 1, 100);
      if (barEl) barEl.style.width = pct + '%';
      const note = $('#storage-note');
      if (note) note.textContent = bytes ? 'Incluye ' + state.photos.length + ' ' + plural(state.photos.length, 'foto') + ' y ' + state.measurements.length + ' ' + plural(state.measurements.length, 'medición', 'mediciones') + '. Los navegadores pueden limitar el espacio disponible.' : 'Peso, fotos y entrenamientos ocupan espacio en este dispositivo.';
    } catch (_) {
      if (usageEl) usageEl.textContent = 'Datos locales';
    }
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return C.fmtNumber(bytes / 1024, 0) + ' KB';
    return C.fmtNumber(bytes / (1024 * 1024), 1) + ' MB';
  }

  /* ------------------------------------------------------------------ *
   * Infraestructura de modales
   * ------------------------------------------------------------------ */

  function closeModal() {
    const api = modalApi;
    if (!api) return;
    modalApi = null;
    document.body.classList.remove('modal-open');
    if (api.el && api.el.parentNode) api.el.parentNode.removeChild(api.el);
    if (api.options && typeof api.options.onClose === 'function') {
      try { api.options.onClose(); } catch (error) { console.warn(error); }
    }
  }

  function openModal(options) {
    const opts = options || {};
    if (modalApi) closeModal();
    const root = $('#modal-root');
    const layer = document.createElement('div');
    layer.className = 'modal-layer' + (opts.className ? ' ' + opts.className : '');
    const titleId = 'modal-title-' + Math.random().toString(36).slice(2, 7);
    const errorId = 'modal-error-' + Math.random().toString(36).slice(2, 7);
    const hasForm = typeof opts.onSubmit === 'function';
    const formId = 'modal-form-' + Math.random().toString(36).slice(2, 7);
    const content = opts.body || '';
    const footer = opts.footer || '';
    layer.innerHTML =
      '<div class="modal-backdrop" data-modal-backdrop></div>' +
      '<section class="modal-sheet modal-sheet--' + (opts.size || 'md') + '" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '">' +
      '<header class="modal-head"><div class="modal-heading">' +
      (opts.eyebrow ? '<span class="mini-label">' + opts.eyebrow + '</span>' : '') +
      '<h2 id="' + titleId + '">' + (opts.title || '') + '</h2>' +
      (opts.subtitle ? '<p>' + opts.subtitle + '</p>' : '') +
      '</div><button type="button" class="modal-close" data-close-modal aria-label="Cerrar">' + icon('x') + '</button></header>' +
      (hasForm ? '<form class="modal-form" id="' + formId + '" novalidate>' : '<div class="modal-form">') +
      '<div class="modal-body">' +
      '<div class="inline-alert inline-alert--error" id="' + errorId + '" hidden role="alert"></div>' +
      content +
      '</div>' +
      (footer ? '<footer class="modal-footer">' + footer + '</footer>' : '') +
      (hasForm ? '</form>' : '</div>') +
      '</section>';
    root.appendChild(layer);
    document.body.classList.add('modal-open');
    const api = {
      el: layer,
      options: opts,
      showError: (message) => {
        const error = $('#' + errorId, layer);
        if (!error) return;
        if (!message) {
          error.textContent = '';
          error.hidden = true;
          return;
        }
        error.textContent = message;
        error.hidden = false;
        try { error.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) { /* opcional */ }
      }
    };
    modalApi = api;
    const form = hasForm ? $('#' + formId, layer) : null;
    const submitButton = form ? $('[type="submit"]', form) : null;
    if (hasForm && form) {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        const error = $('#' + errorId, layer);
        if (error) error.hidden = true;
        if (submitButton) {
          submitButton.disabled = true;
          submitButton.classList.add('is-loading');
          submitButton.dataset.originalHtml = submitButton.innerHTML;
          submitButton.innerHTML = '<span class="spinner spinner--small"></span>Guardando…';
        }
        try {
          await opts.onSubmit({ form, close: closeModal, el: layer, showError: api.showError });
        } catch (errorValue) {
          console.error(errorValue);
          api.showError(errorValue && errorValue.message ? errorValue.message : 'No se ha podido completar la acción. Inténtalo de nuevo.');
          if (submitButton) {
            submitButton.disabled = false;
            submitButton.classList.remove('is-loading');
            submitButton.innerHTML = submitButton.dataset.originalHtml || 'Guardar';
          }
        }
      });
    }
    $$('[data-close-modal]', layer).forEach((btn) => btn.addEventListener('click', closeModal));
    $$('[data-modal-backdrop]', layer).forEach((el) => el.addEventListener('click', closeModal));
    setTimeout(() => {
      const focusable = $('[autofocus], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])', layer);
      if (focusable) {
        try { focusable.focus({ preventScroll: true }); } catch (_) { focusable.focus(); }
      }
    }, 40);
    if (typeof opts.onMount === 'function') {
      try { opts.onMount({ el: layer, close: closeModal, showError: api.showError }); } catch (error) { console.error(error); }
    }
    return api;
  }

  function confirmAction(options) {
    const opts = options || {};
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (modalApi) closeModal();
        resolve(value);
      };
      openModal({
        eyebrow: opts.eyebrow || 'CONFIRMAR',
        title: opts.title || '¿Seguro?',
        subtitle: opts.message || '',
        size: 'sm',
        className: 'modal--confirm',
        body: opts.detail ? '<div class="confirm-detail">' + icon(opts.icon || 'info') + '<p>' + opts.detail + '</p></div>' : '<div class="confirm-visual">' + icon(opts.icon || 'info') + '</div>',
        footer: '<button type="button" class="btn btn--ghost" data-confirm-cancel>Cancelar</button><button type="button" class="' + (opts.danger === false ? 'btn btn--primary' : 'btn btn--danger') + '" data-confirm-ok>' + esc(opts.confirmLabel || 'Continuar') + '</button>',
        onMount: ({ el }) => {
          $('[data-confirm-cancel]', el).addEventListener('click', () => finish(false));
          $('[data-confirm-ok]', el).addEventListener('click', () => finish(true));
        },
        onClose: () => {
          if (!settled) { settled = true; resolve(false); }
        }
      });
    });
  }

  function formNumber(form, name) {
    const field = form.elements[name];
    if (!field) return null;
    return C.toNumber(field.value);
  }

  /* ------------------------------------------------------------------ *
   * Perfil y bienvenida
   * ------------------------------------------------------------------ */

  function openProfileModal(options) {
    const opts = options || {};
    const p = state.profile;
    const activityOptions = [['sedentario', 'Sedentario', 'Poco movimiento diario'], ['ligero', 'Ligero', '1–2 entrenamientos por semana'], ['moderado', 'Moderado', '3–4 entrenamientos por semana'], ['alto', 'Alto', '5–6 entrenamientos por semana'], ['muy_alto', 'Muy alto', 'Deporte diario o trabajo físico']];
    openModal({
      eyebrow: 'TU PERFIL',
      title: p.name ? 'Datos de ' + esc(p.name) : 'Cuéntame un poco de ti',
      subtitle: 'Solo lo necesario para dar contexto a tus medidas. Nada de esto sale del dispositivo.',
      size: 'md',
      body:
        '<div class="form-grid form-grid--2">' +
        '<label class="field field--full"><span>Nombre</span><input class="input" type="text" name="name" maxlength="50" value="' + attrc(p.name) + '" placeholder="Cómo quieres que te llamemos" autofocus></label>' +
        '<label class="field"><span>Fecha de nacimiento</span><input class="input" type="date" name="birthDate" max="' + C.todayISO() + '" value="' + attrc(p.birthDate) + '"><small>Se usa para calcular tu edad.</small></label>' +
        '<label class="field"><span>Sexo (opcional)</span><select class="select" name="sex"><option value="">Prefiero no indicarlo</option><option value="mujer"' + (p.sex === 'mujer' ? ' selected' : '') + '>Mujer</option><option value="hombre"' + (p.sex === 'hombre' ? ' selected' : '') + '>Hombre</option><option value="otro"' + (p.sex === 'otro' ? ' selected' : '') + '>Otro</option></select><small>Solo se guarda si tú quieres.</small></label>' +
        '<label class="field"><span>Altura</span><div class="input-affix"><input class="input" type="number" name="height" inputmode="decimal" min="' + inputNum(C.cmToUnit(80, hUnit()), 1) + '" max="' + inputNum(C.cmToUnit(260, hUnit()), 1) + '" step="0.1" value="' + (p.heightCm ? inputNum(C.cmToUnit(p.heightCm, hUnit()), 1) : '') + '" placeholder="' + (hUnit() === 'in' ? 'Ej. 69' : 'Ej. 175') + '"><span class="affix-label">' + C.lengthUnitLabel(hUnit()) + '</span></div><small>Necesaria para calcular el IMC.</small></label>' +
        '<label class="field"><span>Nivel de actividad</span><select class="select" name="activityLevel">' + activityOptions.map(([value, label, desc]) => '<option value="' + value + '"' + (p.activityLevel === value ? ' selected' : '') + '>' + label + ' · ' + desc + '</option>').join('') + '</select></label>' +
        '<label class="field field--full"><span>Notas personales</span><textarea class="textarea" name="notes" rows="3" maxlength="500" placeholder="Lesiones, contexto, lo que quieras recordar…">' + esc(p.notes) + '</textarea></label>' +
        '</div>' +
        '<div class="privacy-inline">' + icon('lock') + ' Tu perfil se guarda solo en este navegador.</div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">' + icon('check') + 'Guardar perfil</button>',
      onSubmit: ({ form, close }) => {
        const name = String(form.elements.name.value || '').trim();
        const heightRaw = C.toNumber(form.elements.height.value);
        const heightCm = heightRaw != null ? C.unitToCm(heightRaw, hUnit()) : null;
        if (!name && !state.profile.name) throw new Error('Escribe un nombre para personalizar tu perfil.');
        if (form.elements.height.value && (heightCm == null || heightCm < 80 || heightCm > 260)) {
          throw new Error('La altura debe estar entre 80 y 260 cm (o su equivalente en pulgadas).');
        }
        const birthDate = form.elements.birthDate.value;
        if (birthDate && !C.parseISODate(birthDate)) throw new Error('La fecha de nacimiento no es válida.');
        state.profile = {
          ...state.profile,
          name,
          birthDate,
          sex: form.elements.sex.value,
          heightCm,
          activityLevel: form.elements.activityLevel.value,
          notes: String(form.elements.notes.value || '').trim()
        };
        state.meta.onboarded = true;
        if (!state.profile.createdAt) state.profile.createdAt = new Date().toISOString();
        scheduleSave(true);
        close();
        refresh();
        toast('Perfil actualizado.', { tone: 'success' });
        if (opts.afterSave) opts.afterSave();
      }
    });
  }

  function openOnboarding() {
    if (modalApi) return;
    openModal({
      eyebrow: 'BIENVENIDO A SKIBIDIFITNESS',
      title: 'Tu progreso.<br><span class="title-soft">Tu ritmo.</span>',
      subtitle: 'Una libreta de salud y entrenamiento que se queda en tu dispositivo.',
      size: 'md',
      className: 'modal--welcome',
      body:
        '<div class="welcome-visual"><span class="welcome-mark"><svg viewBox="0 0 32 32"><use href="#i-logo"></use></svg></span><div class="welcome-orbit welcome-orbit--1"></div><div class="welcome-orbit welcome-orbit--2"></div><span class="welcome-word">SF</span></div>' +
        '<div class="welcome-benefits">' +
        '<div><span>' + icon('scale') + '</span><div><strong>Mide lo que importa</strong><small>Peso, grasa, músculo, medidas y fotos en una sola línea de tiempo.</small></div></div>' +
        '<div><span>' + icon('dumbbell') + '</span><div><strong>Entrena con intención</strong><small>Fuerza, cardio, objetivos semanales y récords que sí puedes consultar.</small></div></div>' +
        '<div><span>' + icon('shield') + '</span><div><strong>Privado de verdad</strong><small>Sin cuentas, sin nube y sin anuncios. Todo se queda aquí.</small></div></div>' +
        '</div>' +
        '<div class="welcome-start-choices"><button type="button" class="welcome-choice welcome-choice--primary" data-onboarding-start><span>' + icon('user') + '</span><div><strong>Empezar con mi perfil</strong><small>Configura tus datos y registra tu primera medida.</small></div>' + icon('arrow-right') + '</button>' +
        '<button type="button" class="welcome-choice" data-onboarding-demo><span>' + icon('sparkles') + '</span><div><strong>Explorar con datos de ejemplo</strong><small>Así se ve la app con varias semanas de progreso.</small></div>' + icon('arrow-right') + '</button></div>' +
        '<button type="button" class="welcome-skip" data-onboarding-skip>Explorar por mi cuenta</button>',
      onMount: ({ el }) => {
        $('[data-onboarding-start]', el).addEventListener('click', () => {
          state.meta.onboarded = true;
          scheduleSave(true);
          closeModal();
          refresh();
          setTimeout(() => openProfileModal(), 120);
        });
        $('[data-onboarding-demo]', el).addEventListener('click', async () => {
          await loadDemoData({ skipConfirm: true, fromOnboarding: true });
        });
        $('[data-onboarding-skip]', el).addEventListener('click', () => {
          state.meta.onboarded = true;
          scheduleSave(true);
          closeModal();
          refresh();
        });
      },
      onClose: () => {
        if (state && !state.meta.onboarded) {
          state.meta.onboarded = true;
          scheduleSave();
        }
      }
    });
  }

  function openInstallHelp() {
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isAndroid = /android/i.test(navigator.userAgent);
    const installed = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone;
    const steps = isIOS
      ? [['Compartir', 'Abre SkibidiFitness en Safari y toca el botón Compartir (el cuadrado con la flecha).'], ['Añadir a inicio', 'Desplázate y elige “Añadir a pantalla de inicio”.'], ['Añadir', 'Confirma con “Añadir”. El icono de la mancuerna aparecerá como una app.']]
      : isAndroid
        ? [['Menú del navegador', 'Abre la app en Chrome o Edge y toca el menú de tres puntos.'], ['Instalar aplicación', 'Elige “Instalar aplicación” o “Añadir a pantalla de inicio”.'], ['Confirmar', 'Acepta la instalación. Se abrirá a pantalla completa y funcionará offline.']]
        : [['Icono de instalación', 'Busca el icono de instalar en la barra de direcciones de Chrome o Edge.'], ['Menú del navegador', 'También puedes abrir el menú ⋮ y elegir “Instalar SkibidiFitness”.'], ['Listo', 'Se añadirá como aplicación de escritorio o a tu pantalla de inicio.']];
    openModal({
      eyebrow: 'INSTALAR LA APP',
      title: installed ? 'Ya eres de la casa.' : 'Llévate SkibidiFitness contigo.',
      subtitle: installed ? 'Estás usando la versión instalada. Funciona a pantalla completa y guarda los datos en este dispositivo.' : 'Añádela a la pantalla de inicio para abrirla como una app, sin barra del navegador.',
      size: 'sm',
      body: '<div class="install-help-head">' + icon('install') + '<div><strong>SkibidiFitness</strong><span>PWA · funciona offline · sin cuenta</span></div></div>' +
        '<ol class="number-list install-steps">' + steps.map(([title, text], i) => '<li><span>0' + (i + 1) + '</span><div><strong>' + title + '</strong><small>' + text + '</small></div></li>').join('') + '</ol>' +
        (isIOS ? '<div class="inline-info">' + icon('info') + ' En iPhone y iPad, la instalación web solo está disponible en Safari.</div>' : '') +
        '<p class="card-note">' + icon('lock') + ' Los datos de la app instalada son independientes de los de la pestaña del navegador si usas otro perfil o navegador. Exporta una copia si quieres pasarlos.</p>',
      footer: '<button type="button" class="btn btn--primary btn--full" data-close-modal>Entendido</button>'
    });
  }

  function openFormatHelp() {
    openModal({
      eyebrow: 'FORMATOS Y COMPATIBILIDAD',
      title: 'Lo que puedes subir',
      subtitle: 'Todo se procesa en tu dispositivo. No se envía ningún archivo.',
      size: 'md',
      body: '<div class="format-help-grid">' +
        '<div class="format-help-item"><span>' + icon('scale') + '</span><div><strong>PDF de báscula</strong><p>Informes con texto seleccionable en español o inglés. Detectamos peso, grasa, músculo, agua, grasa visceral, masa ósea, TMB, IMC y fecha. Los PDF escaneados como imagen se pueden introducir a mano.</p></div></div>' +
        '<div class="format-help-item"><span>' + icon('camera') + '</span><div><strong>Fotos de progreso</strong><p>JPG, JPEG, PNG, WebP, AVIF, GIF y HEIC/HEIF. Los HEIC de iPhone se convierten localmente a JPG. Las fotos se reducen a 1.800 px para ahorrar espacio.</p></div></div>' +
        '<div class="format-help-item"><span>' + icon('route') + '</span><div><strong>Datos de Strava</strong><p>CSV exportado de tu cuenta (incluye todas las actividades), GPX de una ruta o JSON de actividades. No se conecta a tu cuenta ni pide contraseñas.</p></div></div>' +
        '<div class="format-help-item"><span>' + icon('database') + '</span><div><strong>Copias de seguridad</strong><p>Archivo JSON propio de SkibidiFitness con perfil, medidas, entrenamientos, objetivos y fotos. Puedes importarlo en otro dispositivo.</p></div></div>' +
        '</div><div class="inline-info">' + icon('info') + ' La app funciona sin conexión una vez cargada. Para instalarla como PWA debe abrirse desde una dirección http o https, no desde un archivo local.</div>',
      footer: '<button type="button" class="btn btn--primary btn--full" data-close-modal>Perfecto</button>'
    });
  }

  /* ------------------------------------------------------------------ *
   * Medidas
   * ------------------------------------------------------------------ */

  function fieldNumber(name, label, value, unit, options) {
    const opts = options || {};
    return '<label class="field ' + (opts.full ? 'field--full' : '') + '"><span>' + label + '</span>' +
      '<div class="input-affix"><input class="input" type="number" name="' + attrc(name) + '" inputmode="decimal" step="' + (opts.step || '0.1') + '" ' + (opts.min != null ? 'min="' + opts.min + '"' : '') + ' ' + (opts.max != null ? 'max="' + opts.max + '"' : '') + ' value="' + attrc(value == null ? '' : value) + '" placeholder="' + attrc(opts.placeholder || '—') + '">' + (unit ? '<span class="affix-label">' + esc(unit) + '</span>' : '') + '</div>' +
      (opts.hint ? '<small>' + opts.hint + '</small>' : '') + '</label>';
  }

  function openMeasurementModal(measurementId) {
    const existing = measurementId ? state.measurements.find((m) => m.id === measurementId) : null;
    const weightUnit = wUnit();
    const heightUnit = hUnit();
    const rawW = (kg) => kg != null ? inputNum(C.kgToUnit(kg, weightUnit), 1) : '';
    const rawH = (cm) => cm != null ? inputNum(C.cmToUnit(cm, heightUnit), 1) : '';
    const m = existing || {};
    const duplicateToday = state.measurements.filter((x) => x.date === (existing ? existing.date : C.todayISO()) && x.id !== (existing && existing.id)).length;
    openModal({
      eyebrow: existing ? 'EDITAR MEDIDA' : 'NUEVA MEDIDA',
      title: existing ? 'Ajusta tu registro' : 'Añade una medida',
      subtitle: 'Rellena solo lo que tengas. El peso es el punto de partida más habitual, pero cada dato suma.',
      size: 'lg',
      body:
        '<div class="form-section">' +
        '<div class="form-section-head"><span>01</span><div><strong>Cuándo</strong><small>La fecha del pesaje o la medición.</small></div></div>' +
        '<div class="form-grid form-grid--2"><label class="field"><span>Fecha</span><input class="input" type="date" name="date" required max="' + C.todayISO() + '" value="' + (existing ? attrc(existing.date) : C.todayISO()) + '"></label>' +
        '<label class="field"><span>Origen</span><div class="readonly-pill">' + (existing ? sourceBadge(existing.source) : 'Entrada manual') + '</div></label></div>' +
        (duplicateToday ? '<div class="inline-info">' + icon('info') + ' Ya existe otra medición en esa fecha. Puedes guardar esta igualmente; se ordenarán por hora de creación.</div>' : '') +
        '</div>' +

        '<div class="form-section">' +
        '<div class="form-section-head"><span>02</span><div><strong>Composición corporal</strong><small>Datos de báscula o estimaciones.</small></div></div>' +
        '<div class="form-grid form-grid--2">' +
        fieldNumber('weight', 'Peso', rawW(m.weightKg), weightUnit, { step: '0.1', min: '1', max: C.kgToUnit(400, weightUnit).toFixed(1) }) +
        fieldNumber('bodyFat', 'Grasa corporal', m.bodyFatPct, '%', { step: '0.1', min: '1', max: '70' }) +
        fieldNumber('muscleMass', 'Masa muscular', rawW(m.muscleMassKg), weightUnit, { step: '0.1', min: '1', max: C.kgToUnit(150, weightUnit).toFixed(1), hint: 'Estimación de la báscula.' }) +
        fieldNumber('water', 'Agua corporal', m.waterPct, '%', { step: '0.1', min: '10', max: '90' }) +
        fieldNumber('visceral', 'Grasa visceral', m.visceralFat, 'nivel', { step: '1', min: '1', max: '60' }) +
        fieldNumber('boneMass', 'Masa ósea', rawW(m.boneMassKg), weightUnit, { step: '0.1', min: '0.1', max: '15' }) +
        fieldNumber('bmr', 'Metabolismo basal', m.bmrKcal, 'kcal', { step: '1', min: '400', max: '6000' }) +
        fieldNumber('bmi', 'IMC (si lo indica la báscula)', m.bmi, '', { step: '0.1', min: '8', max: '80', hint: 'Si lo dejas vacío, calculamos el IMC con tu altura.' }) +
        '</div></div>' +

        '<div class="form-section">' +
        '<div class="form-section-head"><span>03</span><div><strong>Perímetros</strong><small>Opcional. Útil cuando la báscula no cuenta toda la historia.</small></div></div>' +
        '<div class="form-grid form-grid--3">' +
        fieldNumber('waist', 'Cintura', rawH(m.waistCm), heightUnit, { step: '0.1', min: '20', max: C.cmToUnit(250, heightUnit).toFixed(1) }) +
        fieldNumber('chest', 'Pecho', rawH(m.chestCm), heightUnit, { step: '0.1', min: '20', max: C.cmToUnit(250, heightUnit).toFixed(1) }) +
        fieldNumber('hip', 'Cadera', rawH(m.hipCm), heightUnit, { step: '0.1', min: '20', max: C.cmToUnit(250, heightUnit).toFixed(1) }) +
        fieldNumber('arm', 'Brazo', rawH(m.armCm), heightUnit, { step: '0.1', min: '10', max: C.cmToUnit(100, heightUnit).toFixed(1) }) +
        fieldNumber('thigh', 'Muslo', rawH(m.thighCm), heightUnit, { step: '0.1', min: '10', max: C.cmToUnit(150, heightUnit).toFixed(1) }) +
        fieldNumber('neck', 'Cuello', rawH(m.neckCm), heightUnit, { step: '0.1', min: '10', max: C.cmToUnit(100, heightUnit).toFixed(1) }) +
        '</div></div>' +
        '<label class="field"><span>Nota</span><textarea class="textarea" name="note" rows="2" maxlength="500" placeholder="En ayunas, después de entrenar, cómo te sentiste…">' + esc(m.note || '') + '</textarea></label>' +
        '<div class="privacy-inline">' + icon('lock') + ' Puedes editar o eliminar esta medida cuando quieras.</div>',
      footer: (existing ? '<button type="button" class="btn btn--danger-ghost btn--small" data-measurement-delete-modal>Eliminar</button><span class="footer-spacer"></span>' : '') +
        '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">' + icon('check') + (existing ? 'Guardar cambios' : 'Guardar medida') + '</button>',
      onMount: ({ el }) => {
        if (existing) {
          const remove = $('[data-measurement-delete-modal]', el);
          if (remove) remove.addEventListener('click', async () => {
            const ok = await confirmAction({ title: 'Eliminar esta medida', message: 'Se quitará del historial y de los cálculos de progreso.', confirmLabel: 'Eliminar medida', danger: true, icon: 'trash' });
            if (!ok) return;
            state.measurements = state.measurements.filter((x) => x.id !== existing.id);
            scheduleSave(true);
            closeModal();
            refresh();
            toast('Medida eliminada.', { tone: 'success' });
          });
        }
      },
      onSubmit: ({ form, close, showError }) => {
        const date = form.elements.date.value;
        if (!date || !C.parseISODate(date)) throw new Error('Elige una fecha válida.');
        const weight = C.unitToKg(formNumber(form, 'weight'), weightUnit);
        const bodyFat = formNumber(form, 'bodyFat');
        const muscle = C.unitToKg(formNumber(form, 'muscleMass'), weightUnit);
        const water = formNumber(form, 'water');
        const visceral = formNumber(form, 'visceral');
        const bone = C.unitToKg(formNumber(form, 'boneMass'), weightUnit);
        const bmr = formNumber(form, 'bmr');
        const bmi = formNumber(form, 'bmi');
        const waist = C.unitToCm(formNumber(form, 'waist'), heightUnit);
        const chest = C.unitToCm(formNumber(form, 'chest'), heightUnit);
        const hip = C.unitToCm(formNumber(form, 'hip'), heightUnit);
        const arm = C.unitToCm(formNumber(form, 'arm'), heightUnit);
        const thigh = C.unitToCm(formNumber(form, 'thigh'), heightUnit);
        const neck = C.unitToCm(formNumber(form, 'neck'), heightUnit);
        if (weight != null && (weight < 15 || weight > 400)) throw new Error('El peso debe estar entre 15 y 400 kg.');
        if (bodyFat != null && (bodyFat < 1 || bodyFat > 70)) throw new Error('La grasa corporal debe estar entre 1 y 70 %.');
        if (muscle != null && (muscle < 1 || muscle > 150)) throw new Error('La masa muscular debe estar entre 1 y 150 kg.');
        if (water != null && (water < 10 || water > 90)) throw new Error('El agua corporal debe estar entre 10 y 90 %.');
        if (visceral != null && (visceral < 1 || visceral > 60)) throw new Error('La grasa visceral debe estar entre 1 y 60.');
        if (bone != null && (bone < 0.1 || bone > 15)) throw new Error('La masa ósea no parece válida.');
        if (bmr != null && (bmr < 400 || bmr > 6000)) throw new Error('El metabolismo basal no parece válido.');
        if (bmi != null && (bmi < 8 || bmi > 80)) throw new Error('El IMC no parece válido.');
        const perimeters = [['waist', waist], ['chest', chest], ['hip', hip], ['arm', arm], ['thigh', thigh], ['neck', neck]];
        for (const [label, value] of perimeters) {
          if (value != null && (value < 10 || value > 250)) throw new Error('El perímetro de ' + label + ' no parece válido.');
        }
        if (weight != null && muscle != null && muscle > weight) throw new Error('La masa muscular no puede ser mayor que el peso total. Revisa los datos.');
        if (weight == null && bodyFat == null && muscle == null && waist == null && chest == null && hip == null && arm == null && thigh == null && neck == null) {
          throw new Error('Añade al menos un dato (peso, grasa, músculo o un perímetro) para guardar la medida.');
        }
        const measurement = {
          id: existing ? existing.id : C.uid('m'),
          date,
          weightKg: weight,
          bodyFatPct: bodyFat,
          muscleMassKg: muscle,
          waterPct: water,
          visceralFat: visceral,
          boneMassKg: bone,
          bmrKcal: bmr,
          bmi,
          waistCm: waist,
          chestCm: chest,
          hipCm: hip,
          armCm: arm,
          thighCm: thigh,
          neckCm: neck,
          note: String(form.elements.note.value || '').trim(),
          source: existing ? existing.source : 'manual',
          createdAt: existing ? existing.createdAt : new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        if (existing) {
          const index = state.measurements.findIndex((x) => x.id === existing.id);
          state.measurements[index] = measurement;
        } else {
          state.measurements.push(measurement);
        }
        state.meta.onboarded = true;
        scheduleSave(true);
        close();
        refresh();
        const analysis = C.analyzeMeasurement({ state, measurement, previous: C.previousMeasurement(state.measurements, measurement) });
        if (!state.bodyGoal) {
          toast('Medida guardada. ¿Definimos un objetivo para darle dirección?', {
            tone: 'success',
            duration: 7000,
            action: { label: 'Crear objetivo', onClick: () => openGoalModal() }
          });
        } else {
          toast('Medida guardada. ' + (analysis.bmi ? 'IMC ' + C.fmtNumber(analysis.bmi, 1) + ' · ' : '') + 'progreso actualizado.', { tone: 'success' });
        }
        if (typeof showError === 'function') { /* el modal se cierra */ }
      }
    });
  }

  function openMeasurementDetail(measurementId) {
    const measurement = state.measurements.find((m) => m.id === measurementId);
    if (!measurement) return toast('No encuentro esa medida.', { tone: 'error' });
    const previous = C.previousMeasurement(state.measurements, measurement);
    const analysis = C.analyzeMeasurement({ state, measurement, previous });
    const values = [
      ['weight', 'Peso', measurement.weightKg, 'weight'],
      ['fat', 'Grasa', measurement.bodyFatPct, '%'],
      ['muscle', 'Músculo', measurement.muscleMassKg, 'weight'],
      ['water', 'Agua', measurement.waterPct, '%'],
      ['visceral', 'Grasa visceral', measurement.visceralFat, 'nivel'],
      ['bone', 'Masa ósea', measurement.boneMassKg, 'weight'],
      ['bmr', 'TMB', measurement.bmrKcal, 'kcal'],
      ['bmi', 'IMC', measurement.bmi, ''],
      ['waist', 'Cintura', measurement.waistCm, 'length'],
      ['chest', 'Pecho', measurement.chestCm, 'length'],
      ['hip', 'Cadera', measurement.hipCm, 'length'],
      ['arm', 'Brazo', measurement.armCm, 'length'],
      ['thigh', 'Muslo', measurement.thighCm, 'length'],
      ['neck', 'Cuello', measurement.neckCm, 'length']
    ].filter(([, , value]) => value != null);
    openModal({
      eyebrow: 'DETALLE DE MEDICIÓN',
      title: C.formatDate(measurement.date, 'long'),
      subtitle: sourceBadge(measurement.source) + (measurement.scaleFileName ? ' · ' + esc(measurement.scaleFileName) : ''),
      size: 'md',
      body: '<div class="detail-values-grid">' + values.map(([key, label, value, type]) => {
        let display = C.fmtNumber(value, key === 'bmi' || key === 'bmr' ? 1 : 1);
        let unit = '';
        if (type === 'weight') { display = fmtW(value); unit = ''; }
        else if (type === 'length') { display = fmtH(value); unit = ''; }
        else if (type === '%') unit = '%';
        else if (type === 'kcal') unit = 'kcal';
        return '<div class="detail-value"><span>' + label + '</span><strong>' + display + '</strong>' + (unit ? '<small>' + unit + '</small>' : '') + '</div>';
      }).join('') + '</div>' +
        (measurement.note ? '<div class="detail-note">' + icon('edit') + '<p>' + esc(measurement.note) + '</p></div>' : '') +
        '<div class="analysis-feedback"><div class="analysis-heading"><span class="ai-dot">' + icon('sparkles') + '</span><div><strong>Lectura objetiva</strong><small>' + esc(analysis.headline) + '</small></div></div>' + analysisListHTML(analysis, 5) + '</div>' +
        '<p class="card-note">' + icon('info') + ' Si añades o corriges datos, el análisis y los récords se recalculan.</p>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cerrar</button><button type="button" class="btn btn--secondary" data-detail-edit>' + icon('edit') + 'Editar</button><button type="button" class="btn btn--danger-ghost btn--small" data-detail-delete>' + icon('trash') + 'Eliminar</button>',
      onMount: ({ el }) => {
        $('[data-detail-edit]', el).addEventListener('click', () => {
          closeModal();
          setTimeout(() => openMeasurementModal(measurement.id), 80);
        });
        $('[data-detail-delete]', el).addEventListener('click', async () => {
          const ok = await confirmAction({ title: 'Eliminar esta medida', message: 'Se quitará del historial y de los cálculos.', confirmLabel: 'Eliminar', danger: true, icon: 'trash' });
          if (!ok) return;
          state.measurements = state.measurements.filter((m) => m.id !== measurement.id);
          scheduleSave(true);
          closeModal();
          refresh();
          toast('Medida eliminada.', { tone: 'success' });
        });
      }
    });
  }

  function openGoalModal() {
    const latest = latestM();
    const availableMetrics = C.BODY_GOAL_METRICS.map((key) => {
      const info = C.metricInfo(key);
      return { key, label: info.label, value: C.measurementValue(latest, key) };
    }).filter((m) => m.value != null);
    if (!latest || !availableMetrics.length) {
      openModal({
        eyebrow: 'OBJETIVO CORPORAL',
        title: 'Primero, un punto de partida.',
        subtitle: 'Para crear un objetivo necesitamos saber de dónde partes.',
        size: 'sm',
        body: '<div class="confirm-visual">' + icon('target') + '</div><p class="modal-center-text">Registra una medida de peso, grasa, músculo o cintura. Después podrás elegir la meta y la fecha.</p>',
        footer: '<button type="button" class="btn btn--ghost" data-close-modal>Ahora no</button><button type="button" class="btn btn--primary" data-goal-needs-measure>Registrar medida</button>',
        onMount: ({ el }) => {
          $('[data-goal-needs-measure]', el).addEventListener('click', () => {
            closeModal();
            setTimeout(() => openMeasurementModal(), 80);
          });
        }
      });
      return;
    }
    const goal = state.bodyGoal;
    let selectedMetric = goal && availableMetrics.some((m) => m.key === goal.metric) ? goal.metric : availableMetrics[0].key;
    const metricCurrent = () => {
      const metric = availableMetrics.find((m) => m.key === selectedMetric) || availableMetrics[0];
      return metric.value;
    };
    const unitFor = (metric) => {
      const info = C.metricInfo(metric);
      return info.unit === 'weight' ? C.weightUnitLabel(wUnit()) : info.unit === 'length' ? C.lengthUnitLabel(hUnit()) : '%';
    };
    const displayValue = (metric, value) => {
      if (value == null) return '';
      const info = C.metricInfo(metric);
      if (info.unit === 'weight') return C.fmtNumber(C.kgToUnit(value, wUnit()), 1);
      if (info.unit === 'length') return C.fmtNumber(C.cmToUnit(value, hUnit()), 1);
      return C.fmtNumber(value, 1);
    };
    const initialTarget = goal ? goal.targetValue : null;
    const startValue = goal ? goal.startValue : null;
    openModal({
      eyebrow: 'OBJETIVO CORPORAL',
      title: goal ? 'Ajusta tu meta.' : 'Elige hacia dónde vas.',
      subtitle: 'Una meta medible, con fecha. La app te dirá si el ritmo es razonable y cómo vas.',
      size: 'md',
      body:
        '<div class="goal-form-top"><span class="goal-form-icon">' + icon('target') + '</span><div><span class="mini-label">' + (goal ? 'OBJETIVO EN CURSO' : 'PUNTO DE PARTIDA') + '</span><p>' + esc(C.formatDate(latest.date, 'long')) + ' · ' + availableMetrics.map((m) => esc(m.label) + ' ' + displayValue(m.key, m.value) + ' ' + unitFor(m.key)).join(' · ') + '</p></div></div>' +
        '<div class="form-grid form-grid--2">' +
        '<label class="field"><span>¿Qué quieres cambiar?</span><select class="select" name="metric" id="goal-metric">' + availableMetrics.map((m) => '<option value="' + m.key + '"' + (selectedMetric === m.key ? ' selected' : '') + '>' + esc(m.label) + '</option>').join('') + '</select></label>' +
        '<label class="field"><span>Meta</span><div class="input-affix"><input class="input" type="number" name="target" inputmode="decimal" step="0.1" min="0" value="' + (initialTarget != null ? inputNum(C.metricInfo(selectedMetric).unit === 'weight' ? C.kgToUnit(initialTarget, wUnit()) : C.metricInfo(selectedMetric).unit === 'length' ? C.cmToUnit(initialTarget, hUnit()) : initialTarget, 1) : '') + '" placeholder="Ej. ' + (selectedMetric === 'weight' ? '75' : selectedMetric === 'fat' ? '20' : selectedMetric === 'muscle' ? '38' : '85') + '" autofocus><span class="affix-label" id="goal-target-unit">' + unitFor(selectedMetric) + '</span></div></label>' +
        '<label class="field"><span>Fecha objetivo</span><input class="input" type="date" name="targetDate" min="' + C.addDays(C.todayISO(), 7) + '" value="' + (goal ? attrc(goal.targetDate) : C.addMonths(C.todayISO(), 3)) + '"></label>' +
        '<div class="field"><span>Referencia de partida</span><div class="readonly-pill" id="goal-start-pill">' + displayValue(selectedMetric, startValue || metricCurrent()) + ' ' + unitFor(selectedMetric) + (startValue ? ' · ' + C.formatDateShort(goal.startDate) : ' · hoy') + '</div></div>' +
        '</div>' +
        '<div class="goal-preview" id="goal-preview"></div>' +
        '<div class="inline-info">' + icon('info') + ' El ritmo que marca la app es una referencia general, no una recomendación médica. Puedes cambiar la meta o la fecha cuando quieras.</div>',
      footer: (goal ? '<button type="button" class="btn btn--danger-ghost btn--small" data-goal-delete>Quitar objetivo</button><span class="footer-spacer"></span>' : '') +
        '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">' + icon('target') + (goal ? 'Guardar objetivo' : 'Crear objetivo') + '</button>',
      onMount: ({ el }) => {
        const metricSelect = $('#goal-metric', el);
        const targetInput = formByName(el, 'target');
        const targetUnit = $('#goal-target-unit', el);
        const startPill = $('#goal-start-pill', el);
        const preview = $('#goal-preview', el);
        const update = () => {
          selectedMetric = metricSelect.value;
          const current = metricCurrent();
          targetUnit.textContent = unitFor(selectedMetric);
          if (!goal || selectedMetric !== goal.metric) {
            startPill.textContent = displayValue(selectedMetric, current) + ' ' + unitFor(selectedMetric) + ' · hoy';
          }
          const targetDisplay = C.toNumber(targetInput.value);
          const targetCanonical = targetDisplay == null ? null : unitToCanonical(selectedMetric, targetDisplay);
          if (current == null || targetCanonical == null) {
            preview.innerHTML = '';
            return;
          }
          const diff = targetCanonical - current;
          const dirLabel = diff === 0 ? 'mantener' : diff > 0 ? 'subir' : 'bajar';
          const diffDisplay = displayValue(selectedMetric, Math.abs(diff));
          const days = Math.max(1, C.diffDays(C.todayISO(), formByName(el, 'targetDate').value) || 1);
          const perWeek = Math.abs(diff) / days * 7;
          preview.innerHTML = '<div class="goal-preview-icon">' + icon(diff === 0 ? 'check-circle' : diff > 0 ? 'trend-up' : 'trend-down') + '</div><div><strong>' + (diff === 0 ? 'Mantener' : 'Quieres ' + dirLabel + ' ' + diffDisplay + ' ' + unitFor(selectedMetric)) + '</strong><span>' + (diff === 0 ? 'Elige una meta distinta para ver el ritmo.' : 'Ritmo orientativo: ' + displayValue(selectedMetric, perWeek) + ' ' + unitFor(selectedMetric) + ' por semana.') + '</span></div>';
        };
        metricSelect.addEventListener('change', () => {
          if (metricSelect.value !== selectedMetric) targetInput.value = '';
          selectedMetric = metricSelect.value;
          update();
        });
        targetInput.addEventListener('input', update);
        formByName(el, 'targetDate').addEventListener('change', update);
        update();
        if (goal) {
          $('[data-goal-delete]', el).addEventListener('click', async () => {
            const ok = await confirmAction({ title: 'Quitar objetivo corporal', message: 'Tu progreso y tus medidas se mantienen. Solo desaparece la meta.', confirmLabel: 'Quitar objetivo', danger: true, icon: 'target' });
            if (!ok) return;
            state.bodyGoal = null;
            scheduleSave(true);
            closeModal();
            refresh();
            toast('Objetivo corporal eliminado.', { tone: 'success' });
          });
        }
      },
      onSubmit: ({ form, close, showError }) => {
        if (!state.profile.heightCm && selectedMetric === 'weight') {
          // El IMC no es imprescindible para el objetivo; no bloqueamos.
        }
        const targetDisplay = formNumber(form, 'target');
        const targetDate = form.elements.targetDate.value;
        if (targetDisplay == null || targetDisplay <= 0) throw new Error('Escribe una meta válida.');
        if (!targetDate || !C.parseISODate(targetDate)) throw new Error('Elige una fecha objetivo.');
        if (targetDate <= C.todayISO()) throw new Error('La fecha objetivo debe ser futura.');
        const start = goal && goal.metric === selectedMetric && startValue != null ? startValue : metricCurrent();
        const targetCanonical = unitToCanonical(selectedMetric, targetDisplay);
        if (start == null) throw new Error('No hay un valor de partida para esta métrica.');
        if (Math.abs(targetCanonical - start) < 0.05) throw new Error('La meta debe ser distinta de tu punto de partida.');
        const info = C.metricInfo(selectedMetric);
        if (info.unit === 'weight' && (targetCanonical < 15 || targetCanonical > 400)) throw new Error('La meta de peso debe estar entre 15 y 400 kg (o su equivalente).');
        if (selectedMetric === 'fat' && (targetCanonical < 2 || targetCanonical > 70)) throw new Error('La meta de grasa corporal debe estar entre 2 y 70 %.');
        if (selectedMetric === 'muscle' && (targetCanonical < 1 || targetCanonical > 150)) throw new Error('La meta de masa muscular debe estar entre 1 y 150 kg (o su equivalente).');
        if (info.unit === 'length' && (targetCanonical < 20 || targetCanonical > 250)) throw new Error('La meta de cintura debe ser válida.');
        state.bodyGoal = {
          metric: selectedMetric,
          startValue: start,
          targetValue: targetCanonical,
          startDate: goal && goal.metric === selectedMetric ? goal.startDate : latest.date,
          targetDate,
          createdAt: goal ? goal.createdAt : new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        scheduleSave(true);
        close();
        refresh();
        toast('Objetivo actualizado. Ya puedes seguir tu progreso.', { tone: 'success' });
        if (!state.profile.heightCm) {
          setTimeout(() => toast('Añade tu altura en el perfil para contextualizar tus datos con el IMC.', { tone: 'info', duration: 5500 }), 500);
        }
      }
    });
  }

  function formByName(el, name) {
    const form = el.tagName === 'FORM' ? el : $('form', el);
    return form && form.elements ? form.elements[name] : null;
  }

  function unitToCanonical(metric, value) {
    const info = C.metricInfo(metric);
    if (info.unit === 'weight') return C.unitToKg(value, wUnit());
    if (info.unit === 'length') return C.unitToCm(value, hUnit());
    return value;
  }

  /* ------------------------------------------------------------------ *
   * Fotos
   * ------------------------------------------------------------------ */

  function openPhotoUploadModal() {
    let processed = null;
    let previewUrl = null;
    openModal({
      eyebrow: 'FOTO DE PROGRESO',
      title: 'Guarda este momento.',
      subtitle: 'La luz, la postura y el tiempo hacen el resto. Aceptamos HEIC/HEIF y lo convertimos en tu dispositivo.',
      size: 'lg',
      body:
        '<div class="photo-upload-grid">' +
        '<div class="photo-dropzone" id="photo-dropzone">' +
        '<input type="file" id="photo-file-input" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.avif,.gif,.heic,.heif" hidden>' +
        '<div class="photo-drop-empty" id="photo-drop-empty"><span class="photo-drop-icon">' + icon('camera') + '</span><strong>Arrastra una foto o elige un archivo</strong><p>JPG, PNG, HEIC/HEIF, WebP, AVIF o GIF · máx. 35 MB</p><button type="button" class="btn btn--secondary btn--small" data-photo-pick>Elegir foto</button><small>' + icon('lock') + ' Se procesa aquí, nunca se sube.</small></div>' +
        '<div class="photo-drop-preview" id="photo-drop-preview" hidden><img id="photo-preview-img" alt="Previsualización de la foto"><div class="photo-preview-overlay"><span id="photo-file-name"></span><button type="button" class="btn btn--small btn--lime" data-photo-pick>Cambiar foto</button></div></div>' +
        '</div>' +
        '<div class="photo-meta-form">' +
        '<label class="field"><span>Fecha de la foto</span><input class="input" type="date" name="date" required max="' + C.todayISO() + '" value="' + C.todayISO() + '"></label>' +
        '<label class="field"><span>Ángulo / tipo</span><select class="select" name="type"><option value="frente">Frente</option><option value="perfil">Perfil</option><option value="espalda">Espalda</option><option value="detalle">Detalle</option><option value="otro">Otra</option></select></label>' +
        '<label class="field"><span>Peso ese día (opcional)</span><div class="input-affix"><input class="input" type="number" name="weight" inputmode="decimal" step="0.1" min="0" value="' + (latestM() && latestM().weightKg != null ? inputNum(C.kgToUnit(latestM().weightKg, wUnit()), 1) : '') + '" placeholder="—"><span class="affix-label">' + C.weightUnitLabel(wUnit()) + '</span></div></label>' +
        '<label class="field"><span>Nota (opcional)</span><textarea class="textarea" name="caption" rows="3" maxlength="240" placeholder="Cómo te sentías, qué ha cambiado…"></textarea></label>' +
        '</div></div>' +
        '<div class="privacy-inline">' + icon('lock') + ' La foto se comprime y se guarda en este navegador. No se envía a ningún servidor.</div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary" disabled>' + icon('camera') + 'Guardar foto</button>',
      onMount: ({ el, showError }) => {
        const fileInput = $('#photo-file-input', el);
        const dropzone = $('#photo-dropzone', el);
        const empty = $('#photo-drop-empty', el);
        const preview = $('#photo-drop-preview', el);
        const previewImg = $('#photo-preview-img', el);
        const fileName = $('#photo-file-name', el);
        const submit = $('[type="submit"]', el);
        const pick = () => fileInput.click();
        $$('[data-photo-pick]', el).forEach((btn) => btn.addEventListener('click', pick));
        dropzone.addEventListener('dragover', (event) => { event.preventDefault(); dropzone.classList.add('is-dragover'); });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
        dropzone.addEventListener('drop', (event) => {
          event.preventDefault();
          dropzone.classList.remove('is-dragover');
          const file = event.dataTransfer.files && event.dataTransfer.files[0];
          if (file) processFile(file);
        });
        fileInput.addEventListener('change', () => {
          const file = fileInput.files && fileInput.files[0];
          if (file) processFile(file);
        });
        async function processFile(file) {
          showError('');
          if (!isImageFile(file)) {
            showError('Ese archivo no es una imagen compatible. Prueba con JPG, PNG, HEIC o WebP.');
            return;
          }
          if (file.size > 35 * 1024 * 1024) {
            showError('La foto supera los 35 MB. Prueba con una copia más pequeña.');
            return;
          }
          submit.disabled = true;
          empty.hidden = false;
          preview.hidden = true;
          empty.innerHTML = '<div class="upload-processing"><span class="spinner"></span><strong>Preparando la foto…</strong><p>Optimizando para que ocupe lo justo.</p></div>';
          try {
            processed = await compressPhoto(file);
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            previewUrl = URL.createObjectURL(processed.display);
            previewImg.src = previewUrl;
            fileName.textContent = file.name + (processed.converted ? ' · HEIC convertido' : '');
            empty.hidden = true;
            preview.hidden = false;
            submit.disabled = false;
          } catch (error) {
            empty.hidden = false;
            preview.hidden = true;
            showError(error.message || 'No se ha podido procesar la foto.');
            empty.innerHTML = '<div class="photo-drop-empty"><span class="photo-drop-icon">' + icon('alert') + '</span><strong>No se ha podido abrir la foto</strong><p>Prueba con JPG o PNG.</p><button type="button" class="btn btn--secondary btn--small" data-photo-pick>Elegir otra</button></div>';
            $$('[data-photo-pick]', el).forEach((btn) => btn.addEventListener('click', pick));
          }
        }
      },
      onClose: () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
      },
      onSubmit: async ({ form, close, showError }) => {
        if (!processed) {
          showError('Elige una foto antes de guardar.');
          throw new Error('Elige una foto antes de guardar.');
        }
        const date = form.elements.date.value;
        if (!date || !C.parseISODate(date)) throw new Error('Elige una fecha válida para la foto.');
        const weightRaw = formNumber(form, 'weight');
        const weightKg = weightRaw != null ? C.unitToKg(weightRaw, wUnit()) : null;
        if (weightKg != null && (weightKg < 15 || weightKg > 400)) throw new Error('El peso de la foto no parece válido.');
        const photo = {
          id: C.uid('photo'),
          date,
          type: form.elements.type.value,
          caption: String(form.elements.caption.value || '').trim(),
          weightKg,
          createdAt: new Date().toISOString()
        };
        try {
          await photoPut(photo.id, { display: processed.display, thumb: processed.thumb, mime: 'image/jpeg' });
        } catch (error) {
          throw new Error('No se ha podido guardar la foto en este navegador: ' + error.message);
        }
        state.photos.push(photo);
        scheduleSave(true);
        close();
        if (parseHash().sub !== 'fotos') navigate('#/perfil/fotos');
        else refresh();
        toast('Foto guardada. El cambio también cuenta.', { tone: 'success' });
      }
    });
  }

  async function openPhotoLightbox(photoId) {
    const photo = state.photos.find((p) => p.id === photoId);
    if (!photo) return;
    openModal({
      className: 'modal--photo',
      size: 'xl',
      eyebrow: C.formatDateShort(photo.date),
      title: 'Tu foto de progreso',
      body: '<div class="lightbox-content"><div class="lightbox-image-wrap"><span class="lightbox-loading"><span class="spinner"></span></span><img id="lightbox-photo" alt="Foto de progreso del ' + C.formatDateShort(photo.date) + '"></div><div class="lightbox-meta"><div><span class="mini-label">FOTO DE PROGRESO</span><h3>' + esc(PHOTO_TYPE_LABELS[photo.type] || 'Foto') + ' · ' + C.formatDate(photo.date, 'long') + '</h3><p>' + (photo.caption ? esc(photo.caption) : 'Sin nota para esta foto.') + '</p></div><div class="lightbox-facts"><span><strong>' + (photo.weightKg != null ? fmtW(photo.weightKg) : '—') + '</strong> peso</span><span><strong>' + esc(PHOTO_TYPE_LABELS[photo.type] || '—') + '</strong> tipo</span></div><div class="lightbox-actions"><button type="button" class="btn btn--secondary btn--small" data-lightbox-edit>' + icon('edit') + 'Editar detalles</button><button type="button" class="btn btn--danger-ghost btn--small" data-lightbox-delete>' + icon('trash') + 'Eliminar</button></div></div></div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cerrar</button>' + (state.photos.length >= 2 ? '<button type="button" class="btn btn--secondary" data-lightbox-compare>' + icon('compare') + 'Comparar</button>' : ''),
      onMount: async ({ el }) => {
        const url = await getDisplayUrl(photo.id);
        const img = $('#lightbox-photo', el);
        const loading = $('.lightbox-loading', el);
        if (url && img) {
          img.src = url;
          if (loading) loading.remove();
        } else if (loading) {
          loading.innerHTML = '<span class="photo-skeleton">' + icon('photo') + '</span><p>Imagen no disponible</p>';
        }
        $('[data-lightbox-edit]', el).addEventListener('click', () => {
          closeModal();
          setTimeout(() => openEditPhotoModal(photo.id), 80);
        });
        $('[data-lightbox-delete]', el).addEventListener('click', async () => {
          const ok = await confirmAction({ title: 'Eliminar esta foto', message: 'Se borrará del dispositivo. Esta acción no se puede deshacer.', confirmLabel: 'Eliminar foto', danger: true, icon: 'trash' });
          if (!ok) return;
          state.photos = state.photos.filter((p) => p.id !== photo.id);
          await photoDelete(photo.id);
          scheduleSave(true);
          closeModal();
          refresh();
          toast('Foto eliminada.', { tone: 'success' });
        });
        const compareBtn = $('[data-lightbox-compare]', el);
        if (compareBtn) compareBtn.addEventListener('click', () => { closeModal(); setTimeout(openCompareModal, 80); });
      }
    });
  }

  function openEditPhotoModal(photoId) {
    const photo = state.photos.find((p) => p.id === photoId);
    if (!photo) return;
    openModal({
      eyebrow: 'EDITAR FOTO',
      title: 'Ajusta los detalles.',
      size: 'sm',
      body: '<label class="field"><span>Fecha</span><input class="input" type="date" name="date" required max="' + C.todayISO() + '" value="' + attrc(photo.date) + '"></label>' +
        '<label class="field"><span>Tipo</span><select class="select" name="type">' + Object.entries(PHOTO_TYPE_LABELS).map(([key, label]) => '<option value="' + key + '"' + (photo.type === key ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></label>' +
        '<label class="field"><span>Peso</span><div class="input-affix"><input class="input" type="number" step="0.1" min="0" name="weight" value="' + (photo.weightKg != null ? inputNum(C.kgToUnit(photo.weightKg, wUnit()), 1) : '') + '"><span class="affix-label">' + C.weightUnitLabel(wUnit()) + '</span></div></label>' +
        '<label class="field"><span>Nota</span><textarea class="textarea" name="caption" rows="3" maxlength="240">' + esc(photo.caption || '') + '</textarea></label>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">Guardar</button>',
      onSubmit: ({ form, close }) => {
        const date = form.elements.date.value;
        if (!date) throw new Error('Elige una fecha válida.');
        const weightRaw = formNumber(form, 'weight');
        photo.date = date;
        photo.type = form.elements.type.value;
        photo.weightKg = weightRaw != null ? C.unitToKg(weightRaw, wUnit()) : null;
        photo.caption = String(form.elements.caption.value || '').trim();
        scheduleSave(true);
        close();
        refresh();
        toast('Foto actualizada.', { tone: 'success' });
      }
    });
  }

  function openCompareModal() {
    const photos = state.photos.slice().sort((a, b) => a.date.localeCompare(b.date));
    if (photos.length < 2) {
      toast('Necesitas al menos dos fotos para comparar.', { tone: 'info' });
      return;
    }
    const options = (selected) => photos.map((p) => '<option value="' + attrc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + C.formatDateShort(p.date) + ' · ' + (PHOTO_TYPE_LABELS[p.type] || 'Foto') + (p.weightKg != null ? ' · ' + fmtW(p.weightKg) : '') + (p.caption ? ' · ' + esc(p.caption.slice(0, 26)) : '') + '</option>').join('');
    openModal({
      eyebrow: 'COMPARAR PROGRESO',
      title: 'El antes y el ahora.',
      subtitle: 'Dos momentos, una misma historia. Elige las fotos que quieras poner frente a frente.',
      size: 'xl',
      className: 'modal--compare',
      body: '<div class="compare-controls"><label class="field"><span>Antes</span><select class="select" id="compare-before">' + options(photos[0].id) + '</select></label><span class="compare-arrows">' + icon('arrow-right') + '</span><label class="field"><span>Después</span><select class="select" id="compare-after">' + options(photos[photos.length - 1].id) + '</select></label></div>' +
        '<div class="compare-grid"><figure class="compare-frame"><div class="compare-image-wrap"><span class="lightbox-loading"><span class="spinner"></span></span><img id="compare-before-img" alt="Foto anterior"></div><figcaption id="compare-before-caption"></figcaption></figure><figure class="compare-frame"><div class="compare-image-wrap"><span class="lightbox-loading"><span class="spinner"></span></span><img id="compare-after-img" alt="Foto posterior"></div><figcaption id="compare-after-caption"></figcaption></figure></div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cerrar</button><button type="button" class="btn btn--secondary" data-compare-download>' + icon('download') + 'Guardar comparación</button>',
      onMount: ({ el }) => {
        const beforeSelect = $('#compare-before', el);
        const afterSelect = $('#compare-after', el);
        let beforeUrl = null;
        let afterUrl = null;
        const load = async () => {
          const before = photos.find((p) => p.id === beforeSelect.value);
          const after = photos.find((p) => p.id === afterSelect.value);
          if (!before || !after) return;
          const beforeImg = $('#compare-before-img', el);
          const afterImg = $('#compare-after-img', el);
          const beforeCap = $('#compare-before-caption', el);
          const afterCap = $('#compare-after-caption', el);
          const setLoading = (img) => { if (img) img.style.opacity = '0'; };
          setLoading(beforeImg); setLoading(afterImg);
          const [b, a] = await Promise.all([getDisplayUrl(before.id), getDisplayUrl(after.id)]);
          if (b && beforeImg) { beforeImg.src = b; beforeImg.style.opacity = '1'; }
          if (a && afterImg) { afterImg.src = a; afterImg.style.opacity = '1'; }
          const beforeLoading = $('.lightbox-loading', beforeImg ? beforeImg.parentElement : el);
          const afterLoading = $('.lightbox-loading', afterImg ? afterImg.parentElement : el);
          if (beforeLoading) beforeLoading.remove();
          if (afterLoading) afterLoading.remove();
          if (beforeCap) beforeCap.innerHTML = '<strong>' + C.formatDate(before.date, 'long') + '</strong><span>' + (before.weightKg != null ? fmtW(before.weightKg) : '—') + ' · ' + esc(PHOTO_TYPE_LABELS[before.type] || 'Foto') + '</span>';
          if (afterCap) afterCap.innerHTML = '<strong>' + C.formatDate(after.date, 'long') + '</strong><span>' + (after.weightKg != null ? fmtW(after.weightKg) : '—') + ' · ' + esc(PHOTO_TYPE_LABELS[after.type] || 'Foto') + '</span>';
        };
        beforeSelect.addEventListener('change', load);
        afterSelect.addEventListener('change', load);
        load();
        $('[data-compare-download]', el).addEventListener('click', async () => {
          try {
            await exportComparisonImage(photos.find((p) => p.id === beforeSelect.value), photos.find((p) => p.id === afterSelect.value));
          } catch (error) {
            toast(error.message || 'No se pudo generar la comparación.', { tone: 'error' });
          }
        });
      }
    });
  }

  async function exportComparisonImage(before, after) {
    if (!before || !after) return;
    showBusy('Creando la comparación…');
    try {
      const [beforeUrl, afterUrl] = await Promise.all([getDisplayUrl(before.id), getDisplayUrl(after.id)]);
      const load = (src) => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = src; });
      const [imgA, imgB] = await Promise.all([load(beforeUrl), load(afterUrl)]);
      const height = 900;
      const width = 1200;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#f3f0e6';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#14160f';
      ctx.fillRect(0, 0, width, 110);
      ctx.fillStyle = '#d0f656';
      ctx.font = '800 34px Archivo, sans-serif';
      ctx.fillText('SKIBIDIFITNESS', 48, 68);
      ctx.fillStyle = '#f9f7ee';
      ctx.font = '500 18px Archivo, sans-serif';
      ctx.fillText('Comparación de progreso', 820, 65);
      const half = width / 2;
      const drawFit = (img, x, y, w, h) => {
        const scale = Math.min(w / img.width, h / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      };
      drawFit(imgA, 40, 150, half - 60, 560);
      drawFit(imgB, half + 20, 150, half - 60, 560);
      ctx.fillStyle = '#14160f';
      ctx.font = '800 24px Archivo, sans-serif';
      ctx.fillText(C.formatDateShort(before.date) + (before.weightKg != null ? ' · ' + fmtW(before.weightKg) : ''), 48, 760);
      ctx.fillText(C.formatDateShort(after.date) + (after.weightKg != null ? ' · ' + fmtW(after.weightKg) : ''), half + 20, 760);
      ctx.fillStyle = '#6b6d61';
      ctx.font = '400 16px Archivo, sans-serif';
      ctx.fillText('La constancia se ve con el tiempo. Sigue así.', 48, 830);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      downloadBlob(blob, 'skibidifitness-comparacion-' + before.date + '-a-' + after.date + '.jpg');
      toast('Comparación descargada.', { tone: 'success' });
    } finally {
      hideBusy();
    }
  }

  /* ------------------------------------------------------------------ *
   * Báscula · PDF
   * ------------------------------------------------------------------ */

  function initScaleDropzone() {
    const input = $('#scale-file-input');
    if (input && !input.dataset.bound) {
      input.dataset.bound = 'true';
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (file) handleScaleFile(file);
      });
    }
    const dropzone = $('#scale-dropzone');
    if (dropzone && !dropzone.dataset.bound) {
      dropzone.dataset.bound = 'true';
      dropzone.addEventListener('dragover', (event) => {
        event.preventDefault();
        dropzone.classList.add('is-dragover');
      });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
      dropzone.addEventListener('drop', (event) => {
        event.preventDefault();
        dropzone.classList.remove('is-dragover');
        const file = event.dataTransfer.files && event.dataTransfer.files[0];
        if (file) handleScaleFile(file);
      });
    }
  }

  async function handleScaleFile(file) {
    if (!isPdfFile(file)) {
      toast('El informe debe ser un archivo PDF.', { tone: 'error' });
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      toast('El PDF es demasiado grande (máximo 30 MB).', { tone: 'error' });
      return;
    }
    try {
      const result = await extractPdfText(file);
      const parsed = C.parseScaleText(result.text);
      if (!parsed.ok) {
        openScaleError(parsed.error || 'No se han encontrado datos en el PDF.', parsed.text || '', file.name);
        return;
      }
      openScaleImportModal(parsed, file);
    } catch (error) {
      console.error(error);
      let message = 'No se ha podido leer el PDF. Comprueba que no esté protegido o dañado.';
      if (String(error && error.name).includes('Password')) message = 'El PDF está protegido con contraseña. Descarga un informe sin protección e inténtalo otra vez.';
      openScaleError(message, '', file.name);
    }
  }

  function openScaleError(message, text, fileName) {
    openModal({
      eyebrow: 'PDF DE BÁSCULA',
      title: 'No he podido extraer los datos.',
      subtitle: esc(fileName || 'Archivo sin nombre'),
      size: 'md',
      body: '<div class="scale-error-visual">' + icon('file') + icon('alert') + '</div>' +
        '<div class="inline-alert inline-alert--error">' + esc(message) + '</div>' +
        '<p class="modal-center-text">Puedes revisar el texto que sí se ha leído o introducir los valores a mano. Ningún archivo se ha enviado a internet.</p>' +
        (text ? '<details class="raw-pdf-text"><summary>Ver texto extraído del PDF</summary><pre>' + esc(text.slice(0, 5000)) + '</pre></details>' : '') +
        '<div class="inline-info">' + icon('info') + ' Para el autorrelleno, el PDF debe tener texto seleccionable. Los informes escaneados o las fotos de la báscula no contienen texto y hay que rellenarlos manualmente.</div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cerrar</button><button type="button" class="btn btn--primary" data-scale-manual>' + icon('edit') + 'Introducir a mano</button>',
      onMount: ({ el }) => {
        const btn = $('[data-scale-manual]', el);
        if (btn) btn.addEventListener('click', () => { closeModal(); setTimeout(() => openMeasurementModal(), 80); });
      }
    });
  }

  function openScaleImportModal(parsed, file) {
    const weightUnit = wUnit();
    const heightUnit = hUnit();
    const rawW = (kg) => kg != null ? inputNum(C.kgToUnit(kg, weightUnit), 1) : '';
    const rawH = (cm) => cm != null ? inputNum(C.cmToUnit(cm, heightUnit), 1) : '';
    const existingSameDate = state.measurements.filter((m) => m.date === (parsed.date || C.todayISO())).length;
    const fieldsFound = [
      parsed.weightKg != null ? 'peso' : null,
      parsed.bodyFatPct != null ? 'grasa' : null,
      parsed.muscleMassKg != null ? 'músculo' : null,
      parsed.waterPct != null ? 'agua' : null,
      parsed.visceralFat != null ? 'visceral' : null,
      parsed.boneMassKg != null ? 'hueso' : null,
      parsed.bmrKcal != null ? 'TMB' : null,
      parsed.bmi != null ? 'IMC' : null
    ].filter(Boolean);
    openModal({
      eyebrow: 'IMPORTAR BÁSCULA',
      title: 'Estos son los datos detectados.',
      subtitle: esc(file.name) + ' · ' + (parsed.date ? 'fecha detectada ' + C.formatDateShort(parsed.date) : 'sin fecha en el PDF') + ' · ' + fieldsFound.length + ' campos.',
      size: 'lg',
      body:
        '<div class="scale-detected-strip">' + icon('sparkles') + '<div><strong>Revisa antes de guardar</strong><span>Puedes corregir cualquier valor. Lo que no detectemos quedará vacío.</span></div><span class="detected-count">' + fieldsFound.length + '/' + 8 + '</span></div>' +
        (existingSameDate ? '<div class="inline-info">' + icon('info') + ' Ya hay ' + existingSameDate + ' ' + plural(existingSameDate, 'medición') + ' en esta fecha. Se añadirá otra entrada; puedes cambiar la fecha si quieres.' + '</div>' : '') +
        '<div class="form-section"><div class="form-section-head"><span>01</span><div><strong>Composición</strong><small>Valores detectados en el informe.</small></div></div>' +
        '<div class="form-grid form-grid--2">' +
        '<label class="field"><span>Fecha</span><input class="input" type="date" name="date" required max="' + C.todayISO() + '" value="' + (parsed.date || C.todayISO()) + '"></label>' +
        fieldNumber('weight', 'Peso', rawW(parsed.weightKg), weightUnit, { step: '0.1', min: '1' }) +
        fieldNumber('bodyFat', 'Grasa corporal', parsed.bodyFatPct, '%', { step: '0.1', min: '1', max: '70' }) +
        fieldNumber('muscleMass', 'Masa muscular', rawW(parsed.muscleMassKg), weightUnit, { step: '0.1', min: '1' }) +
        fieldNumber('water', 'Agua corporal', parsed.waterPct, '%', { step: '0.1', min: '10', max: '90' }) +
        fieldNumber('visceral', 'Grasa visceral', parsed.visceralFat, 'nivel', { step: '1', min: '1', max: '60' }) +
        fieldNumber('boneMass', 'Masa ósea', rawW(parsed.boneMassKg), weightUnit, { step: '0.1', min: '0.1', max: '15' }) +
        fieldNumber('bmr', 'Metabolismo basal', parsed.bmrKcal, 'kcal', { step: '1', min: '400', max: '6000' }) +
        fieldNumber('bmi', 'IMC', parsed.bmi, '', { step: '0.1', min: '8', max: '80' }) +
        '</div></div>' +
        '<label class="field"><span>Nota</span><input class="input" type="text" name="note" maxlength="240" value="Importado desde PDF de báscula" placeholder="Opcional"></label>' +
        '<details class="raw-pdf-text"><summary>Ver texto leído del PDF</summary><pre>' + esc((parsed.text || '').slice(0, 5000)) + '</pre></details>' +
        '<div class="inline-info">' + icon('shield') + ' El archivo PDF no se guarda. Solo conservaremos los valores que confirmes.</div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">' + icon('check') + 'Guardar y analizar</button>',
      onSubmit: ({ form, close }) => {
        const date = form.elements.date.value;
        if (!date || !C.parseISODate(date)) throw new Error('Elige una fecha válida.');
        const weight = C.unitToKg(formNumber(form, 'weight'), weightUnit);
        const bodyFat = formNumber(form, 'bodyFat');
        const muscle = C.unitToKg(formNumber(form, 'muscleMass'), weightUnit);
        const water = formNumber(form, 'water');
        const visceral = formNumber(form, 'visceral');
        const bone = C.unitToKg(formNumber(form, 'boneMass'), weightUnit);
        const bmr = formNumber(form, 'bmr');
        const bmi = formNumber(form, 'bmi');
        if (weight != null && (weight < 15 || weight > 400)) throw new Error('El peso detectado no parece válido.');
        if (bodyFat != null && (bodyFat < 1 || bodyFat > 70)) throw new Error('La grasa corporal detectada no parece válida.');
        if (muscle != null && weight != null && muscle > weight) throw new Error('La masa muscular no puede ser mayor que el peso total.');
        if (water != null && (water < 10 || water > 90)) throw new Error('El porcentaje de agua no parece válido.');
        if (visceral != null && (visceral < 1 || visceral > 60)) throw new Error('La grasa visceral no parece válida.');
        if (bone != null && (bone < 0.1 || bone > 15)) throw new Error('La masa ósea no parece válida.');
        if (bmr != null && (bmr < 400 || bmr > 6000)) throw new Error('El metabolismo basal no parece válido.');
        if (bmi != null && (bmi < 8 || bmi > 80)) throw new Error('El IMC no parece válido.');
        if ([weight, bodyFat, muscle, water, visceral, bone, bmr, bmi].every((v) => v == null)) {
          throw new Error('No hay ningún dato para guardar. Corrige al menos un campo.');
        }
        const measurement = {
          id: C.uid('m'),
          date,
          weightKg: weight,
          bodyFatPct: bodyFat,
          muscleMassKg: muscle,
          waterPct: water,
          visceralFat: visceral,
          boneMassKg: bone,
          bmrKcal: bmr,
          bmi,
          waistCm: null,
          note: String(form.elements.note.value || '').trim(),
          source: 'scale',
          scaleFileName: file.name,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        state.measurements.push(measurement);
        state.meta.onboarded = true;
        scheduleSave(true);
        close();
        if (parseHash().sub !== 'bascula') navigate('#/perfil/bascula');
        else refresh();
        const analysis = C.analyzeMeasurement({ state, measurement });
        toast('Báscula guardada. ' + (analysis.bmi ? 'IMC ' + C.fmtNumber(analysis.bmi, 1) + '. ' : '') + 'Lectura objetiva lista abajo.', { tone: 'success', duration: 6000 });
        if (!state.bodyGoal) {
          setTimeout(() => toast('Tu lectura está lista. Define un objetivo para comparar el avance.', {
            tone: 'info',
            duration: 7000,
            action: { label: 'Crear objetivo', onClick: () => openGoalModal() }
          }), 900);
        }
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Entrenamientos · creación y edición
   * ------------------------------------------------------------------ */

  function workoutTypeFields(type) {
    return '<div class="workout-type-fields" data-type-fields="' + type + '"' + (type === 'strength' ? '' : ' hidden') + '>' +
      (type === 'strength' ? '<div class="type-explainer">' + icon('dumbbell') + '<div><strong>Fuerza</strong><span>Crearás la sesión y después añadirás máquinas o ejercicios con sus series, pesos y repeticiones.</span></div></div><div class="form-grid form-grid--2" style="margin-top:12px"><label class="field"><span>Unidad de peso de esta sesión</span><select class="select" name="weightUnit"><option value="kg"' + (wUnit() === 'kg' ? ' selected' : '') + '>Kilogramos (kg)</option><option value="lb"' + (wUnit() === 'lb' ? ' selected' : '') + '>Libras (lb)</option></select><small>Cada entrenamiento conserva su unidad.</small></label></div>' : '') +
      (type === 'cardio' ? '<div class="form-grid form-grid--2">' +
        '<label class="field"><span>Actividad</span><select class="select" name="activity">' + C.ACTIVITY_PRESETS.map((a) => '<option value="' + attrc(a.name) + '">' + esc(a.name) + '</option>').join('') + '</select></label>' +
        '<label class="field"><span>Distancia</span><div class="input-affix"><input class="input" type="number" name="distance" inputmode="decimal" min="0" step="0.01" placeholder="0,00"><select class="affix-select" name="distanceUnit" aria-label="Unidad de distancia"><option value="km">km</option><option value="mi">mi</option><option value="m">m</option></select></div></label>' +
        '<label class="field"><span>Duración</span><input class="input" type="text" name="cardioDuration" inputmode="numeric" placeholder="Ej. 32:00 o 1:05:00"><small>Minutos:segundos o horas:minutos:segundos.</small></label>' +
        '<label class="field"><span>Desnivel positivo (m)</span><input class="input" type="number" name="elevation" inputmode="decimal" min="0" placeholder="Opcional"></label>' +
        '<label class="field"><span>FC media (ppm)</span><input class="input" type="number" inputmode="numeric" min="30" max="250" placeholder="Opcional"></label>' +
        '<label class="field"><span>Calorías</span><input class="input" type="number" inputmode="numeric" min="0" placeholder="Opcional"></label>' +
        '</div><div class="inline-info">' + icon('info') + ' Podrás completar inclinación, máximo de pulso y otros datos al abrir la sesión.</div>' : '') +
      (type === 'mobility' || type === 'custom' ? '<div class="form-grid form-grid--2">' +
        '<label class="field"><span>Tipo de sesión</span><input class="input" type="text" name="customLabel' + (type === 'mobility' ? 'Mobility' : 'Custom') + '" maxlength="60" placeholder="' + (type === 'mobility' ? 'Movilidad, estiramientos…' : 'Yoga, escalada, baile…') + '"></label>' +
        '<label class="field"><span>Duración (min)</span><input class="input" type="number" name="customDuration' + (type === 'mobility' ? 'Mobility' : 'Custom') + '" inputmode="numeric" min="0" max="1440" placeholder="Opcional"></label>' +
        '</div>' : '') +
      '</div>';
  }

  function openWorkoutModal(initialType) {
    let selectedType = ['strength', 'cardio', 'mobility', 'custom'].includes(initialType) ? initialType : 'strength';
    const today = C.todayISO();
    const defaultTitle = C.defaultWorkoutTitle(today);
    openModal({
      eyebrow: 'NUEVO ENTRENAMIENTO',
      title: '¿Qué haces hoy?',
      subtitle: 'Crea la sesión de hoy o planifica la de otro día. Después podrás añadir ejercicios, series y datos.',
      size: 'lg',
      body:
        '<div class="workout-type-picker" role="radiogroup" aria-label="Tipo de entrenamiento">' +
        [['strength', 'Fuerza', 'Máquinas, barras y peso corporal', 'dumbbell'], ['cardio', 'Cardio', 'Correr, bici, nadar, remar…', 'run'], ['mobility', 'Movilidad', 'Estiramientos y recuperación', 'heart'], ['custom', 'Otro', 'Yoga, escalada, baile…', 'sparkles']].map(([value, label, desc, ic]) => '<label class="workout-type-option' + (selectedType === value ? ' is-active' : '') + '"><input type="radio" name="type" value="' + value + '"' + (selectedType === value ? ' checked' : '') + '><span class="workout-type-icon">' + icon(ic) + '</span><strong>' + label + '</strong><small>' + desc + '</small></label>').join('') +
        '</div>' +
        '<div class="form-grid form-grid--2">' +
        '<label class="field"><span>Fecha</span><input class="input" type="date" name="date" required value="' + today + '" max="' + C.addMonths(today, 12) + '"></label>' +
        '<label class="field"><span>Estado</span><select class="select" name="status"><option value="done">Hecho / lo estoy haciendo</option><option value="planned">Planificado</option></select></label>' +
        '<label class="field field--full"><span>Nombre</span><input class="input" type="text" name="title" maxlength="80" value="' + attrc(defaultTitle) + '" required></label>' +
        '</div>' +
        '<div id="workout-type-sections">' + ['strength', 'cardio', 'mobility', 'custom'].map(workoutTypeFields).join('') + '</div>' +
        '<label class="field"><span>Notas</span><textarea class="textarea" name="notes" rows="2" maxlength="500" placeholder="Objetivo de la sesión, sensaciones, condiciones…"></textarea></label>' +
        '<div class="inline-info">' + icon('info') + ' Las sesiones aparecen en tu historial por fecha. El nombre se puede cambiar siempre.</div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">' + icon('plus') + 'Crear entrenamiento</button>',
      onMount: ({ el }) => {
        const dateInput = formByName(el, 'date');
        const titleInput = formByName(el, 'title');
        let lastAutoTitle = defaultTitle;
        const showSections = () => {
          $$('[data-type-fields]', el).forEach((section) => { section.hidden = section.dataset.typeFields !== selectedType; });
          $$('.workout-type-option', el).forEach((option) => {
            const input = $('input', option);
            option.classList.toggle('is-active', input.checked);
          });
        };
        $$('input[name="type"]', el).forEach((input) => input.addEventListener('change', () => {
          selectedType = input.checked ? input.value : selectedType;
          showSections();
        }));
        dateInput.addEventListener('change', () => {
          if (!dateInput.value) return;
          if (!titleInput.value || titleInput.value === lastAutoTitle) {
            lastAutoTitle = C.defaultWorkoutTitle(dateInput.value);
            titleInput.value = lastAutoTitle;
          }
          const status = formByName(el, 'status');
          if (status && dateInput.value > today) status.value = 'planned';
        });
        titleInput.addEventListener('input', () => { if (titleInput.value !== lastAutoTitle) lastAutoTitle = null; });
        showSections();
      },
      onSubmit: ({ form, close }) => {
        const date = form.elements.date.value;
        const title = String(form.elements.title.value || '').trim();
        if (!date || !C.parseISODate(date)) throw new Error('Elige una fecha válida.');
        if (!title) throw new Error('Ponle un nombre al entrenamiento.');
        const type = selectedType;
        const base = {
          id: C.uid('w'),
          date,
          title,
          type,
          status: form.elements.status.value === 'planned' ? 'planned' : 'done',
          notes: String(form.elements.notes.value || '').trim(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        if (type === 'cardio') {
          const activity = form.elements.activity ? form.elements.activity.value : 'Correr al aire libre';
          const unit = form.elements.distanceUnit ? form.elements.distanceUnit.value : dUnit();
          const distanceRaw = formNumber(form, 'distance');
          const distanceKm = distanceRaw != null ? C.distanceToKm(distanceRaw, unit) : null;
          const durationSec = form.elements.cardioDuration ? C.parseDuration(form.elements.cardioDuration.value) : null;
          if ((distanceRaw == null || distanceRaw === 0) && !durationSec) throw new Error('Añade al menos una distancia o una duración para la sesión de cardio.');
          const avgHr = formNumber(form, 'avgHr');
          if (avgHr != null && (avgHr < 30 || avgHr > 250)) throw new Error('La frecuencia cardiaca media no parece válida.');
          base.cardio = {
            activity,
            activityGroup: C.groupForActivity(activity),
            distanceKm,
            distanceUnit: unit,
            durationSec,
            elevationM: formNumber(form, 'elevation'),
            avgHr,
            calories: formNumber(form, 'calories'),
            inclinePct: null,
            source: 'manual'
          };
          base.durationMin = durationSec ? Math.round(durationSec / 60) : null;
          base.weightUnit = wUnit();
        } else if (type === 'mobility' || type === 'custom') {
          const suffix = type === 'mobility' ? 'Mobility' : 'Custom';
          base.customLabel = String((form.elements['customLabel' + suffix] && form.elements['customLabel' + suffix].value) || '').trim();
          const minutes = formNumber(form, 'customDuration' + suffix);
          if (minutes != null && (minutes < 0 || minutes > 1440)) throw new Error('La duración debe estar entre 0 y 1.440 minutos.');
          base.durationMin = minutes;
        } else {
          base.weightUnit = form.elements.weightUnit && form.elements.weightUnit.value === 'lb' ? 'lb' : (form.elements.weightUnit ? 'kg' : wUnit());
          base.exercises = [];
        }
        const workout = C.normalizeWorkout(base);
        state.workouts.push(workout);
        state.meta.onboarded = true;
        scheduleSave(true);
        close();
        navigate('#/entrenamiento/sesion/' + encodeURIComponent(workout.id));
        toast('Entrenamiento creado. ' + (type === 'strength' ? 'Añade los ejercicios que vas a hacer.' : 'Puedes completar los datos en la sesión.'), { tone: 'success' });
      }
    });
  }

  function openEditWorkoutModal(workoutId) {
    const workout = workoutById(workoutId);
    if (!workout) return;
    const typeLabels = { strength: 'Fuerza', cardio: 'Cardio', mobility: 'Movilidad', custom: 'Personalizado' };
    openModal({
      eyebrow: 'EDITAR ENTRENAMIENTO',
      title: 'Los datos de la sesión.',
      subtitle: typeLabels[workout.type] + ' · creado el ' + C.formatDateShort(workout.date),
      size: 'md',
      body:
        '<div class="form-grid form-grid--2">' +
        '<label class="field field--full"><span>Nombre</span><input class="input" type="text" name="title" maxlength="80" required value="' + attrc(workout.title) + '" autofocus></label>' +
        '<label class="field"><span>Fecha</span><input class="input" type="date" name="date" required value="' + attrc(workout.date) + '"></label>' +
        '<label class="field"><span>Estado</span><select class="select" name="status"><option value="done"' + (workout.status === 'done' ? ' selected' : '') + '>Hecho</option><option value="planned"' + (workout.status === 'planned' ? ' selected' : '') + '>Planificado</option></select></label>' +
        '<label class="field"><span>Duración (min)</span><input class="input" type="number" name="durationMin" inputmode="numeric" min="0" max="1440" value="' + (workout.durationMin || '') + '"></label>' +
        (workout.type === 'strength' ? '<label class="field"><span>Unidad de peso de esta sesión</span><select class="select" name="weightUnit"><option value="kg"' + ((workout.weightUnit || 'kg') === 'kg' ? ' selected' : '') + '>Kilogramos (kg)</option><option value="lb"' + (workout.weightUnit === 'lb' ? ' selected' : '') + '>Libras (lb)</option></select><small>Los pesos ya registrados se convierten automáticamente.</small></label>' : '') +
        (workout.type === 'mobility' || workout.type === 'custom' ? '<label class="field"><span>Tipo o etiqueta</span><input class="input" type="text" name="customLabel" maxlength="60" value="' + attrc(workout.customLabel || '') + '"></label>' : '') +
        '<label class="field field--full"><span>Notas</span><textarea class="textarea" name="notes" rows="3" maxlength="500">' + esc(workout.notes) + '</textarea></label>' +
        '</div>' +
        '<div class="inline-info">' + icon('info') + ' Los ejercicios y las series se editan directamente en la sesión.</div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">' + icon('check') + 'Guardar cambios</button>',
      onSubmit: ({ form, close }) => {
        const title = String(form.elements.title.value || '').trim();
        if (!title || !form.elements.date.value) throw new Error('El nombre y la fecha son obligatorios.');
        workout.title = title;
        workout.date = form.elements.date.value;
        workout.status = form.elements.status.value;
        const duration = formNumber(form, 'durationMin');
        workout.durationMin = duration != null && duration >= 0 ? duration : null;
        workout.notes = String(form.elements.notes.value || '').trim();
        if (form.elements.weightUnit) workout.weightUnit = form.elements.weightUnit.value === 'lb' ? 'lb' : 'kg';
        if (form.elements.customLabel) workout.customLabel = String(form.elements.customLabel.value || '').trim();
        workout.updatedAt = new Date().toISOString();
        scheduleSave(true);
        close();
        refresh();
        toast('Entrenamiento actualizado.', { tone: 'success' });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Entrenamientos · ejercicios dentro de una sesión
   * ------------------------------------------------------------------ */

  async function openAddExercisePicker(workoutId) {
    const workout = workoutById(workoutId);
    if (!workout) return;
    const exercises = state.exercises.filter((e) => !e.archived);
    const currentIds = new Set((workout.exercises || []).map((e) => e.exerciseId));
    const renderItems = (filter) => exercises.filter((e) => !filter || e.name.toLowerCase().includes(filter)).map((e) => {
      const already = currentIds.has(e.id);
      return '<button type="button" class="exercise-pick-item" data-pick-exercise="' + attrc(e.id) + '"' + (already ? ' disabled' : '') + '><span class="exercise-glyph exercise-glyph--' + (e.type === 'bodyweight' ? 'body' : 'weight') + '">' + icon('dumbbell') + '</span><span class="exercise-pick-copy"><strong>' + esc(e.name) + '</strong><small>' + esc(e.muscle) + ' · ' + (e.type === 'bodyweight' ? 'Peso corporal' : esc(e.equipment)) + '</small></span><span class="exercise-pick-action">' + (already ? 'Añadido' : icon('plus')) + '</span></button>';
    }).join('');
    openModal({
      eyebrow: 'AÑADIR EJERCICIO',
      title: 'Elige de tu biblioteca.',
      subtitle: '¿No está? Crea una máquina o ejercicio propio en segundos.',
      size: 'md',
      body: '<div class="search-field search-field--modal">' + icon('search') + '<input type="search" id="exercise-picker-search" placeholder="Buscar ejercicio…" aria-label="Buscar ejercicio" autocomplete="off"></div>' +
        '<div class="exercise-pick-list" id="exercise-pick-list">' + renderItems('') + '</div>' +
        '<div class="exercise-pick-empty" id="exercise-pick-empty" hidden><p>No hay coincidencias.</p></div>' +
        '<button type="button" class="btn btn--secondary btn--full" data-pick-create>' + icon('plus') + 'Crear un ejercicio nuevo</button>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button>',
      onMount: ({ el }) => {
        const search = $('#exercise-picker-search', el);
        search.addEventListener('input', () => {
          const query = search.value.trim().toLowerCase();
          const list = $('#exercise-pick-list', el);
          list.innerHTML = renderItems(query);
          $('#exercise-pick-empty', el).hidden = Boolean(list.children.length);
          attachPickListeners(el, workout);
        });
        attachPickListeners(el, workout);
        $('[data-pick-create]', el).addEventListener('click', () => {
          openExerciseModal(null, {
            onSaved: (exercise) => addExerciseToSession(workout.id, exercise)
          });
        });
      }
    });
  }

  function attachPickListeners(el, workout) {
    $$('[data-pick-exercise]', el).forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = 'true';
      btn.addEventListener('click', () => {
        const exercise = exerciseById(btn.dataset.pickExercise);
        if (exercise) addExerciseToSession(workout.id, exercise);
      });
    });
  }

  function addExerciseToSession(workoutId, exercise) {
    const workout = workoutById(workoutId);
    if (!workout || !exercise) return;
    workout.exercises = workout.exercises || [];
    if (workout.exercises.some((e) => e.exerciseId === exercise.id)) {
      toast('Ese ejercicio ya está en la sesión.', { tone: 'info' });
      return;
    }
    workout.exercises.push({
      id: C.uid('we'),
      exerciseId: exercise.id,
      name: exercise.name,
      type: exercise.type,
      muscle: exercise.muscle,
      equipment: exercise.equipment,
      sets: [{ id: C.uid('set'), weightKg: null, reps: 0, rpe: null, done: true }]
    });
    workout.updatedAt = new Date().toISOString();
    closeModal();
    scheduleSave(true);
    const targetRoute = '#/entrenamiento/sesion/' + encodeURIComponent(workout.id);
    if (window.location.hash !== targetRoute) navigate(targetRoute);
    else refresh();
    toast(exercise.name + ' añadido a la sesión.', { tone: 'success' });
  }

  function openExerciseModal(exerciseId, options) {
    const opts = options || {};
    const existing = exerciseId ? exerciseById(exerciseId) : null;
    if (existing && !existing.custom) {
      toast('Los ejercicios base no se pueden editar. Crea uno propio si necesitas otra variante.', { tone: 'info' });
      return;
    }
    openModal({
      eyebrow: existing ? 'EDITAR EJERCICIO' : 'NUEVO EJERCICIO',
      title: existing ? 'Ajusta tu ejercicio.' : 'Añade una máquina o ejercicio.',
      subtitle: 'Los ejercicios con peso registran kilos y repeticiones. Los de peso corporal solo repeticiones.',
      size: 'md',
      body:
        '<label class="field"><span>Nombre</span><input class="input" type="text" name="name" maxlength="60" required value="' + attrc(existing ? existing.name : '') + '" placeholder="Ej. Press inclinado en máquina" autofocus></label>' +
        '<div class="segmented segmented--full" role="group" aria-label="Tipo de ejercicio"><button type="button" class="segment' + (!existing || existing.type === 'weighted' ? ' is-active' : '') + '" data-exercise-type="weighted">' + icon('dumbbell') + 'Con peso</button><button type="button" class="segment' + (existing && existing.type === 'bodyweight' ? ' is-active' : '') + '" data-exercise-type="bodyweight">' + icon('user') + 'Peso corporal</button></div>' +
        '<input type="hidden" name="type" value="' + (existing ? existing.type : 'weighted') + '">' +
        '<div class="form-grid form-grid--2">' +
        '<label class="field"><span>Grupo muscular</span><select class="select" name="muscle">' + C.MUSCLE_GROUPS.map((g) => '<option value="' + attrc(g) + '"' + (existing && existing.muscle === g ? ' selected' : '') + '>' + esc(g) + '</option>').join('') + '</select></label>' +
        '<label class="field"><span>Equipamiento</span><select class="select" name="equipment">' + C.EQUIPMENT.map((g) => '<option value="' + attrc(g) + '"' + (existing && existing.equipment === g ? ' selected' : '') + '>' + esc(g) + '</option>').join('') + '</select></label>' +
        '</div>' +
        '<div class="exercise-type-explainer" id="exercise-type-explainer">' + icon('info') + '<span></span></div>' +
        (existing ? '<button type="button" class="btn btn--danger-ghost btn--small" data-exercise-delete>' + icon('trash') + 'Eliminar ejercicio personalizado</button>' : ''),
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">' + (existing ? 'Guardar cambios' : 'Crear ejercicio') + '</button>',
      onMount: ({ el }) => {
        const typeInput = formByName(el, 'type');
        const explainer = $('#exercise-type-explainer span', el);
        const setType = (type) => {
          typeInput.value = type;
          $$('[data-exercise-type]', el).forEach((btn) => btn.classList.toggle('is-active', btn.dataset.exerciseType === type));
          explainer.textContent = type === 'bodyweight' ? 'Solo se registran repeticiones. Ideal para dominadas, flexiones o zancadas.' : 'Se registrarán peso y repeticiones. Perfecto para máquinas, barras y mancuernas.';
        };
        $$('[data-exercise-type]', el).forEach((btn) => btn.addEventListener('click', () => setType(btn.dataset.exerciseType)));
        setType(typeInput.value);
        const deleteBtn = $('[data-exercise-delete]', el);
        if (deleteBtn) deleteBtn.addEventListener('click', async () => {
          const ok = await confirmAction({ title: 'Eliminar ejercicio', message: 'Dejará de aparecer en tu biblioteca. Las sesiones anteriores conservan su historial.', confirmLabel: 'Eliminar ejercicio', danger: true, icon: 'trash' });
          if (!ok) return;
          state.exercises = state.exercises.filter((e) => e.id !== exerciseId);
          scheduleSave(true);
          closeModal();
          navigate('#/entrenamiento/ejercicios');
          toast('Ejercicio eliminado.', { tone: 'success' });
        });
      },
      onSubmit: ({ form, close }) => {
        const name = String(form.elements.name.value || '').trim();
        if (!name) throw new Error('Ponle un nombre al ejercicio.');
        const duplicate = state.exercises.find((e) => e.id !== exerciseId && e.name.toLowerCase() === name.toLowerCase());
        if (duplicate) throw new Error('Ya existe un ejercicio con ese nombre.');
        const data = {
          name,
          type: form.elements.type.value === 'bodyweight' ? 'bodyweight' : 'weighted',
          muscle: form.elements.muscle.value,
          equipment: form.elements.equipment.value,
          custom: true
        };
        if (existing) {
          const index = state.exercises.findIndex((e) => e.id === existing.id);
          state.exercises[index] = { ...existing, ...data };
          scheduleSave(true);
          close();
          refresh();
          toast('Ejercicio actualizado.', { tone: 'success' });
        } else {
          const exercise = { id: C.uid('ex'), ...data };
          state.exercises.push(exercise);
          scheduleSave(true);
          close();
          if (opts.onSaved) {
            opts.onSaved(exercise);
          } else {
            refresh();
            toast('Ejercicio añadido a tu biblioteca.', { tone: 'success' });
          }
        }
      }
    });
  }

  function updateSessionSet(input) {
    const workout = workoutById(input.dataset.workout);
    if (!workout) return;
    const exercise = (workout.exercises || []).find((e) => e.id === input.dataset.exercise);
    if (!exercise) return;
    const set = (exercise.sets || []).find((s) => s.id === input.dataset.set);
    if (!set) return;
    const field = input.dataset.setField;
    if (field === 'weightKg') {
      const raw = C.toNumber(input.value);
      if (raw != null && raw < 0) {
        toast('El peso no puede ser negativo.', { tone: 'error' });
        input.value = set.weightKg != null ? inputNum(C.kgToUnit(set.weightKg, workout.weightUnit || wUnit()), 2) : '';
        return;
      }
      set.weightKg = raw != null ? C.unitToKg(raw, workout.weightUnit || wUnit()) : null;
    } else if (field === 'reps') {
      const raw = C.toNumber(input.value);
      set.reps = raw != null && raw >= 0 ? Math.round(raw) : 0;
    } else if (field === 'rpe') {
      const raw = C.toNumber(input.value);
      set.rpe = raw != null && raw >= 1 && raw <= 10 ? raw : null;
    }
    workout.updatedAt = new Date().toISOString();
    scheduleSave();
    const setRow = input.closest('.set-row');
    if (setRow) {
      const volumeEl = $('.set-volume', setRow);
      if (volumeEl) volumeEl.textContent = exercise.type === 'weighted' ? fmtVol((set.weightKg || 0) * (set.reps || 0), workout.weightUnit || wUnit()) : '—';
    }
    const volume = C.workoutExerciseVolume(exercise);
    const meta = $('.session-exercise[data-exercise="' + exercise.id + '"] .session-exercise-meta');
    if (meta) {
      const spans = $$('span', meta);
      if (spans[0]) spans[0].textContent = exercise.sets.length + ' series';
      if (spans[1]) spans[1].textContent = fmtVol(volume, workout.weightUnit || wUnit()) + ' vol.';
    }
  }

  /* ------------------------------------------------------------------ *
   * Objetivos deportivos
   * ------------------------------------------------------------------ */

  function defaultTrainingGoalTitle(kind, values) {
    const group = values.group || 'cardio';
    if (kind === 'distance') return group === 'all' ? 'Cardio · ' + C.fmtNumber(values.targetDisplay, 1) + ' ' + values.unit + ' / ' + periodNoun(values.period) : group + ' · ' + C.fmtNumber(values.targetDisplay, 1) + ' ' + values.unit + ' / ' + periodNoun(values.period);
    if (kind === 'duration') return (group === 'all' ? 'Cardio' : group) + ' · ' + Math.round(values.targetDisplay) + ' min / ' + periodNoun(values.period);
    if (kind === 'exercise_weight') return values.exerciseName + ' · ' + C.fmtNumber(values.targetDisplay, 1) + ' ' + values.unit;
    return 'Entrenar ' + values.targetDisplay + ' ' + plural(values.targetDisplay, 'vez', 'veces') + ' / ' + periodNoun(values.period);
  }

  function periodNoun(period) {
    return period === 'week' ? 'semana' : period === 'month' ? 'mes' : 'año';
  }

  function openTrainingGoalModal(goalId, options) {
    const prefill = options || {};
    const existing = goalId ? state.goals.find((g) => g.id === goalId) : null;
    let selectedKind = existing ? existing.kind : (prefill.kind || 'distance');
    const prefillExerciseId = prefill.exerciseId || null;
    const distanceUnit = existing && existing.kind === 'distance' ? existing.displayUnit || dUnit() : dUnit();
    const initialTargetDisplay = (() => {
      if (!existing) return '';
      if (existing.kind === 'distance') return inputNum(C.kmToUnit(existing.target, existing.displayUnit || dUnit()), 2);
      if (existing.kind === 'duration') return C.formatDuration(existing.target * 60);
      if (existing.kind === 'exercise_weight') return inputNum(C.kgToUnit(existing.target, wUnit()), 1);
      return String(existing.target);
    })();
    openModal({
      eyebrow: existing ? 'EDITAR OBJETIVO' : 'NUEVO OBJETIVO DEPORTIVO',
      title: existing ? 'Ajusta el reto.' : 'Elige un reto medible.',
      subtitle: 'El progreso se reinicia en cada periodo: semana, mes o año. Ideal para mantener la constancia.',
      size: 'md',
      body:
        '<div class="segmented segmented--full goal-kind-picker" role="group" aria-label="Tipo de objetivo">' +
        [['distance', 'Distancia', 'route'], ['duration', 'Tiempo', 'clock'], ['sessions', 'Sesiones', 'calendar'], ['exercise_weight', 'Fuerza', 'dumbbell']].map(([key, label, ic]) => '<button type="button" class="segment' + (selectedKind === key ? ' is-active' : '') + '" data-goal-kind="' + key + '">' + icon(ic) + label + '</button>').join('') +
        '</div>' +
        '<input type="hidden" name="kind" value="' + selectedKind + '">' +
        '<div class="form-grid form-grid--2">' +
        '<div class="kind-field" data-kind="distance"><label class="field"><span>Actividad</span><select class="select" name="group">' + [['all', 'Cualquier cardio'], ...C.CARDIO_GROUPS.map((g) => [g, g])].map(([v, l]) => '<option value="' + attrc(v) + '"' + (existing && existing.activityGroup === v ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label></div>' +
        '<div class="kind-field" data-kind="duration"><label class="field"><span>Actividad</span><select class="select" name="groupDuration">' + [['all', 'Cualquier cardio'], ...C.CARDIO_GROUPS.map((g) => [g, g])].map(([v, l]) => '<option value="' + attrc(v) + '"' + (existing && existing.activityGroup === v ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label></div>' +
        '<div class="kind-field" data-kind="exercise_weight"><label class="field"><span>Ejercicio</span><select class="select" name="exerciseId">' + state.exercises.filter((e) => !e.archived).map((e) => '<option value="' + attrc(e.id) + '"' + ((existing && existing.exerciseId === e.id) || (!existing && prefillExerciseId === e.id) ? ' selected' : '') + '>' + esc(e.name) + (e.type === 'bodyweight' ? ' · peso corporal' : '') + '</option>').join('') + '</select></label></div>' +
        '<label class="field"><span>Meta del periodo</span><div class="input-affix"><input class="input" type="text" name="target" inputmode="decimal" required value="' + attrc(initialTargetDisplay) + '" placeholder="Ej. 10" autofocus><span class="affix-label" id="training-target-unit">' + (existing && existing.kind === 'duration' ? 'tiempo' : existing && existing.kind === 'sessions' ? 'sesiones' : existing && existing.kind === 'exercise_weight' ? C.weightUnitLabel(wUnit()) : distanceUnit) + '</span></div><small id="training-target-hint"></small></label>' +
        '<label class="field"><span>Periodo</span><select class="select" name="period"><option value="week"' + (!existing || existing.period === 'week' ? ' selected' : '') + '>Cada semana</option><option value="month"' + (existing && existing.period === 'month' ? ' selected' : '') + '>Cada mes</option><option value="year"' + (existing && existing.period === 'year' ? ' selected' : '') + '>Cada año</option></select></label>' +
        '<div class="kind-field" data-kind="distance"><label class="field"><span>Unidad de distancia</span><select class="select" name="distanceUnit"><option value="km"' + (distanceUnit === 'km' ? ' selected' : '') + '>Kilómetros (km)</option><option value="mi"' + (distanceUnit === 'mi' ? ' selected' : '') + '>Millas (mi)</option></select></label></div>' +
        '<label class="field field--full"><span>Nombre <small>(opcional)</small></span><input class="input" type="text" name="title" maxlength="80" value="' + attrc(existing ? existing.title : '') + '" placeholder="Se genera automáticamente si lo dejas vacío"></label>' +
        '</div>' +
        '<div class="inline-info">' + icon('info') + ' Para un objetivo de fuerza se usa el mejor peso levantado en el periodo. Para distancia y tiempo, solo sesiones de cardio completadas.</div>',
      footer: (existing ? '<button type="button" class="btn btn--danger-ghost btn--small" data-training-goal-delete>Eliminar</button><span class="footer-spacer"></span>' : '') +
        '<button type="button" class="btn btn--ghost" data-close-modal>Cancelar</button><button type="submit" class="btn btn--primary">' + icon('target') + (existing ? 'Guardar objetivo' : 'Crear objetivo') + '</button>',
      onMount: ({ el }) => {
        const kindInput = $('#modal-root input[name="kind"]', el) || formByName(el, 'kind');
        const targetInput = formByName(el, 'target');
        const distanceUnitSelect = formByName(el, 'distanceUnit');
        const suffix = $('#training-target-unit', el);
        const hint = $('#training-target-hint', el);
        const updateKindUi = (newKind) => {
          selectedKind = newKind;
          kindInput.value = newKind;
          $$('[data-goal-kind]', el).forEach((btn) => btn.classList.toggle('is-active', btn.dataset.goalKind === newKind));
          $$('.kind-field', el).forEach((field) => { field.hidden = field.dataset.kind !== newKind; });
          if (newKind === 'duration') {
            targetInput.type = 'text';
            targetInput.placeholder = 'Ej. 2:00:00 o 120';
            suffix.textContent = 'hh:mm';
            hint.textContent = 'Puedes escribir minutos (120) o tiempo (2:00:00).';
            targetInput.value = initialTargetDisplay && existing && existing.kind === 'duration' ? initialTargetDisplay : '';
          } else if (newKind === 'sessions') {
            targetInput.type = 'number';
            targetInput.step = '1';
            targetInput.min = '1';
            targetInput.placeholder = 'Ej. 4';
            suffix.textContent = 'sesiones';
            hint.textContent = 'Número de entrenamientos completados en el periodo.';
            targetInput.value = initialTargetDisplay && existing && existing.kind === 'sessions' ? initialTargetDisplay : '';
          } else if (newKind === 'exercise_weight') {
            targetInput.type = 'number';
            targetInput.step = '0.5';
            targetInput.min = '0';
            targetInput.placeholder = 'Ej. 100';
            suffix.textContent = C.weightUnitLabel(wUnit());
            hint.textContent = 'Mejor peso de una serie en el periodo.';
            targetInput.value = initialTargetDisplay && existing && existing.kind === 'exercise_weight' ? initialTargetDisplay : '';
          } else {
            targetInput.type = 'number';
            targetInput.step = '0.1';
            targetInput.min = '0';
            targetInput.placeholder = 'Ej. 10';
            suffix.textContent = distanceUnitSelect ? distanceUnitSelect.value : 'km';
            hint.textContent = 'Distancia total a acumular en el periodo.';
            targetInput.value = initialTargetDisplay && existing && existing.kind === 'distance' ? initialTargetDisplay : '';
          }
        };
        $$('[data-goal-kind]', el).forEach((btn) => btn.addEventListener('click', () => updateKindUi(btn.dataset.goalKind)));
        if (distanceUnitSelect) distanceUnitSelect.addEventListener('change', () => { if (selectedKind === 'distance') suffix.textContent = distanceUnitSelect.value; });
        updateKindUi(selectedKind);
        if (existing) {
          $('[data-training-goal-delete]', el).addEventListener('click', async () => {
            const ok = await confirmAction({ title: 'Eliminar objetivo', message: 'Podrás crear otro cuando quieras. El historial de entrenamientos no cambia.', confirmLabel: 'Eliminar objetivo', danger: true, icon: 'trash' });
            if (!ok) return;
            state.goals = state.goals.filter((g) => g.id !== existing.id);
            scheduleSave(true);
            closeModal();
            refresh();
            toast('Objetivo eliminado.', { tone: 'success' });
          });
        }
      },
      onSubmit: ({ form, close, showError }) => {
        const kind = selectedKind;
        const period = form.elements.period.value;
        const group = kind === 'duration' ? (form.elements.groupDuration ? form.elements.groupDuration.value : 'all') : (form.elements.group ? form.elements.group.value : 'all');
        const targetRaw = kind === 'duration' ? C.parseDuration(form.elements.target.value) : C.toNumber(form.elements.target.value);
        if (targetRaw == null || targetRaw <= 0) throw new Error('Escribe una meta mayor que cero.');
        let target;
        let displayUnit = null;
        let targetDisplay = targetRaw;
        let exerciseId = null;
        let exerciseName = '';
        if (kind === 'distance') {
          displayUnit = form.elements.distanceUnit.value;
          target = C.distanceToKm(targetRaw, displayUnit);
          targetDisplay = targetRaw;
        } else if (kind === 'duration') {
          target = targetRaw / 60;
          targetDisplay = targetRaw / 60;
        } else if (kind === 'exercise_weight') {
          exerciseId = form.elements.exerciseId.value;
          const exercise = exerciseById(exerciseId);
          if (!exercise) throw new Error('Elige un ejercicio válido.');
          exerciseName = exercise.name;
          target = C.unitToKg(targetRaw, wUnit());
          targetDisplay = targetRaw;
          displayUnit = wUnit();
        } else {
          if (!Number.isInteger(targetRaw) && targetRaw % 1 !== 0) {
            // Permitimos decimales en la meta de sesiones, pero se muestran sin decimales.
          }
          target = Math.max(1, Math.round(targetRaw));
          targetDisplay = target;
        }
        if ((kind === 'distance' || kind === 'duration') && !group) throw new Error('Elige el tipo de actividad.');
        if (existing && kind === 'distance' && existing.displayUnit !== displayUnit) {
          // La meta ya se ha convertido a km, así que no hay que hacer nada más.
        }
        let title = String(form.elements.title.value || '').trim();
        if (!title) {
          title = defaultTrainingGoalTitle(kind, {
            group: group === 'all' ? 'all' : group,
            targetDisplay,
            unit: kind === 'distance' ? displayUnit : kind === 'exercise_weight' ? C.weightUnitLabel(wUnit()) : '',
            exerciseName,
            period
          });
        }
        const goal = {
          id: existing ? existing.id : C.uid('g'),
          title,
          kind,
          period,
          target,
          displayUnit,
          activityGroup: kind === 'distance' || kind === 'duration' ? group : null,
          exerciseId,
          createdAt: existing ? existing.createdAt : new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        if (existing) {
          const index = state.goals.findIndex((g) => g.id === existing.id);
          state.goals[index] = goal;
        } else {
          state.goals.push(goal);
        }
        scheduleSave(true);
        close();
        refresh();
        toast(existing ? 'Objetivo actualizado.' : 'Objetivo creado. A por él.', { tone: 'success' });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Strava · importación manual
   * ------------------------------------------------------------------ */

  function openStravaImport() {
    let drafts = [];
    const renderRows = () => {
      if (!drafts.length) {
        return '<div class="strava-empty-preview">' + icon('route') + '<p>Aún no hay actividades para importar.</p><small>Elige un CSV, GPX o JSON de Strava.</small></div>';
      }
      return '<div class="strava-preview-head"><div><strong>' + drafts.length + ' ' + plural(drafts.length, 'actividad', 'actividades') + ' detectadas</strong><small>Desselecciona lo que no quieras importar.</small></div><label class="check-line"><input type="checkbox" id="strava-select-all" checked> Seleccionar todo</label></div>' +
        '<div class="strava-rows" id="strava-rows">' + drafts.map((d, i) => '<label class="strava-row"><input type="checkbox" data-strava-row="' + i + '" checked><span class="strava-row-main"><strong>' + esc(d.title) + '</strong><small>' + C.formatDateShort(d.date) + ' · ' + esc(d.activity) + '</small></span><span class="strava-row-stats">' + C.formatDistance(d.distanceKm, 'km') + '<small>' + C.formatDuration(d.durationSec) + '</small></span></label>').join('') + '</div>' +
        '<button type="button" class="btn btn--primary btn--full" data-strava-import>' + icon('download') + 'Importar seleccionadas</button>';
    };
    openModal({
      eyebrow: 'STRAVA · IMPORTACIÓN MANUAL',
      title: 'Trae tus rutas.',
      subtitle: 'Sin conectar cuentas ni compartir contraseñas. Sube el archivo que exportas desde Strava y decide qué entra.',
      size: 'lg',
      body:
        '<div class="strava-import-top"><div class="strava-badge"><span class="strava-mark">S</span><span>STRAVA</span></div><div><strong>Archivos compatibles</strong><p>CSV con todas tus actividades (recomendado), GPX de una ruta o JSON de actividades.</p></div></div>' +
        '<div class="strava-dropzone" id="strava-dropzone"><input type="file" id="strava-file-input" accept=".csv,.gpx,.json,text/csv,application/json,application/gpx+xml" hidden multiple><span class="strava-upload-icon">' + icon('upload') + '</span><strong>Arrastra los archivos o elige uno</strong><p>Puedes seleccionar varios GPX o un CSV completo.</p><button type="button" class="btn btn--secondary btn--small" data-strava-pick>Elegir archivos</button></div>' +
        '<details class="strava-how"><summary>¿Cómo exporto mis datos de Strava?</summary><ol><li>Abre Strava en el navegador y entra en <strong>Ajustes → Mi cuenta</strong>.</li><li>Busca la opción <strong>Descargar tu información</strong> y solicita el archivo.</li><li>Cuando llegue, descomprime el ZIP y sube aquí <strong>activities.csv</strong> (o un GPX concreto).</li></ol></details>' +
        '<div id="strava-preview">' + renderRows() + '</div>' +
        '<div class="strava-note">' + icon('lock') + ' Los archivos se leen localmente. No guardamos el archivo original, solo las actividades que confirmes.</div>',
      footer: '<button type="button" class="btn btn--ghost" data-close-modal>Cerrar</button>',
      onMount: ({ el }) => {
        const input = $('#strava-file-input', el);
        const dropzone = $('#strava-dropzone', el);
        let busy = false;
        const refreshPreview = () => {
          const preview = $('#strava-preview', el);
          preview.innerHTML = renderRows();
          bindPreview(preview);
        };
        const bindPreview = (preview) => {
          const selectAll = $('#strava-select-all', preview);
          if (selectAll) selectAll.addEventListener('change', () => {
            $$('[data-strava-row]', preview).forEach((cb) => { cb.checked = selectAll.checked; });
          });
          $$('[data-strava-row]', preview).forEach((cb) => cb.addEventListener('change', () => {
            const all = $$('[data-strava-row]', preview);
            if (selectAll) selectAll.checked = all.every((x) => x.checked);
          }));
          const importBtn = $('[data-strava-import]', preview);
          if (importBtn) importBtn.addEventListener('click', async () => {
            if (busy) return;
            const selected = $$('[data-strava-row]', preview).filter((cb) => cb.checked).map((cb) => Number(cb.dataset.stravaRow));
            if (!selected.length) {
              toast('Selecciona al menos una actividad.', { tone: 'info' });
              return;
            }
            busy = true;
            importBtn.disabled = true;
            importBtn.innerHTML = '<span class="spinner spinner--small"></span>Importando…';
            try {
              let imported = 0;
              let skipped = 0;
              selected.forEach((index) => {
                const draft = drafts[index];
                if (!draft) return;
                const duplicate = state.workouts.some((w) => w.cardio && w.date === draft.date &&
                  Math.abs((w.cardio.distanceKm || 0) - (draft.distanceKm || 0)) < 0.02 &&
                  Math.abs((w.cardio.durationSec || 0) - (draft.durationSec || 0)) < 5);
                if (duplicate) { skipped += 1; return; }
                state.workouts.push(C.stravaDraftToWorkout(draft));
                imported += 1;
              });
              scheduleSave(true);
              closeModal();
              if (parseHash().sub !== 'cardio') navigate('#/entrenamiento/cardio');
              else refresh();
              toast(imported + ' ' + plural(imported, 'actividad importada', 'actividades importadas') + (skipped ? ' · ' + skipped + ' duplicadas omitidas' : ''), { tone: imported ? 'success' : 'info', duration: 6000 });
            } finally {
              busy = false;
            }
          });
        };
        const parseFiles = async (files) => {
          if (!files || !files.length) return;
          const newDrafts = [];
          const errors = [];
          for (const file of files) {
            try {
              const text = await file.text();
              const name = file.name.toLowerCase();
              let result;
              if (name.endsWith('.gpx')) result = C.parseGpx(text);
              else if (name.endsWith('.json')) result = C.parseStravaJson(text);
              else if (name.endsWith('.csv')) result = C.parseStravaCsv(text);
              else result = { ok: false, error: 'Formato no compatible. Usa CSV, GPX o JSON.' };
              if (!result.ok) errors.push(file.name + ': ' + (result.error || 'no se han encontrado actividades'));
              else newDrafts.push(...result.drafts);
            } catch (error) {
              errors.push(file.name + ': ' + error.message);
            }
          }
          if (newDrafts.length) {
            drafts = drafts.concat(newDrafts);
            refreshPreview();
            toast(newDrafts.length + ' ' + plural(newDrafts.length, 'actividad preparada', 'actividades preparadas') + '. Revisa y confirma.', { tone: 'success' });
          }
          if (errors.length) {
            toast(errors[0], { tone: errors.length && !newDrafts.length ? 'error' : 'info', duration: 7000 });
          }
        };
        $('[data-strava-pick]', el).addEventListener('click', () => input.click());
        input.addEventListener('change', () => {
          parseFiles(Array.from(input.files || []));
          input.value = '';
        });
        dropzone.addEventListener('dragover', (event) => { event.preventDefault(); dropzone.classList.add('is-dragover'); });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
        dropzone.addEventListener('drop', (event) => {
          event.preventDefault();
          dropzone.classList.remove('is-dragover');
          parseFiles(Array.from(event.dataTransfer.files || []));
        });
        bindPreview($('#strava-preview', el));
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Copias de seguridad y datos
   * ------------------------------------------------------------------ */

  async function exportBackup() {
    showBusy('Preparando tu copia de seguridad…');
    try {
      const photosData = [];
      for (const photo of state.photos) {
        const record = await photoGet(photo.id);
        if (!record) continue;
        const dataUrl = await blobToDataUrl(record.display || record.thumb);
        const thumbUrl = record.thumb ? await blobToDataUrl(record.thumb) : null;
        photosData.push({ id: photo.id, dataUrl, thumbUrl, mime: record.mime || 'image/jpeg' });
      }
      const backup = C.buildBackup(state, photosData);
      const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
      downloadBlob(blob, 'skibidifitness-copia-' + C.todayISO() + '.json');
      toast('Copia de seguridad descargada. Incluye ' + state.photos.length + ' ' + plural(state.photos.length, 'foto') + '.', { tone: 'success' });
    } catch (error) {
      console.error(error);
      toast('No se pudo crear la copia: ' + (error.message || 'error desconocido'), { tone: 'error' });
    } finally {
      hideBusy();
    }
  }

  function exportTrainingCsv() {
    const headers = ['fecha', 'titulo', 'tipo', 'estado', 'ejercicio_id', 'ejercicio', 'tipo_ejercicio', 'serie', 'peso_kg', 'reps', 'rpe', 'actividad', 'distancia_km', 'duracion_seg', 'desnivel_m', 'fc_media', 'calorias', 'notas'];
    const rows = [headers];
    sortedWorkouts().slice().reverse().forEach((w) => {
      const notes = w.notes || '';
      if (w.type === 'strength') {
        (w.exercises || []).forEach((ex) => {
          (ex.sets || []).forEach((s, i) => {
            rows.push([w.date, w.title, 'Fuerza', w.status, ex.exerciseId || ex.id, ex.name, ex.type, i + 1, s.weightKg || '', s.reps || '', s.rpe || '', '', '', w.durationMin ? w.durationMin * 60 : '', '', '', '', notes]);
          });
        });
        if (!w.exercises || !w.exercises.length) rows.push([w.date, w.title, 'Fuerza', w.status, '', '', '', '', '', '', '', '', '', w.durationMin ? w.durationMin * 60 : '', '', '', '', notes]);
      } else {
        const c = w.cardio || {};
        rows.push([w.date, w.title, w.type === 'cardio' ? 'Cardio' : w.type === 'mobility' ? 'Movilidad' : 'Otro', w.status, '', '', '', '', '', '', '', c.activity || '', c.distanceKm || '', c.durationSec || (w.durationMin ? w.durationMin * 60 : ''), c.elevationM || '', c.avgHr || '', c.calories || '', notes]);
      }
    });
    const csv = '\uFEFF' + rows.map((row) => row.map((cell) => {
      const text = String(cell == null ? '' : cell);
      return /[",;\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }).join(';')).join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'skibidifitness-entrenamientos-' + C.todayISO() + '.csv');
    toast('CSV de entrenamientos descargado.', { tone: 'success' });
  }

  async function importBackupFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      let parsedJson;
      try { parsedJson = JSON.parse(text); } catch (_) { throw new Error('El archivo no es un JSON válido.'); }
      const validation = C.validateBackup(parsedJson);
      if (!validation.ok) throw new Error(validation.error);
      const confirm = await confirmAction({
        title: 'Importar esta copia',
        message: 'Se reemplazarán todos los datos actuales de SkibidiFitness en este navegador.',
        detail: 'La copia contiene ' + (validation.state.measurements.length) + ' medidas, ' + (validation.state.workouts.length) + ' entrenamientos y ' + ((validation.photos || []).length) + ' fotos.',
        confirmLabel: 'Importar y reemplazar',
        danger: true,
        icon: 'upload'
      });
      if (!confirm) return;
      showBusy('Restaurando tu copia…');
      const importedPhotoIds = new Set((validation.photos || []).map((p) => p.id));
      const newPhotos = [];
      for (const photoData of validation.photos || []) {
        const display = dataUrlToBlob(photoData.dataUrl);
        const thumb = photoData.thumbUrl ? dataUrlToBlob(photoData.thumbUrl) : display;
        if (!display) continue;
        try {
          await photoPut(photoData.id, { display, thumb, mime: photoData.mime || display.type || 'image/jpeg' });
          newPhotos.push(photoData.id);
        } catch (error) {
          console.warn('No se pudo restaurar una foto', error);
        }
      }
      if (db && dbAvailable) {
        const existingIds = state.photos.map((p) => p.id);
        for (const id of existingIds) {
          if (!importedPhotoIds.has(id)) await photoDelete(id);
        }
      }
      thumbUrls.forEach((url) => URL.revokeObjectURL(url));
      displayUrls.forEach((url) => URL.revokeObjectURL(url));
      thumbUrls.clear();
      displayUrls.clear();
      photoRecordCache.clear();
      state = validation.state;
      state.meta.onboarded = true;
      await saveNow();
      hideBusy();
      closeModal();
      navigate('#/perfil');
      toast('Copia restaurada: ' + state.measurements.length + ' medidas y ' + state.workouts.length + ' entrenamientos.', { tone: 'success', duration: 6000 });
      applyTheme();
    } catch (error) {
      hideBusy();
      console.error(error);
      toast('No se pudo importar la copia: ' + (error.message || 'archivo no válido'), { tone: 'error', duration: 7000 });
    }
  }

  async function clearAllData() {
    state = C.createDefaultState();
    state.meta.onboarded = false;
    thumbUrls.forEach((url) => URL.revokeObjectURL(url));
    displayUrls.forEach((url) => URL.revokeObjectURL(url));
    thumbUrls.clear();
    displayUrls.clear();
    photoRecordCache.clear();
    if (db && dbAvailable) {
      try {
        const tx = db.transaction(['kv', 'photos'], 'readwrite');
        tx.objectStore('kv').clear();
        tx.objectStore('photos').clear();
        await txDone(tx);
      } catch (_) { /* la copia local se guarda igualmente */ }
    }
    try { localStorage.removeItem(LS_KEY); } catch (_) { /* opcional */ }
    state = C.createDefaultState();
    state.meta.onboarded = false;
    await saveNow();
    closeModal();
    navigate('#/perfil');
    toast('Datos borrados. Empezamos de nuevo.', { tone: 'success' });
    setTimeout(openOnboarding, 400);
  }

  async function loadDemoData(options) {
    const opts = options || {};
    if (!opts.skipConfirm) {
      const ok = await confirmAction({
        title: 'Cargar datos de ejemplo',
        message: 'Se reemplazarán tus datos actuales por un perfil de demostración con 18 semanas de progreso.',
        confirmLabel: 'Cargar ejemplos',
        danger: true,
        icon: 'sparkles'
      });
      if (!ok) return;
    }
    showBusy('Preparando los datos de ejemplo…');
    try {
      state = C.sanitizeState(C.demoState());
      thumbUrls.forEach((url) => URL.revokeObjectURL(url));
      displayUrls.forEach((url) => URL.revokeObjectURL(url));
      thumbUrls.clear();
      displayUrls.clear();
      photoRecordCache.clear();
      if (db && dbAvailable) {
        try {
          const tx = db.transaction('photos', 'readwrite');
          tx.objectStore('photos').clear();
          await txDone(tx);
        } catch (_) { /* noop */ }
      }
      await saveNow();
      hideBusy();
      closeModal();
      navigate('#/perfil');
      toast('Datos de ejemplo cargados. Puedes borrarlos desde Ajustes.', { tone: 'success', duration: 4000 });
    } catch (error) {
      hideBusy();
      console.error(error);
      toast('No se pudieron cargar los ejemplos.', { tone: 'error' });
    }
  }

  /* ------------------------------------------------------------------ *
   * Acciones de la sesión de entrenamiento
   * ------------------------------------------------------------------ */

  function addSetToExercise(workoutId, exerciseId) {
    const workout = workoutById(workoutId);
    if (!workout) return;
    const exercise = (workout.exercises || []).find((e) => e.id === exerciseId);
    if (!exercise) return;
    const last = exercise.sets[exercise.sets.length - 1];
    exercise.sets.push({
      id: C.uid('set'),
      weightKg: last ? last.weightKg : null,
      reps: 0,
      rpe: last ? last.rpe : null,
      done: true
    });
    workout.updatedAt = new Date().toISOString();
    scheduleSave();
    refresh();
    setTimeout(() => {
      const rows = $$('.session-exercise[data-exercise="' + exerciseId + '"] .set-row');
      const lastRow = rows[rows.length - 1];
      const firstInput = lastRow ? $('input', lastRow) : null;
      if (firstInput) {
        try { firstInput.focus({ preventScroll: false }); } catch (_) { firstInput.focus(); }
      }
    }, 80);
  }

  function deleteSetFromExercise(workoutId, exerciseId, setId) {
    const workout = workoutById(workoutId);
    if (!workout) return;
    const exercise = (workout.exercises || []).find((e) => e.id === exerciseId);
    if (!exercise) return;
    exercise.sets = exercise.sets.filter((s) => s.id !== setId);
    workout.updatedAt = new Date().toISOString();
    scheduleSave();
    refresh();
  }

  async function removeExerciseFromSession(workoutId, exerciseId) {
    const workout = workoutById(workoutId);
    if (!workout) return;
    const exercise = (workout.exercises || []).find((e) => e.id === exerciseId);
    if (!exercise) return;
    const ok = await confirmAction({
      title: 'Quitar ' + esc(exercise.name),
      message: 'Se eliminarán las series apuntadas de este ejercicio en esta sesión.',
      confirmLabel: 'Quitar ejercicio',
      danger: true,
      icon: 'trash'
    });
    if (!ok) return;
    workout.exercises = workout.exercises.filter((e) => e.id !== exerciseId);
    workout.updatedAt = new Date().toISOString();
    scheduleSave(true);
    closeModal();
    refresh();
    toast('Ejercicio quitado de la sesión.', { tone: 'success' });
  }

  function toggleWorkoutStatus(workoutId) {
    const workout = workoutById(workoutId);
    if (!workout) return;
    workout.status = workout.status === 'done' ? 'planned' : 'done';
    workout.updatedAt = new Date().toISOString();
    scheduleSave(true);
    refresh();
    toast(workout.status === 'done' ? 'Sesión marcada como hecha. ¡Bien!' : 'Sesión marcada como planificada.', { tone: 'success' });
  }

  async function deleteWorkout(workoutId) {
    const workout = workoutById(workoutId);
    if (!workout) return;
    const ok = await confirmAction({
      title: 'Eliminar entrenamiento',
      message: 'Se borrará “' + esc(workout.title) + '” del ' + C.formatDateShort(workout.date) + ' y sus series.',
      detail: 'Los récords y objetivos se recalcularán automáticamente.',
      confirmLabel: 'Eliminar sesión',
      danger: true,
      icon: 'trash'
    });
    if (!ok) return;
    state.workouts = state.workouts.filter((w) => w.id !== workoutId);
    scheduleSave(true);
    closeModal();
    navigate('#/entrenamiento/historial');
    toast('Entrenamiento eliminado.', { tone: 'success' });
  }

  function saveSessionMetadata(form) {
    const workout = workoutById(form.dataset.id);
    if (!workout) throw new Error('No encuentro esta sesión.');
    const duration = formNumber(form, 'durationMin');
    if (duration != null && (duration < 0 || duration > 1440)) throw new Error('La duración debe estar entre 0 y 1.440 minutos.');
    workout.durationMin = duration;
    workout.notes = String(form.elements.notes.value || '').trim();
    workout.updatedAt = new Date().toISOString();
    scheduleSave(true);
    refresh();
    toast('Detalles de la sesión guardados.', { tone: 'success' });
  }

  function saveSessionCardio(form) {
    const workout = workoutById(form.dataset.id);
    if (!workout) throw new Error('No encuentro esta sesión.');
    const activity = form.elements.activity.value;
    const unit = form.elements.distanceUnit.value;
    const distanceRaw = formNumber(form, 'distance');
    const distanceKm = distanceRaw != null ? C.distanceToKm(distanceRaw, unit) : null;
    if (distanceRaw != null && (distanceRaw < 0 || distanceKm > 20000)) throw new Error('La distancia no parece válida.');
    const durationSec = C.parseDuration(form.elements.duration.value);
    if (durationSec != null && (durationSec <= 0 || durationSec > 60 * 60 * 48)) throw new Error('La duración debe estar entre 1 minuto y 48 horas.');
    if (!distanceKm && !durationSec) throw new Error('Añade una distancia o una duración para guardar el cardio.');
    const avgHr = formNumber(form, 'avgHr');
    if (avgHr != null && (avgHr < 30 || avgHr > 250)) throw new Error('La frecuencia cardiaca media debe estar entre 30 y 250 ppm.');
    const maxHr = formNumber(form, 'maxHr');
    if (maxHr != null && (maxHr < 30 || maxHr > 250)) throw new Error('La frecuencia cardiaca máxima debe estar entre 30 y 250 ppm.');
    const elevation = formNumber(form, 'elevation');
    const calories = formNumber(form, 'calories');
    const incline = formNumber(form, 'inclinePct');
    workout.cardio = {
      ...(workout.cardio || {}),
      activity,
      activityGroup: C.groupForActivity(activity),
      distanceKm,
      distanceUnit: unit,
      durationSec,
      elevationM: elevation,
      avgHr,
      maxHr,
      calories,
      inclinePct: incline,
      source: workout.cardio && workout.cardio.source ? workout.cardio.source : 'manual'
    };
    workout.type = 'cardio';
    workout.updatedAt = new Date().toISOString();
    scheduleSave(true);
    refresh();
    toast('Datos del cardio guardados. Ritmo y estadísticas actualizados.', { tone: 'success' });
  }

  /* ------------------------------------------------------------------ *
   * Acciones globales
   * ------------------------------------------------------------------ */

  function ensureExerciseFilterState() {
    const cards = $$('[data-exercise-card]');
    if (!cards.length) return;
    let visible = 0;
    cards.forEach((card) => {
      const queryMatch = !ui.exerciseQuery || card.dataset.name.includes(ui.exerciseQuery.toLowerCase());
      const typeMatch = ui.exerciseFilter === 'all' || card.dataset.type === ui.exerciseFilter;
      const muscleMatch = ui.exerciseMuscle === 'all' || card.dataset.muscle === ui.exerciseMuscle;
      const match = queryMatch && typeMatch && muscleMatch;
      card.hidden = !match;
      if (match) visible += 1;
    });
    const noResults = $('#no-exercise-results');
    if (noResults) noResults.hidden = visible > 0;
    const grid = $('#exercise-grid');
    if (grid) grid.hidden = visible === 0;
  }

  async function handleAction(action, el) {
    const id = el.dataset.id;
    switch (action) {
      case 'open-profile':
        openProfileModal();
        break;
      case 'open-measurement':
        openMeasurementModal();
        break;
      case 'edit-measurement':
        openMeasurementModal(id);
        break;
      case 'open-measurement-detail':
        openMeasurementDetail(id);
        break;
      case 'delete-measurement': {
        const measurement = state.measurements.find((m) => m.id === id);
        if (!measurement) return;
        const ok = await confirmAction({ title: 'Eliminar esta medida', message: 'Se quitará del historial y de los cálculos de progreso.', confirmLabel: 'Eliminar', danger: true, icon: 'trash' });
        if (!ok) return;
        state.measurements = state.measurements.filter((m) => m.id !== id);
        scheduleSave(true);
        closeModal();
        refresh();
        toast('Medida eliminada.', { tone: 'success' });
        break;
      }
      case 'show-more-measurements':
        ui.measurementLimit += 20;
        refresh();
        break;
      case 'open-goal':
        openGoalModal();
        break;
      case 'open-photo-upload':
        openPhotoUploadModal();
        break;
      case 'open-photo':
        openPhotoLightbox(id);
        break;
      case 'open-compare':
        openCompareModal();
        break;
      case 'pick-scale-file': {
        const input = $('#scale-file-input');
        if (input) input.click();
        else navigate('#/perfil/bascula');
        break;
      }
      case 'open-workout':
        openWorkoutModal();
        break;
      case 'open-cardio':
        openWorkoutModal('cardio');
        break;
      case 'edit-workout':
        openEditWorkoutModal(id);
        break;
      case 'delete-workout':
        await deleteWorkout(id);
        break;
      case 'toggle-workout':
        toggleWorkoutStatus(id);
        break;
      case 'open-exercise':
        openExerciseModal();
        break;
      case 'edit-exercise':
        openExerciseModal(id);
        break;
      case 'add-session-exercise':
        openAddExercisePicker(id);
        break;
      case 'remove-session-exercise':
        await removeExerciseFromSession(id, el.dataset.exercise);
        break;
      case 'add-set':
        addSetToExercise(el.dataset.workout, el.dataset.exercise);
        break;
      case 'delete-set':
        deleteSetFromExercise(el.dataset.workout, el.dataset.exercise, el.dataset.set);
        break;
      case 'open-training-goal':
        openTrainingGoalModal();
        break;
      case 'open-exercise-goal':
        openTrainingGoalModal(null, { kind: 'exercise_weight', exerciseId: id });
        break;
      case 'edit-goal':
        openTrainingGoalModal(id);
        break;
      case 'delete-goal': {
        const goal = state.goals.find((g) => g.id === id);
        if (!goal) return;
        const ok = await confirmAction({ title: 'Eliminar objetivo', message: 'Podrás crear otro cuando quieras. Tus entrenamientos no se tocan.', confirmLabel: 'Eliminar objetivo', danger: true, icon: 'target' });
        if (!ok) return;
        state.goals = state.goals.filter((g) => g.id !== id);
        scheduleSave(true);
        closeModal();
        refresh();
        toast('Objetivo eliminado.', { tone: 'success' });
        break;
      }
      case 'open-strava-import':
        openStravaImport();
        break;
      case 'install-app':
        installApp();
        break;
      case 'open-install-help':
        openInstallHelp();
        break;
      case 'open-format-help':
        openFormatHelp();
        break;
      case 'export-backup':
        await exportBackup();
        break;
      case 'import-backup': {
        const input = $('#backup-import-input');
        if (input) input.click();
        break;
      }
      case 'export-csv':
        exportTrainingCsv();
        break;
      case 'load-demo':
        await loadDemoData();
        break;
      case 'reset-data': {
        const ok = await confirmAction({
          title: 'Borrar todos tus datos',
          message: 'Se eliminarán el perfil, las medidas, las fotos y todos los entrenamientos de este navegador.',
          detail: 'Esta acción no se puede deshacer. Si quieres conservarlos, cancela y exporta antes una copia.',
          confirmLabel: 'Borrar todo',
          danger: true,
          icon: 'trash'
        });
        if (ok) await clearAllData();
        break;
      }
      default:
        break;
    }
  }

  function installApp() {
    if (!deferredInstallPrompt) {
      openInstallHelp();
      return;
    }
    const prompt = deferredInstallPrompt;
    deferredInstallPrompt = null;
    prompt.prompt();
    prompt.userChoice.then((choice) => {
      if (choice.outcome === 'accepted') {
        toast('Instalando SkibidiFitness…', { tone: 'success' });
      } else {
        toast('Puedes instalarla cuando quieras desde Ajustes.', { tone: 'info' });
      }
    }).catch(() => openInstallHelp());
  }

  function setupGlobalListeners() {
    document.addEventListener('click', async (event) => {
      const closeBtn = event.target.closest('[data-close-modal]');
      if (closeBtn) {
        event.preventDefault();
        closeModal();
        return;
      }
      const target = event.target.closest('button, a, label');
      if (!target) return;
      const themeChoice = target.closest('[data-theme-choice]');
      if (themeChoice) {
        const theme = themeChoice.dataset.themeChoice;
        state.settings.theme = theme;
        scheduleSave();
        applyTheme();
        refresh();
        return;
      }
      const metricButton = target.closest('[data-metric]');
      if (metricButton) {
        ui.profileMetric = metricButton.dataset.metric;
        refresh();
        return;
      }
      const rangeButton = target.closest('[data-chart-range]');
      if (rangeButton) {
        ui.profileRange = rangeButton.dataset.chartRange;
        refresh();
        return;
      }
      const historyUnit = target.closest('[data-history-unit]');
      if (historyUnit) {
        ui.historyUnit = historyUnit.dataset.historyUnit;
        refresh();
        return;
      }
      if (target.closest('[data-history-prev]')) {
        ui.historyAnchor = C.shiftPeriod(ui.historyUnit, ui.historyAnchor, -1, state.settings.weekStartsOn);
        refresh();
        return;
      }
      if (target.closest('[data-history-next]')) {
        ui.historyAnchor = C.shiftPeriod(ui.historyUnit, ui.historyAnchor, 1, state.settings.weekStartsOn);
        refresh();
        return;
      }
      if (target.closest('[data-history-today]')) {
        ui.historyAnchor = C.todayISO();
        refresh();
        return;
      }
      const exType = target.closest('[data-extype]');
      if (exType) {
        ui.exerciseFilter = exType.dataset.extype;
        $$('[data-extype]').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.extype === ui.exerciseFilter));
        ensureExerciseFilterState();
        return;
      }
      const exChart = target.closest('[data-exchart]');
      if (exChart) {
        ui.exerciseChart = exChart.dataset.exchart;
        refresh();
        return;
      }
      const cardioGroup = target.closest('[data-cardio-group]');
      if (cardioGroup) {
        ui.cardioGroup = cardioGroup.dataset.cardioGroup;
        refresh();
        return;
      }
      const cardioMetric = target.closest('[data-cardio-metric]');
      if (cardioMetric) {
        ui.cardioMetric = cardioMetric.dataset.cardioMetric;
        refresh();
        return;
      }
      const recordsGroup = target.closest('[data-records-group]');
      if (recordsGroup) {
        ui.recordsGroup = recordsGroup.dataset.recordsGroup;
        refresh();
        return;
      }
      const actionButton = target.closest('[data-action]');
      if (!actionButton) return;
      if (actionButton.disabled) return;
      event.preventDefault();
      try {
        await handleAction(actionButton.dataset.action, actionButton);
      } catch (error) {
        console.error(error);
        toast(error.message || 'Ha ocurrido un error inesperado.', { tone: 'error', duration: 5500 });
      }
    });

    document.addEventListener('change', (event) => {
      const setting = event.target.closest('[data-setting]');
      if (setting) {
        const key = setting.dataset.setting;
        let value = setting.value;
        if (key === 'weekStartsOn') value = Number(value);
        state.settings[key] = value;
        scheduleSave();
        refresh();
        return;
      }
      if (event.target.id === 'history-status') {
        ui.historyStatus = event.target.value;
        refresh();
        return;
      }
      if (event.target.id === 'exercise-muscle') {
        ui.exerciseMuscle = event.target.value;
        ensureExerciseFilterState();
        return;
      }
      const setInput = event.target.closest('[data-set-field]');
      if (setInput) {
        updateSessionSet(setInput);
        return;
      }
      if (event.target.id === 'backup-import-input') {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';
        if (file) importBackupFile(file);
        return;
      }
      if (event.target.matches('#session-cardio-form select[name="distanceUnit"]')) {
        const form = event.target.form;
        const input = form ? form.elements.distance : null;
        if (input) {
          const previous = event.target.dataset.previousUnit || 'km';
          const value = C.toNumber(input.value);
          const next = event.target.value;
          if (value != null) {
            const km = C.distanceToKm(value, previous);
            input.value = String(C.round(C.kmToUnit(km, next), 3));
          }
        }
        event.target.dataset.previousUnit = event.target.value;
      }
    });

    document.addEventListener('submit', (event) => {
      const form = event.target;
      if (form.id !== 'session-meta-form' && form.id !== 'session-cardio-form') return;
      event.preventDefault();
      if (!form.reportValidity()) return;
      try {
        if (form.id === 'session-meta-form') saveSessionMetadata(form);
        else saveSessionCardio(form);
      } catch (error) {
        console.error(error);
        toast(error.message || 'No se han podido guardar los datos.', { tone: 'error' });
      }
    });

    document.addEventListener('keydown', (event) => {
      if (!modalApi) return;
      const layer = modalApi.el;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key === 'Tab') {
        const focusable = $$('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', layer)
          .filter((el) => el.offsetWidth > 0 || el.offsetHeight > 0);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    window.addEventListener('hashchange', () => {
      renderRoute();
    });

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      renderInstallState();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      renderInstallState();
      toast('SkibidiFitness instalada. Ya está en tu pantalla de inicio.', { tone: 'success' });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && state) {
        writeLocalState(state);
        clearTimeout(saveTimer);
        persistState();
      }
    });

    const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (darkQuery) {
      const handler = () => {
        if (state && state.settings.theme === 'system') applyTheme();
      };
      if (darkQuery.addEventListener) darkQuery.addEventListener('change', handler);
      else if (darkQuery.addListener) darkQuery.addListener(handler);
    }
  }

  /* ------------------------------------------------------------------ *
   * Arranque
   * ------------------------------------------------------------------ */

  function initSessionEnhancements() {
    const form = $('#session-cardio-form');
    if (!form) return;
    const unitSelect = form.elements.distanceUnit;
    if (unitSelect) unitSelect.dataset.previousUnit = unitSelect.value;
    const distanceInput = form.elements.distance;
    const durationInput = form.elements.duration;
    const previews = $$('.readonly-pill', form);
    const preview = previews[0];
    const speedPreview = previews[1];
    const updatePreview = () => {
      if (!preview) return;
      const activityGroup = form.elements.activity && form.elements.activity.selectedOptions[0] ? form.elements.activity.selectedOptions[0].dataset.group : 'Correr';
      const distance = C.toNumber(distanceInput.value);
      const duration = C.parseDuration(durationInput.value);
      if (activityGroup === 'Natación' || activityGroup === 'Remo') {
        preview.textContent = 'Ritmo calculado al guardar';
        if (speedPreview) speedPreview.textContent = 'Velocidad calculada al guardar';
        return;
      }
      if (distance && duration && unitSelect) {
        const km = C.distanceToKm(distance, unitSelect.value);
        preview.textContent = C.formatPace(km, duration, unitSelect.value);
        if (speedPreview) speedPreview.textContent = C.formatSpeed(C.speedKmh(km, duration), unitSelect.value);
      } else {
        preview.textContent = 'Se calcula al guardar';
        if (speedPreview) speedPreview.textContent = 'Se calcula al guardar';
      }
    };
    if (distanceInput) distanceInput.addEventListener('input', updatePreview);
    if (durationInput) durationInput.addEventListener('input', updatePreview);
    if (unitSelect) unitSelect.addEventListener('change', updatePreview);
    if (form.elements.activity) form.elements.activity.addEventListener('change', updatePreview);
  }

  function initStrengthFilters() {
    const search = $('#exercise-search');
    if (search) {
      const handler = () => {
        ui.exerciseQuery = search.value;
        ensureExerciseFilterState();
      };
      search.addEventListener('input', handler);
      search.addEventListener('search', handler);
      ensureExerciseFilterState();
    }
    const muscle = $('#exercise-muscle');
    if (muscle) {
      muscle.addEventListener('change', () => {
        ui.exerciseMuscle = muscle.value;
        ensureExerciseFilterState();
      });
    }
  }

  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(window.location.protocol)) return;
    try {
      const registration = await navigator.serviceWorker.register('sw.js');
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Hay una versión nueva disponible. Cierra y vuelve a abrir la app para actualizarla.', { tone: 'info', duration: 7000 });
          }
        });
      });
    } catch (error) {
      console.warn('No se pudo registrar el service worker', error);
    }
  }

  async function bootstrap() {
    try {
      await initDatabase();
      const stored = await loadStateFromStorage();
      state = stored || C.createDefaultState();
      if (!state.meta.onboarded && (state.profile.name || state.measurements.length || state.workouts.length)) {
        state.meta.onboarded = true;
      }
      applyTheme();
      if (!window.location.hash) {
        try { history.replaceState(null, '', '#/perfil'); } catch (_) { window.location.hash = '#/perfil'; }
      }
      setupGlobalListeners();
      await renderRoute();
      registerServiceWorker();
      const isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone;
      if (!isStandalone) {
        const installBtn = $('#install-btn');
        if (installBtn) installBtn.hidden = false;
      }
      if (!state.meta.onboarded && !state.measurements.length && !state.workouts.length) {
        setTimeout(openOnboarding, 450);
      }
      window.SkibidiFitnessDebug = {
        version: '1.0.0',
        getState: () => JSON.parse(JSON.stringify(state)),
        getRoute: () => parseHash(),
        storage: () => dbAvailable ? 'indexedDB' : 'localStorage',
        refresh,
        navigate
      };
    } catch (error) {
      console.error('Error al iniciar SkibidiFitness', error);
      const view = $('#view');
      if (view) {
        view.innerHTML = '<div class="fatal-error"><span class="brand-mark"><svg viewBox="0 0 32 32"><use href="#i-logo"></use></svg></span><h1>No se ha podido iniciar la app</h1><p>Recarga la página. Si el problema continúa, comprueba que el navegador permite el almacenamiento local.</p><button class="btn btn--primary" onclick="location.reload()">Recargar</button><pre>' + esc(error.message) + '</pre></div>';
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
