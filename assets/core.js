/*!
 * SkibidiFitness · motor de cálculo
 * Funciones puras y sin dependencias. Se puede usar en el navegador y en Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SkibidiCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const APP_NAME = 'SkibidiFitness';
  const APP_VERSION = 1;
  const DAY_MS = 86400000;

  const MUSCLE_GROUPS = [
    'Pecho', 'Espalda', 'Pierna', 'Glúteo', 'Hombro', 'Bíceps',
    'Tríceps', 'Core', 'Cuerpo completo'
  ];

  const EQUIPMENT = [
    'Barra', 'Mancuernas', 'Máquina', 'Polea', 'Kettlebell', 'Bandas',
    'Peso corporal', 'Cardio', 'Otro'
  ];

  const DEFAULT_EXERCISES = [
    { id: 'ex-bench', name: 'Press banca', type: 'weighted', muscle: 'Pecho', equipment: 'Barra' },
    { id: 'ex-squat', name: 'Sentadilla', type: 'weighted', muscle: 'Pierna', equipment: 'Barra' },
    { id: 'ex-deadlift', name: 'Peso muerto', type: 'weighted', muscle: 'Espalda', equipment: 'Barra' },
    { id: 'ex-overhead', name: 'Press militar', type: 'weighted', muscle: 'Hombro', equipment: 'Barra' },
    { id: 'ex-row', name: 'Remo con barra', type: 'weighted', muscle: 'Espalda', equipment: 'Barra' },
    { id: 'ex-latpulldown', name: 'Jalón al pecho', type: 'weighted', muscle: 'Espalda', equipment: 'Máquina' },
    { id: 'ex-legpress', name: 'Prensa de piernas', type: 'weighted', muscle: 'Pierna', equipment: 'Máquina' },
    { id: 'ex-curl', name: 'Curl de bíceps', type: 'weighted', muscle: 'Bíceps', equipment: 'Mancuernas' },
    { id: 'ex-triceps', name: 'Extensión de tríceps', type: 'weighted', muscle: 'Tríceps', equipment: 'Polea' },
    { id: 'ex-lateral', name: 'Elevaciones laterales', type: 'weighted', muscle: 'Hombro', equipment: 'Mancuernas' },
    { id: 'ex-hipthrust', name: 'Hip thrust', type: 'weighted', muscle: 'Glúteo', equipment: 'Barra' },
    { id: 'ex-cable-row', name: 'Remo en polea', type: 'weighted', muscle: 'Espalda', equipment: 'Polea' },
    { id: 'ex-pullup', name: 'Dominadas', type: 'bodyweight', muscle: 'Espalda', equipment: 'Peso corporal' },
    { id: 'ex-pushup', name: 'Flexiones', type: 'bodyweight', muscle: 'Pecho', equipment: 'Peso corporal' },
    { id: 'ex-lunge', name: 'Zancadas', type: 'bodyweight', muscle: 'Pierna', equipment: 'Peso corporal' },
    { id: 'ex-dip', name: 'Fondos', type: 'bodyweight', muscle: 'Tríceps', equipment: 'Peso corporal' },
    { id: 'ex-crunch', name: 'Abdominales', type: 'bodyweight', muscle: 'Core', equipment: 'Peso corporal' },
    { id: 'ex-burpee', name: 'Burpees', type: 'bodyweight', muscle: 'Cuerpo completo', equipment: 'Peso corporal' }
  ].map((e) => Object.freeze(e)).map((e) => ({ ...e }));

  const ACTIVITY_PRESETS = [
    { name: 'Correr al aire libre', group: 'Correr', unit: 'km' },
    { name: 'Correr en cinta', group: 'Correr', unit: 'km' },
    { name: 'Caminar', group: 'Caminar', unit: 'km' },
    { name: 'Bici estática', group: 'Bici', unit: 'km' },
    { name: 'Ciclismo', group: 'Bici', unit: 'km' },
    { name: 'Natación', group: 'Natación', unit: 'm' },
    { name: 'Remo', group: 'Remo', unit: 'm' },
    { name: 'Elíptica', group: 'Otro', unit: 'km' },
    { name: 'HIIT', group: 'Otro', unit: 'km' },
    { name: 'Escalada', group: 'Otro', unit: 'km' },
    { name: 'Otro cardio', group: 'Otro', unit: 'km' }
  ];

  const CARDIO_GROUPS = ['Correr', 'Caminar', 'Bici', 'Natación', 'Remo', 'Otro'];

  const METRICS = [
    { key: 'weight', field: 'weightKg', label: 'Peso', short: 'Peso', unit: 'weight', color: '#161812', goalMetric: 'weight' },
    { key: 'fat', field: 'bodyFatPct', label: 'Grasa corporal', short: 'Grasa', unit: '%', color: '#f06b45', goalMetric: 'fat' },
    { key: 'muscle', field: 'muscleMassKg', label: 'Masa muscular', short: 'Músculo', unit: 'weight', color: '#2f8f83', goalMetric: 'muscle' },
    { key: 'water', field: 'waterPct', label: 'Agua corporal', short: 'Agua', unit: '%', color: '#3f7fd9', goalMetric: null },
    { key: 'visceral', field: 'visceralFat', label: 'Grasa visceral', short: 'Visceral', unit: 'nivel', color: '#c99b31', goalMetric: null },
    { key: 'waist', field: 'waistCm', label: 'Cintura', short: 'Cintura', unit: 'length', color: '#8b6db6', goalMetric: 'waist' }
  ];

  const BODY_GOAL_METRICS = ['weight', 'fat', 'muscle', 'waist'];

  /* ------------------------------------------------------------------ *
   * Utilidades básicas
   * ------------------------------------------------------------------ */

  function uid(prefix) {
    const p = prefix || 'id';
    let random;
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        random = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
      }
    } catch (_) { /* sin crypto disponible */ }
    if (!random) {
      random = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    }
    return p + '-' + random;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round(value, decimals) {
    const d = Math.pow(10, decimals == null ? 2 : decimals);
    return Math.round((Number(value) + Number.EPSILON) * d) / d;
  }

  function toNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (value == null) return null;
    let s = String(value).trim().replace(/\s/g, '').replace(/[^\d.,+\-]/g, '');
    if (!s) return null;
    const hasComma = s.includes(',');
    const hasDot = s.includes('.');
    if (hasComma && hasDot) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (hasComma) {
      const parts = s.split(',');
      s = parts.length === 2 ? parts[0] + '.' + parts[1] : s.replace(/,/g, '');
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function fmtNumber(value, decimals) {
    if (value == null || Number.isNaN(Number(value))) return '—';
    const d = decimals == null ? (Math.abs(Number(value)) % 1 === 0 ? 0 : 1) : decimals;
    try {
      return new Intl.NumberFormat('es-ES', {
        minimumFractionDigits: d,
        maximumFractionDigits: d
      }).format(Number(value));
    } catch (_) {
      return String(round(Number(value), d)).replace('.', ',');
    }
  }

  function parseISODate(value) {
    if (!value) return null;
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return null;
      return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 12, 0, 0, 0);
    }
    const s = String(value).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]) - 1;
    const d = Number(m[3]);
    const date = new Date(y, mo, d, 12, 0, 0, 0);
    if (date.getFullYear() !== y || date.getMonth() !== mo || date.getDate() !== d) return null;
    return date;
  }

  function toISO(date) {
    if (!date) return null;
    const d = parseISODate(date);
    if (!d) return null;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function todayISO(date) {
    return toISO(date || new Date());
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function addDays(value, amount) {
    const d = parseISODate(value);
    if (!d) return null;
    d.setDate(d.getDate() + Number(amount || 0));
    return toISO(d);
  }

  function addMonths(value, amount) {
    const d = parseISODate(value);
    if (!d) return null;
    const originalDay = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + Number(amount || 0));
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(originalDay, last));
    return toISO(d);
  }

  function diffDays(from, to) {
    const a = parseISODate(from);
    const b = parseISODate(to);
    if (!a || !b) return null;
    return Math.round((b.getTime() - a.getTime()) / DAY_MS);
  }

  function startOfWeek(value, weekStartsOn) {
    const d = parseISODate(value);
    if (!d) return null;
    const start = weekStartsOn === 0 ? 0 : 1;
    const diff = (d.getDay() - start + 7) % 7;
    d.setDate(d.getDate() - diff);
    return toISO(d);
  }

  function startOfMonth(value) {
    const d = parseISODate(value);
    if (!d) return null;
    return toISO(new Date(d.getFullYear(), d.getMonth(), 1, 12));
  }

  function endOfMonth(value) {
    const d = parseISODate(value);
    if (!d) return null;
    return toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
  }

  function startOfYear(value) {
    const d = parseISODate(value);
    if (!d) return null;
    return d.getFullYear() + '-01-01';
  }

  function endOfYear(value) {
    const d = parseISODate(value);
    if (!d) return null;
    return d.getFullYear() + '-12-31';
  }

  function periodRange(unit, anchor, weekStartsOn) {
    const date = toISO(anchor) || todayISO();
    if (unit === 'day') return { start: date, end: date, unit: 'day' };
    if (unit === 'week') {
      const start = startOfWeek(date, weekStartsOn);
      return { start, end: addDays(start, 6), unit: 'week' };
    }
    if (unit === 'year') {
      return { start: startOfYear(date), end: endOfYear(date), unit: 'year' };
    }
    return { start: startOfMonth(date), end: endOfMonth(date), unit: 'month' };
  }

  function formatDate(value, style, includeYear) {
    const d = parseISODate(value);
    if (!d) return '—';
    const options = style === 'long'
      ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      : style === 'medium'
        ? { day: 'numeric', month: 'short', year: 'numeric' }
        : style === 'month'
          ? { month: 'long', year: 'numeric' }
          : style === 'weekday'
            ? { weekday: 'short', day: 'numeric', month: 'short' }
            : { day: '2-digit', month: 'short', year: includeYear === false ? undefined : 'numeric' };
    try {
      let text = new Intl.DateTimeFormat('es-ES', options).format(d);
      text = text.replace(/,/g, '');
      return text.charAt(0).toUpperCase() + text.slice(1);
    } catch (_) {
      return toISO(d);
    }
  }

  function formatDateShort(value) {
    const d = parseISODate(value);
    if (!d) return '—';
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  }

  function formatMonthYear(value) {
    return formatDate(value, 'month');
  }

  function weekdayShort(value) {
    const d = parseISODate(value);
    if (!d) return '';
    try {
      return new Intl.DateTimeFormat('es-ES', { weekday: 'short' }).format(d).replace('.', '');
    } catch (_) { return ''; }
  }

  function formatDateTime(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat('es-ES', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
      }).format(d);
    } catch (_) { return String(value); }
  }

  function isoWeekNumber(value) {
    const d = parseISODate(value);
    if (!d) return null;
    const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const dayNr = (target.getDay() + 6) % 7;
    target.setDate(target.getDate() - dayNr + 3);
    const firstThursday = new Date(target.getFullYear(), 0, 4);
    const firstDayNr = (firstThursday.getDay() + 6) % 7;
    firstThursday.setDate(firstThursday.getDate() - firstDayNr + 3);
    return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * DAY_MS));
  }

  function periodLabel(unit, anchor) {
    const range = periodRange(unit, anchor, 1);
    if (unit === 'day') return formatDate(range.start, 'long');
    if (unit === 'week') {
      const y = parseISODate(range.start).getFullYear();
      return 'Semana ' + isoWeekNumber(range.start) + ' · ' + y;
    }
    if (unit === 'year') return String(parseISODate(range.start).getFullYear());
    return formatMonthYear(range.start);
  }

  function shiftPeriod(unit, anchor, amount, weekStartsOn) {
    const range = periodRange(unit, anchor, weekStartsOn);
    if (unit === 'day') return addDays(range.start, amount);
    if (unit === 'week') return addDays(range.start, amount * 7);
    if (unit === 'year') return addMonths(range.start, amount * 12);
    return addMonths(range.start, amount);
  }

  /* ------------------------------------------------------------------ *
   * Unidades
   * ------------------------------------------------------------------ */

  const KG_PER_LB = 0.45359237;
  const CM_PER_IN = 2.54;
  const KM_PER_MI = 1.609344;
  const M_PER_FT = 0.3048;

  function kgToLb(kg) { return kg == null ? null : kg / KG_PER_LB; }
  function lbToKg(lb) { return lb == null ? null : lb * KG_PER_LB; }
  function kgToUnit(kg, unit) {
    if (kg == null) return null;
    return unit === 'lb' ? kgToLb(kg) : kg;
  }
  function unitToKg(value, unit) {
    if (value == null) return null;
    return unit === 'lb' ? lbToKg(value) : value;
  }
  function cmToIn(cm) { return cm == null ? null : cm / CM_PER_IN; }
  function inToCm(inches) { return inches == null ? null : inches * CM_PER_IN; }
  function cmToUnit(cm, unit) { return unit === 'in' ? cmToIn(cm) : cm; }
  function unitToCm(value, unit) { return unit === 'in' ? inToCm(value) : value; }
  function kmToMi(km) { return km == null ? null : km / KM_PER_MI; }
  function miToKm(mi) { return mi == null ? null : mi * KM_PER_MI; }
  function mToKm(m) { return m == null ? null : m / 1000; }
  function kmToM(km) { return km == null ? null : km * 1000; }
  function distanceToKm(value, unit) {
    if (value == null) return null;
    if (unit === 'mi') return miToKm(value);
    if (unit === 'm' || unit === 'ft') return unit === 'ft' ? (value * M_PER_FT) / 1000 : value / 1000;
    return value;
  }
  function kmToUnit(km, unit) {
    if (km == null) return null;
    if (unit === 'mi') return kmToMi(km);
    if (unit === 'm') return kmToM(km);
    if (unit === 'ft') return (km * 1000) / M_PER_FT;
    return km;
  }
  function mToDistanceUnit(m, unit) {
    if (m == null) return null;
    if (unit === 'ft') return m / M_PER_FT;
    return m;
  }
  function distanceUnitToM(value, unit) {
    if (value == null) return null;
    return unit === 'ft' ? value * M_PER_FT : value;
  }
  function elevationToUnit(m, unit) { return mToDistanceUnit(m, unit === 'ft' ? 'ft' : 'm'); }

  function weightUnitLabel(unit) { return unit === 'lb' ? 'lb' : 'kg'; }
  function distanceUnitLabel(unit) {
    return unit === 'mi' ? 'mi' : unit === 'm' ? 'm' : unit === 'ft' ? 'ft' : 'km';
  }
  function lengthUnitLabel(unit) { return unit === 'in' ? 'in' : 'cm'; }

  function formatWeight(kg, unit, decimals) {
    if (kg == null) return '—';
    const value = kgToUnit(kg, unit);
    return fmtNumber(value, decimals == null ? 1 : decimals) + ' ' + weightUnitLabel(unit);
  }
  function formatDistance(km, unit, decimals) {
    if (km == null) return '—';
    const value = kmToUnit(km, unit || 'km');
    const d = decimals == null ? (Math.abs(value) >= 100 ? 0 : 2) : decimals;
    return fmtNumber(value, d) + ' ' + distanceUnitLabel(unit);
  }
  function formatLength(cm, unit, decimals) {
    if (cm == null) return '—';
    return fmtNumber(cmToUnit(cm, unit), decimals == null ? 1 : decimals) + ' ' + lengthUnitLabel(unit);
  }
  function formatSpeed(kmh, distanceUnit) {
    if (kmh == null) return '—';
    if (distanceUnit === 'mi') return fmtNumber(kmh / KM_PER_MI, 1) + ' mph';
    return fmtNumber(kmh, 1) + ' km/h';
  }

  function formatDuration(totalSeconds, forceHours) {
    const raw = Number(totalSeconds);
    if (!Number.isFinite(raw) || raw < 0) return '—';
    const secs = Math.round(raw);
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0 || forceHours) {
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function parseDuration(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 60);
    const s = String(value).trim().toLowerCase();
    let hours = 0;
    let minutes = 0;
    let seconds = 0;
    const hMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hora|horas)/);
    const mMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:m|min|minuto|minutos)(?![a-z])/);
    const sMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:s|seg|segundo|segundos)(?![a-z])/);
    if (hMatch || mMatch || sMatch) {
      hours = hMatch ? toNumber(hMatch[1]) : 0;
      minutes = mMatch ? toNumber(mMatch[1]) : 0;
      seconds = sMatch ? toNumber(sMatch[1]) : 0;
    } else if (/^\d{1,2}(?::\d{1,2}){1,2}$/.test(s)) {
      const parts = s.split(':').map(Number);
      if (parts.length === 3) { hours = parts[0]; minutes = parts[1]; seconds = parts[2]; }
      else { minutes = parts[0]; seconds = parts[1]; }
    } else {
      const n = toNumber(s);
      if (n == null) return null;
      return Math.round(n * 60);
    }
    return Math.round(hours * 3600 + minutes * 60 + seconds);
  }

  function paceSecondsPerKm(distanceKm, durationSec) {
    if (!distanceKm || distanceKm <= 0 || !durationSec || durationSec <= 0) return null;
    return durationSec / distanceKm;
  }

  function formatPace(distanceKm, durationSec, distanceUnit) {
    const secPerKm = paceSecondsPerKm(distanceKm, durationSec);
    if (secPerKm == null) return '—';
    let secPerUnit = secPerKm;
    let suffix = 'min/km';
    if (distanceUnit === 'mi') { secPerUnit = secPerKm * KM_PER_MI; suffix = 'min/mi'; }
    const total = Math.round(secPerUnit);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ':' + String(s).padStart(2, '0') + ' ' + suffix;
  }

  function speedKmh(distanceKm, durationSec) {
    if (!distanceKm || !durationSec) return null;
    return distanceKm / (durationSec / 3600);
  }

  /* ------------------------------------------------------------------ *
   * Estado, migración y datos iniciales
   * ------------------------------------------------------------------ */

  function defaultSettings() {
    return {
      weightUnit: 'kg',
      heightUnit: 'cm',
      distanceUnit: 'km',
      weekStartsOn: 1,
      theme: 'system',
      showTips: true,
      askDeleteConfirm: true,
      createdFrom: 'web'
    };
  }

  function defaultProfile() {
    return {
      name: '',
      birthDate: '',
      sex: '',
      heightCm: null,
      activityLevel: 'moderado',
      notes: '',
      createdAt: new Date().toISOString()
    };
  }

  function createDefaultState() {
    return {
      version: APP_VERSION,
      profile: defaultProfile(),
      settings: defaultSettings(),
      measurements: [],
      bodyGoal: null,
      goals: [],
      workouts: [],
      exercises: JSON.parse(JSON.stringify(DEFAULT_EXERCISES)),
      photos: [],
      achievements: [],
      meta: { createdAt: new Date().toISOString(), onboarded: false, updatedAt: null }
    };
  }

  function sanitizeState(input) {
    const base = createDefaultState();
    if (!input || typeof input !== 'object') return base;
    const state = {
      ...base,
      ...input,
      profile: { ...base.profile, ...(input.profile || {}) },
      settings: { ...base.settings, ...(input.settings || {}) },
      meta: { ...base.meta, ...(input.meta || {}) }
    };
    state.version = APP_VERSION;
    state.measurements = Array.isArray(input.measurements)
      ? input.measurements.filter((m) => m && toISO(m.date)).map((m) => ({
        ...m,
        id: m.id || uid('m'),
        date: toISO(m.date),
        weightKg: positiveOrNull(m.weightKg),
        bodyFatPct: positiveOrNull(m.bodyFatPct),
        muscleMassKg: positiveOrNull(m.muscleMassKg),
        waterPct: positiveOrNull(m.waterPct),
        visceralFat: positiveOrNull(m.visceralFat),
        boneMassKg: positiveOrNull(m.boneMassKg),
        bmrKcal: positiveOrNull(m.bmrKcal),
        bmi: positiveOrNull(m.bmi),
        waistCm: positiveOrNull(m.waistCm),
        chestCm: positiveOrNull(m.chestCm),
        hipCm: positiveOrNull(m.hipCm),
        armCm: positiveOrNull(m.armCm),
        thighCm: positiveOrNull(m.thighCm),
        neckCm: positiveOrNull(m.neckCm),
        note: typeof m.note === 'string' ? m.note : '',
        source: m.source === 'scale' || m.source === 'import' ? m.source : 'manual',
        createdAt: m.createdAt || new Date().toISOString()
      })).sort((a, b) => a.date.localeCompare(b.date))
      : [];
    state.workouts = Array.isArray(input.workouts)
      ? input.workouts.filter((w) => w && toISO(w.date)).map((w) => normalizeWorkout(w))
      : [];
    state.exercises = mergeExercises(input.exercises);
    state.photos = Array.isArray(input.photos) ? input.photos.filter((p) => p && p.id && toISO(p.date)).map((p) => ({
      ...p,
      id: String(p.id),
      date: toISO(p.date),
      type: p.type || 'otro',
      caption: typeof p.caption === 'string' ? p.caption : '',
      weightKg: positiveOrNull(p.weightKg)
    })) : [];
    state.goals = Array.isArray(input.goals) ? input.goals.filter((g) => g && g.target != null).map((g) => ({
      ...g,
      id: g.id || uid('g'),
      title: g.title || goalDefaultTitle(g),
      period: ['week', 'month', 'year'].includes(g.period) ? g.period : 'week',
      kind: ['distance', 'duration', 'sessions', 'exercise_weight'].includes(g.kind) ? g.kind : 'sessions'
    })) : [];
    if (input.bodyGoal && BODY_GOAL_METRICS.includes(input.bodyGoal.metric)) {
      state.bodyGoal = {
        ...input.bodyGoal,
        startValue: positiveOrNull(input.bodyGoal.startValue),
        targetValue: positiveOrNull(input.bodyGoal.targetValue),
        startDate: toISO(input.bodyGoal.startDate) || todayISO(),
        targetDate: toISO(input.bodyGoal.targetDate) || addMonths(todayISO(), 3)
      };
    } else {
      state.bodyGoal = null;
    }
    if (!state.profile.name && input.meta && input.meta.onboarded) state.meta.onboarded = true;
    return state;
  }

  function positiveOrNull(value) {
    const n = toNumber(value);
    return n != null && n > 0 ? n : null;
  }

  function mergeExercises(list) {
    const custom = Array.isArray(list) ? list.filter((e) => e && e.name).map((e) => ({
      id: e.id || uid('ex'),
      name: String(e.name).trim(),
      type: e.type === 'bodyweight' ? 'bodyweight' : 'weighted',
      muscle: e.muscle || 'Cuerpo completo',
      equipment: e.equipment || 'Otro',
      custom: Boolean(e.custom),
      archived: Boolean(e.archived)
    })) : [];
    const byId = new Map();
    DEFAULT_EXERCISES.forEach((e) => byId.set(e.id, { ...e }));
    custom.forEach((e) => byId.set(e.id, e));
    return Array.from(byId.values());
  }

  function normalizeWorkout(w) {
    const type = ['strength', 'cardio', 'mobility', 'custom'].includes(w.type) ? w.type : 'strength';
    const workout = {
      id: w.id || uid('w'),
      date: toISO(w.date) || todayISO(),
      title: w.title || defaultWorkoutTitle(w.date),
      type,
      status: w.status === 'planned' ? 'planned' : 'done',
      notes: typeof w.notes === 'string' ? w.notes : '',
      durationMin: positiveOrNull(w.durationMin),
      weightUnit: w.weightUnit === 'lb' ? 'lb' : 'kg',
      createdAt: w.createdAt || new Date().toISOString(),
      updatedAt: w.updatedAt || new Date().toISOString(),
      exercises: [],
      cardio: null,
      customLabel: w.customLabel || ''
    };
    if (type === 'strength' && Array.isArray(w.exercises)) {
      workout.exercises = w.exercises.filter((e) => e && e.name).map((e) => ({
        id: e.id || uid('we'),
        exerciseId: e.exerciseId || null,
        name: String(e.name),
        type: e.type === 'bodyweight' ? 'bodyweight' : 'weighted',
        muscle: e.muscle || '',
        equipment: e.equipment || '',
        sets: Array.isArray(e.sets) ? e.sets.map((s) => ({
          id: s.id || uid('set'),
          weightKg: positiveOrNull(s.weightKg),
          reps: Math.max(0, Math.round(toNumber(s.reps) || 0)),
          rpe: (() => { const n = toNumber(s.rpe); return n != null && n >= 1 && n <= 10 ? n : null; })(),
          done: s.done !== false
        })) : []
      }));
    }
    if (w.cardio && typeof w.cardio === 'object') {
      const cardio = w.cardio;
      workout.cardio = {
        activity: cardio.activity || 'Correr al aire libre',
        activityGroup: cardio.activityGroup || groupForActivity(cardio.activity),
        distanceKm: positiveOrNull(cardio.distanceKm != null ? cardio.distanceKm : distanceToKm(cardio.distance, cardio.distanceUnit)),
        distanceUnit: ['km', 'mi', 'm'].includes(cardio.distanceUnit) ? cardio.distanceUnit : 'km',
        durationSec: positiveOrNull(cardio.durationSec),
        elevationM: positiveOrNull(cardio.elevationM),
        avgHr: positiveOrNull(cardio.avgHr),
        maxHr: positiveOrNull(cardio.maxHr),
        calories: positiveOrNull(cardio.calories),
        inclinePct: cardio.inclinePct == null ? null : toNumber(cardio.inclinePct),
        source: cardio.source || 'manual'
      };
    }
    return workout;
  }

  function defaultWorkoutTitle(date) {
    return 'Entrenamiento ' + formatDateShort(date || todayISO());
  }

  function defaultGoalTitle(goal) {
    if (!goal) return 'Objetivo';
    if (goal.kind === 'distance') return 'Distancia · ' + (goal.activityGroup || 'Todo');
    if (goal.kind === 'duration') return 'Tiempo · ' + (goal.activityGroup || 'Todo');
    if (goal.kind === 'exercise_weight') return 'Fuerza';
    return 'Sesiones';
  }

  function groupForActivity(activity) {
    const preset = ACTIVITY_PRESETS.find((a) => a.name === activity);
    return preset ? preset.group : 'Otro';
  }

  /* ------------------------------------------------------------------ *
   * Medidas y objetivos corporales
   * ------------------------------------------------------------------ */

  function metricInfo(key) {
    return METRICS.find((m) => m.key === key) || METRICS[0];
  }

  function sortedMeasurements(measurements) {
    return (measurements || []).slice().sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      return d !== 0 ? d : String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  }

  function latestMeasurement(measurements, beforeDate) {
    const list = sortedMeasurements(measurements).filter((m) => !beforeDate || m.date <= beforeDate);
    return list.length ? list[list.length - 1] : null;
  }

  function previousMeasurement(measurements, current) {
    if (!current) return null;
    const list = sortedMeasurements(measurements).filter((m) => m.id !== current.id &&
      (m.date < current.date || (m.date === current.date && String(m.createdAt) < String(current.createdAt))));
    return list.length ? list[list.length - 1] : null;
  }

  function measurementValue(measurement, metricKey) {
    if (!measurement) return null;
    const info = metricInfo(metricKey);
    const v = measurement[info.field];
    return v != null && Number.isFinite(Number(v)) ? Number(v) : null;
  }

  function calculateBMI(weightKg, heightCm) {
    if (!weightKg || !heightCm) return null;
    const m = heightCm / 100;
    return weightKg / (m * m);
  }

  function bmiCategory(bmi) {
    if (bmi == null) return { label: '—', tone: 'neutral' };
    if (bmi < 18.5) return { label: 'Bajo peso', tone: 'warn' };
    if (bmi < 25) return { label: 'Rango habitual', tone: 'good' };
    if (bmi < 30) return { label: 'Sobrepeso', tone: 'warn' };
    return { label: 'Obesidad', tone: 'danger' };
  }

  function formatMetric(metricKey, value, settings) {
    if (value == null) return '—';
    const info = metricInfo(metricKey);
    if (info.unit === 'weight') return formatWeight(value, (settings && settings.weightUnit) || 'kg');
    if (info.unit === 'length') return formatLength(value, (settings && settings.heightUnit) || 'cm');
    if (info.unit === '%') return fmtNumber(value, 1) + ' %';
    return fmtNumber(value, 1) + ' ' + info.unit;
  }

  function bodyGoalProgress(state, currentMeasurementOverride) {
    const goal = state && state.bodyGoal;
    if (!goal) return null;
    const info = metricInfo(goal.metric);
    const currentM = currentMeasurementOverride || latestMeasurement(state.measurements);
    const currentValue = currentM ? measurementValue(currentM, goal.metric) : null;
    let startValue = goal.startValue;
    if (startValue == null) {
      const startM = sortedMeasurements(state.measurements).find((m) => m.date >= goal.startDate && measurementValue(m, goal.metric) != null);
      startValue = startM ? measurementValue(startM, goal.metric) : currentValue;
    }
    const targetValue = goal.targetValue;
    const startDate = goal.startDate;
    const targetDate = goal.targetDate;
    const today = currentM ? currentM.date : todayISO();
    const direction = targetValue < startValue ? 'lose' : targetValue > startValue ? 'gain' : 'maintain';
    const totalChange = Math.abs(targetValue - startValue);
    const actualChange = currentValue == null ? null : Math.abs(startValue - currentValue);
    const remaining = currentValue == null ? null : Math.abs(targetValue - currentValue);
    const progressRaw = currentValue == null || totalChange === 0
      ? null
      : ((direction === 'lose' ? startValue - currentValue : currentValue - startValue) / totalChange);
    const progress = progressRaw == null ? null : clamp(progressRaw, 0, 1);
    const daysElapsed = Math.max(1, diffDays(startDate, today) || 1);
    const daysTotal = Math.max(1, diffDays(startDate, targetDate) || 1);
    const daysLeft = diffDays(today, targetDate);
    const elapsedPct = clamp(daysElapsed / daysTotal, 0, 1);
    const pacePerWeek = currentValue == null ? null : ((direction === 'lose' ? startValue - currentValue : currentValue - startValue) / daysElapsed) * 7;
    const requiredPerWeek = daysLeft != null && daysLeft > 0 && currentValue != null && remaining != null
      ? ((direction === 'lose' ? currentValue - targetValue : targetValue - currentValue) / daysLeft) * 7
      : null;
    let projectedDate = null;
    if (currentValue != null && pacePerWeek != null && pacePerWeek !== 0) {
      const signOk = (direction === 'lose' && pacePerWeek > 0) || (direction === 'gain' && pacePerWeek > 0) || direction === 'maintain';
      if (signOk && remaining != null) {
        const daily = Math.abs(pacePerWeek) / 7;
        const daysNeeded = daily > 0 ? Math.ceil(remaining / daily) : null;
        if (daysNeeded != null && daysNeeded < 3650) projectedDate = addDays(today, daysNeeded);
      }
    }
    let status = 'on_track';
    let statusLabel = 'En marcha';
    if (direction === 'maintain') {
      status = 'maintain';
      statusLabel = 'Mantener';
    } else if (currentValue == null) {
      status = 'no_data';
      statusLabel = 'Sin datos';
    } else if (progressRaw != null && progressRaw >= 1) {
      status = 'achieved';
      statusLabel = 'Objetivo alcanzado';
    } else if (progressRaw != null && progressRaw < 0) {
      status = 'behind';
      statusLabel = 'En dirección contraria';
    } else if (daysLeft != null && daysLeft < 0) {
      status = 'expired';
      statusLabel = 'Fecha superada';
    } else if (progress != null && elapsedPct > 0 && progress + 0.03 < elapsedPct) {
      status = 'behind';
      statusLabel = 'Por debajo del ritmo';
    } else if (projectedDate && daysLeft != null && daysLeft >= 0 && (diffDays(targetDate, projectedDate) || 0) > 4) {
      status = 'behind';
      statusLabel = 'Por debajo del ritmo';
    } else if (progress != null && progress > elapsedPct + 0.03) {
      status = 'ahead';
      statusLabel = 'Por delante del plan';
    }
    let feasibility = null;
    if (requiredPerWeek != null && currentValue != null) {
      if (goal.metric === 'weight' && direction === 'lose') {
        const pctWeek = (Math.abs(requiredPerWeek) / currentValue) * 100;
        feasibility = pctWeek > 1.25 ? 'muy_exigente' : pctWeek > 0.9 ? 'exigente' : 'razonable';
      } else if (goal.metric === 'weight' && direction === 'gain') {
        const pctWeek = (Math.abs(requiredPerWeek) / currentValue) * 100;
        feasibility = pctWeek > 0.5 ? 'muy_exigente' : pctWeek > 0.35 ? 'exigente' : 'razonable';
      } else {
        const relative = totalChange > 0 ? (Math.abs(requiredPerWeek) * 7) / totalChange : 0;
        feasibility = relative > 1.6 ? 'muy_exigente' : relative > 1 ? 'exigente' : 'razonable';
      }
    }
    return {
      goal,
      metric: goal.metric,
      metricLabel: info.label,
      field: info.field,
      unit: info.unit,
      startValue,
      targetValue,
      currentValue,
      startDate,
      targetDate,
      currentDate: today,
      direction,
      progress,
      progressRaw,
      totalChange,
      actualChange,
      remaining,
      daysElapsed,
      daysTotal,
      daysLeft,
      elapsedPct,
      pacePerWeek,
      requiredPerWeek,
      projectedDate,
      status,
      statusLabel,
      feasibility,
      goalAchieved: progressRaw != null && progressRaw >= 1
    };
  }

  function bodyGoalSuggestion(state) {
    const latest = latestMeasurement(state.measurements);
    if (!latest || !latest.weightKg) return null;
    return {
      startValue: latest.weightKg,
      startDate: latest.date,
      targetValue: round(latest.weightKg - Math.max(2, latest.weightKg * 0.05), 1),
      targetDate: addMonths(latest.date, 3),
      metric: 'weight'
    };
  }

  function analyzeMeasurement(options) {
    const measurement = options && options.measurement;
    const state = options && options.state;
    const previous = (options && options.previous) || previousMeasurement(state.measurements, measurement);
    const heightCm = state && state.profile ? state.profile.heightCm : null;
    const items = [];
    const flags = [];
    if (!measurement) {
      return { headline: 'Sin datos suficientes', tone: 'neutral', items, flags };
    }
    const currentWeight = measurement.weightKg;
    const bmi = measurement.bmi || calculateBMI(currentWeight, heightCm);
    const category = bmiCategory(bmi);
    let headline = previous ? 'Comparativa con tu medición anterior' : 'Primera medición registrada';
    let tone = 'good';
    if (previous) {
      const days = Math.max(1, diffDays(previous.date, measurement.date) || 1);
      if (measurement.weightKg != null && previous.weightKg != null) {
        const delta = measurement.weightKg - previous.weightKg;
        const perWeek = (delta / days) * 7;
        items.push({
          label: 'Peso',
          value: (delta > 0 ? '+' : '') + fmtNumber(delta, 1) + ' kg',
          detail: 'en ' + days + (days === 1 ? ' día' : ' días') + ' · ' + (perWeek > 0 ? '+' : '') + fmtNumber(perWeek, 2) + ' kg/semana',
          tone: Math.abs(delta) < 0.15 ? 'neutral' : 'data'
        });
        if (Math.abs(delta) > 2 && days <= 7) {
          flags.push('El peso ha cambiado más de 2 kg en una semana. En básculas de bioimpedancia, la hidratación y la hora del día pueden mover el resultado; conviene repetir la medición en condiciones similares.');
        }
      }
      if (measurement.bodyFatPct != null && previous.bodyFatPct != null) {
        const delta = measurement.bodyFatPct - previous.bodyFatPct;
        items.push({
          label: 'Grasa corporal',
          value: (delta > 0 ? '+' : '') + fmtNumber(delta, 1) + ' pp',
          detail: 'variación absoluta',
          tone: Math.abs(delta) < 0.3 ? 'neutral' : 'data'
        });
      }
      if (measurement.muscleMassKg != null && previous.muscleMassKg != null) {
        const delta = measurement.muscleMassKg - previous.muscleMassKg;
        items.push({
          label: 'Masa muscular',
          value: (delta > 0 ? '+' : '') + fmtNumber(delta, 1) + ' kg',
          detail: 'estimación de la báscula',
          tone: Math.abs(delta) < 0.2 ? 'neutral' : 'data'
        });
      }
    }
    if (bmi != null) {
      items.push({
        label: 'IMC',
        value: fmtNumber(bmi, 1),
        detail: category.label + (heightCm ? ' · altura ' + fmtNumber(heightCm, 0) + ' cm' : ' · añade tu altura en el perfil'),
        tone: category.tone
      });
    } else if (currentWeight != null) {
      flags.push('Falta tu altura en el perfil para calcular el IMC.');
    }
    const goal = bodyGoalProgress(state, measurement);
    if (goal && goal.progress != null) {
      items.push({
        label: 'Objetivo de ' + goal.metricLabel.toLowerCase(),
        value: Math.round(goal.progress * 100) + ' %',
        detail: goal.statusLabel + (goal.projectedDate ? ' · proyección ' + formatDateShort(goal.projectedDate) : ''),
        tone: goal.status === 'behind' || goal.status === 'expired' ? 'warn' : 'good'
      });
      if (goal.status === 'behind') tone = 'warn';
      if (goal.feasibility === 'muy_exigente') {
        flags.push('El ritmo necesario para llegar a la fecha del objetivo es muy exigente. Puedes ampliar la fecha para que el plan sea más sostenible.');
      }
    } else if (!state?.bodyGoal) {
      items.push({
        label: 'Objetivo',
        value: 'Sin definir',
        detail: 'crea un objetivo para ver tu progreso',
        tone: 'neutral'
      });
    }
    if (measurement.bodyFatPct != null) {
      if (measurement.bodyFatPct < 5) flags.push('La grasa corporal indicada es muy baja para un uso general. La báscula puede fallar; si el valor se repite, consulta con un profesional sanitario.');
      if (measurement.bodyFatPct > 50) flags.push('La grasa corporal indicada es muy alta. Revisa que la báscula esté configurada con tus datos y, si se repite, consulta con un profesional sanitario.');
    }
    if (measurement.muscleMassKg != null && currentWeight != null && measurement.muscleMassKg > currentWeight) {
      flags.push('La masa muscular no puede superar el peso total. Revisa los valores detectados antes de guardarlos.');
      tone = 'warn';
    }
    if (!items.length) {
      items.push({ label: 'Datos guardados', value: 'Sin comparativa', detail: 'añade peso o composición corporal para ver un análisis', tone: 'neutral' });
    }
    return {
      headline,
      tone,
      items,
      flags,
      bmi,
      bmiCategory: category,
      summary: items.map((i) => i.label + ': ' + i.value + ' (' + i.detail + ')').join(' · ')
    };
  }

  function bodyTimeline(measurements, metricKey, limit) {
    const list = sortedMeasurements(measurements)
      .filter((m) => measurementValue(m, metricKey) != null)
      .map((m) => ({ date: m.date, value: measurementValue(m, metricKey), measurement: m }));
    return limit ? list.slice(-limit) : list;
  }

  function measurementDelta(measurements, metricKey, days) {
    const current = latestMeasurement(measurements);
    if (!current) return null;
    const currentValue = measurementValue(current, metricKey);
    if (currentValue == null) return null;
    const cutoff = addDays(current.date, -(days || 30));
    const candidates = sortedMeasurements(measurements).filter((m) => m.date <= cutoff && measurementValue(m, metricKey) != null);
    const old = candidates.length ? candidates[candidates.length - 1] : null;
    if (!old) return null;
    return { delta: currentValue - measurementValue(old, metricKey), date: old.date, current: currentValue, previous: measurementValue(old, metricKey) };
  }

  /* ------------------------------------------------------------------ *
   * Entrenamientos
   * ------------------------------------------------------------------ */

  function workoutExerciseVolume(ex) {
    if (!ex || !Array.isArray(ex.sets)) return 0;
    return ex.sets.reduce((sum, set) => {
      if (set.done === false) return sum;
      const reps = Number(set.reps) || 0;
      const weight = ex.type === 'bodyweight' ? 0 : (Number(set.weightKg) || 0);
      return sum + (reps * weight);
    }, 0);
  }

  function workoutVolume(workout) {
    if (!workout || !Array.isArray(workout.exercises)) return 0;
    return workout.exercises.reduce((sum, ex) => sum + workoutExerciseVolume(ex), 0);
  }

  function workoutSets(workout) {
    if (!workout || !Array.isArray(workout.exercises)) return 0;
    return workout.exercises.reduce((sum, ex) => sum + (ex.sets ? ex.sets.filter((s) => s.done !== false).length : 0), 0);
  }

  function workoutReps(workout) {
    if (!workout || !Array.isArray(workout.exercises)) return 0;
    return workout.exercises.reduce((sum, ex) => sum + (ex.sets || []).reduce((s, set) => s + (set.done === false ? 0 : Number(set.reps) || 0), 0), 0);
  }

  function workoutDurationSec(workout) {
    if (!workout) return 0;
    if (workout.cardio && workout.cardio.durationSec) return Number(workout.cardio.durationSec) || 0;
    return (Number(workout.durationMin) || 0) * 60;
  }

  function workoutDistanceKm(workout) {
    return workout && workout.cardio && workout.cardio.distanceKm ? Number(workout.cardio.distanceKm) || 0 : 0;
  }

  function workoutBestWeight(workout) {
    let best = null;
    (workout.exercises || []).forEach((ex) => {
      (ex.sets || []).forEach((set) => {
        if (set.weightKg && (!best || set.weightKg > best.weightKg)) {
          best = { weightKg: set.weightKg, reps: set.reps, exerciseName: ex.name, exerciseId: ex.exerciseId };
        }
      });
    });
    return best;
  }

  function strengthSessionCount(workout) {
    return workout.type === 'strength' && workout.exercises && workout.exercises.length ? 1 : 0;
  }

  function filterWorkouts(workouts, start, end, options) {
    const opts = options || {};
    return (workouts || []).filter((w) => {
      if (!w || !w.date) return false;
      if (start && w.date < start) return false;
      if (end && w.date > end) return false;
      if (opts.type && w.type !== opts.type) return false;
      if (opts.status && w.status !== opts.status) return false;
      if (opts.activityGroup && (!w.cardio || w.cardio.activityGroup !== opts.activityGroup)) return false;
      return true;
    });
  }

  function trainingSummary(workouts, range, status) {
    const list = filterWorkouts(workouts, range.start, range.end, status ? { status } : {});
    const done = list.filter((w) => w.status === 'done');
    const cardio = done.filter((w) => w.cardio);
    const strength = done.filter((w) => w.type === 'strength');
    return {
      sessions: done.length,
      planned: list.filter((w) => w.status === 'planned').length,
      strengthSessions: strength.length,
      cardioSessions: cardio.length,
      minutes: Math.round(done.reduce((s, w) => s + workoutDurationSec(w), 0) / 60),
      distanceKm: done.reduce((s, w) => s + workoutDistanceKm(w), 0),
      volumeKg: done.reduce((s, w) => s + workoutVolume(w), 0),
      sets: done.reduce((s, w) => s + workoutSets(w), 0),
      reps: done.reduce((s, w) => s + workoutReps(w), 0),
      workouts: list
    };
  }

  function activeDays(workouts, range) {
    return new Set(filterWorkouts(workouts, range.start, range.end, { status: 'done' }).map((w) => w.date)).size;
  }

  function workoutStreak(workouts) {
    const dates = new Set((workouts || []).filter((w) => w.status === 'done').map((w) => w.date));
    if (!dates.size) return { current: 0, best: 0 };
    const sorted = Array.from(dates).sort();
    let best = 1;
    let run = 1;
    for (let i = 1; i < sorted.length; i += 1) {
      if (diffDays(sorted[i - 1], sorted[i]) === 1) run += 1;
      else run = 1;
      if (run > best) best = run;
    }
    let current = 0;
    let cursor = todayISO();
    if (!dates.has(cursor)) cursor = addDays(cursor, -1);
    while (dates.has(cursor)) {
      current += 1;
      cursor = addDays(cursor, -1);
    }
    return { current, best };
  }

  function exerciseHistory(workouts, exerciseId) {
    const sessions = [];
    (workouts || []).forEach((w) => {
      if (w.status !== 'done' || !Array.isArray(w.exercises)) return;
      w.exercises.forEach((ex) => {
        if (ex.exerciseId !== exerciseId) return;
        const sets = (ex.sets || []).filter((s) => s.done !== false);
        if (!sets.length) return;
        const bestWeight = ex.type === 'bodyweight' ? null : sets.reduce((b, s) => Math.max(b, Number(s.weightKg) || 0), 0);
        const reps = sets.reduce((sum, s) => sum + (Number(s.reps) || 0), 0);
        sessions.push({
          workoutId: w.id,
          date: w.date,
          exerciseName: ex.name,
          type: ex.type,
          bestWeightKg: bestWeight || null,
          volumeKg: workoutExerciseVolume(ex),
          reps,
          sets: sets.length,
          bestSet: sets.slice().sort((a, b) => ((b.weightKg || 0) - (a.weightKg || 0)) || (b.reps - a.reps))[0],
          workoutTitle: w.title
        });
      });
    });
    return sessions.sort((a, b) => a.date.localeCompare(b.date));
  }

  function personalRecordForExercise(workouts, exerciseId) {
    const history = exerciseHistory(workouts, exerciseId);
    if (!history.length) return null;
    const weightedHistory = history.filter((s) => s.bestWeightKg != null && s.bestWeightKg > 0);
    const best = weightedHistory.length
      ? weightedHistory.reduce((b, s) => !b || s.bestWeightKg > b.bestWeightKg ? s : b, null)
      : null;
    const bestVolume = history.reduce((b, s) => !b || s.volumeKg > b.volumeKg ? s : b, null);
    const bestReps = history.reduce((b, s) => !b || s.reps > b.reps ? s : b, null);
    let estimated1RM = null;
    if (best && best.bestSet && best.bestSet.weightKg && best.bestSet.reps) {
      estimated1RM = weightEstimate1RM(best.bestSet.weightKg, best.bestSet.reps);
    }
    return { exerciseId, bestWeight: best, bestVolume, bestReps, estimated1RM, sessions: history.length, history };
  }

  function weightEstimate1RM(weightKg, reps) {
    if (!weightKg || !reps || reps > 12) return null;
    return round(weightKg * (1 + reps / 30), 1);
  }

  function cardioGroupHistory(workouts, group) {
    return (workouts || []).filter((w) => w.status === 'done' && w.cardio && (!group || w.cardio.activityGroup === group))
      .map((w) => ({
        id: w.id,
        date: w.date,
        title: w.title,
        activity: w.cardio.activity,
        group: w.cardio.activityGroup,
        distanceKm: w.cardio.distanceKm || 0,
        durationSec: w.cardio.durationSec || 0,
        paceSecPerKm: paceSecondsPerKm(w.cardio.distanceKm, w.cardio.durationSec),
        elevationM: w.cardio.elevationM || 0,
        calories: w.cardio.calories || 0,
        avgHr: w.cardio.avgHr || null
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function bestBy(list, selector, mode) {
    if (!list.length) return null;
    return list.reduce((best, item) => {
      const value = selector(item);
      if (value == null || !Number.isFinite(value)) return best;
      if (!best) return item;
      const bestValue = selector(best);
      if (mode === 'min' ? value < bestValue : value > bestValue) return item;
      return best;
    }, null);
  }

  function bestPeriodCardio(workouts, group, periodUnit, weekStartsOn) {
    const map = new Map();
    (workouts || []).forEach((w) => {
      if (w.status !== 'done' || !w.cardio) return;
      if (group && group !== 'all' && w.cardio.activityGroup !== group) return;
      const range = periodRange(periodUnit, w.date, weekStartsOn);
      const key = range.start;
      if (!map.has(key)) map.set(key, { key, range, distanceKm: 0, durationSec: 0, sessions: 0 });
      const bucket = map.get(key);
      bucket.distanceKm += w.cardio.distanceKm || 0;
      bucket.durationSec += w.cardio.durationSec || 0;
      bucket.sessions += 1;
    });
    const list = Array.from(map.values());
    const bestDistance = bestBy(list, (b) => b.distanceKm);
    return { bestDistance, list: list.sort((a, b) => a.key.localeCompare(b.key)) };
  }

  function cardioRecords(workouts, weekStartsOn) {
    const groups = Array.from(new Set((workouts || []).filter((w) => w.cardio).map((w) => w.cardio.activityGroup)));
    const result = groups.map((group) => {
      const list = cardioGroupHistory(workouts, group);
      const withDistance = list.filter((x) => x.distanceKm >= (group === 'Natación' ? 0.2 : 1));
      return {
        group,
        sessions: list.length,
        totalDistanceKm: list.reduce((s, x) => s + x.distanceKm, 0),
        longest: bestBy(list, (x) => x.distanceKm),
        fastestPace: bestBy(withDistance, (x) => x.paceSecPerKm, 'min'),
        longestDuration: bestBy(list, (x) => x.durationSec),
        fastestSpeed: bestBy(list, (x) => speedKmh(x.distanceKm, x.durationSec)),
        bestDay: bestPeriodCardio(workouts, group, 'day', weekStartsOn).bestDistance,
        bestWeek: bestPeriodCardio(workouts, group, 'week', weekStartsOn).bestDistance,
        bestMonth: bestPeriodCardio(workouts, group, 'month', weekStartsOn).bestDistance
      };
    });
    return result;
  }

  function personalRecords(workouts) {
    const exerciseMap = new Map();
    (workouts || []).forEach((w) => {
      if (!w.exercises) return;
      w.exercises.forEach((ex) => {
        if (!ex.exerciseId) return;
        if (!exerciseMap.has(ex.exerciseId)) exerciseMap.set(ex.exerciseId, ex.name);
      });
    });
    const strength = Array.from(exerciseMap.entries())
      .map(([id, name]) => ({ ...personalRecordForExercise(workouts, id), name }))
      .filter((r) => r && r.sessions > 0)
      .sort((a, b) => (b.bestWeight?.bestWeightKg || 0) - (a.bestWeight?.bestWeightKg || 0));
    const done = (workouts || []).filter((w) => w.status === 'done');
    const byDay = new Map();
    done.forEach((w) => {
      const bucket = byDay.get(w.date) || { date: w.date, sessions: 0, volumeKg: 0, distanceKm: 0 };
      bucket.sessions += 1;
      bucket.volumeKg += workoutVolume(w);
      bucket.distanceKm += workoutDistanceKm(w);
      byDay.set(w.date, bucket);
    });
    const days = Array.from(byDay.values());
    const bestWorkoutDay = bestBy(days, (d) => d.sessions);
    const bestVolumeDay = bestBy(days, (d) => d.volumeKg);
    const bestDistanceDay = bestBy(days, (d) => d.distanceKm);
    return {
      strength,
      bestWorkoutDay,
      bestVolumeDay,
      bestDistanceDay,
      totalSessions: done.length,
      totalVolumeKg: done.reduce((s, w) => s + workoutVolume(w), 0),
      totalDistanceKm: done.reduce((s, w) => s + workoutDistanceKm(w), 0),
      totalMinutes: Math.round(done.reduce((s, w) => s + workoutDurationSec(w), 0) / 60)
    };
  }

  function exerciseProgress(workouts, exerciseId, limit) {
    const history = exerciseHistory(workouts, exerciseId);
    return limit ? history.slice(-limit) : history;
  }

  function exerciseListWithStats(state) {
    return (state.exercises || []).filter((e) => !e.archived).map((ex) => {
      const record = personalRecordForExercise(state.workouts, ex.id);
      const last = record ? record.history[record.history.length - 1] : null;
      return { ...ex, record, last, sessions: record ? record.sessions : 0 };
    });
  }

  function trainingGoalProgress(goal, state, anchor, weekStartsOn) {
    if (!goal) return null;
    const wso = weekStartsOn == null ? 1 : weekStartsOn;
    const today = anchor || todayISO();
    const range = periodRange(goal.period, today, wso);
    const done = filterWorkouts(state.workouts, range.start, range.end, { status: 'done' });
    let current = 0;
    let unit = '';
    if (goal.kind === 'distance') {
      current = done.reduce((sum, w) => {
        if (!w.cardio) return sum;
        if (goal.activityGroup && goal.activityGroup !== 'all' && w.cardio.activityGroup !== goal.activityGroup) return sum;
        return sum + (w.cardio.distanceKm || 0);
      }, 0);
      unit = 'distance';
    } else if (goal.kind === 'duration') {
      current = done.reduce((sum, w) => {
        if (!w.cardio) return sum;
        if (goal.activityGroup && goal.activityGroup !== 'all' && w.cardio.activityGroup !== goal.activityGroup) return sum;
        return sum + (w.cardio.durationSec || 0) / 60;
      }, 0);
      unit = 'minutes';
    } else if (goal.kind === 'exercise_weight') {
      let best = 0;
      done.forEach((w) => (w.exercises || []).forEach((ex) => {
        if (ex.exerciseId !== goal.exerciseId) return;
        (ex.sets || []).forEach((set) => { if (set.weightKg && set.weightKg > best) best = set.weightKg; });
      }));
      current = best;
      unit = 'weight';
    } else {
      current = done.length;
      unit = 'sessions';
    }
    const progress = goal.target > 0 ? current / goal.target : 0;
    const daysLeft = Math.max(0, (diffDays(today, range.end) || 0));
    let remaining = Math.max(0, goal.target - current);
    const paceNeeded = remaining > 0 && daysLeft > 0 ? (remaining / daysLeft) * 7 : 0;
    return {
      goal,
      unit,
      current,
      target: goal.target,
      remaining,
      progress,
      percentage: clamp(progress, 0, 1),
      range,
      daysLeft,
      paceNeeded,
      reached: current >= goal.target,
      label: periodLabel(goal.period, today)
    };
  }

  function trainingGoalDisplay(goalProgress, state, distanceUnit, weightUnit) {
    if (!goalProgress) return { current: '—', target: '—' };
    const g = goalProgress.goal;
    if (g.kind === 'distance') {
      return {
        current: formatDistance(goalProgress.current, g.displayUnit || distanceUnit || 'km'),
        target: formatDistance(goalProgress.target, g.displayUnit || distanceUnit || 'km')
      };
    }
    if (g.kind === 'duration') {
      return {
        current: formatDuration(goalProgress.current * 60, false),
        target: formatDuration(goalProgress.target * 60, false)
      };
    }
    if (g.kind === 'exercise_weight') {
      return {
        current: formatWeight(goalProgress.current, g.displayUnit || weightUnit || 'kg'),
        target: formatWeight(goalProgress.target, g.displayUnit || weightUnit || 'kg')
      };
    }
    return { current: fmtNumber(goalProgress.current, 0), target: fmtNumber(goalProgress.target, 0) + ' sesiones' };
  }

  function weeklyGoalSummary(goals, state) {
    return (goals || []).filter((g) => !g.archived).map((g) => trainingGoalProgress(g, state, todayISO(), state.settings.weekStartsOn))
      .filter(Boolean);
  }

  /* ------------------------------------------------------------------ *
   * Análisis de PDFs de báscula
   * ------------------------------------------------------------------ */

  function normalizeScaleText(text) {
    return String(text || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  function extractScaleDate(text) {
    const t = normalizeScaleText(text);
    const candidates = [];
    const patterns = [
      /(?:fecha|date|medici[oó]n|measurement|registrado)[^\d]{0,18}(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/i,
      /(?:fecha|date|medici[oó]n|measurement|registrado)[^\d]{0,18}(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})/i,
      /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/,
      /\b(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})\b/,
      /\b(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic|jan|apr|aug|dec)[a-z]*\.?\s+(\d{4})\b/i,
      /\b(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic|jan|apr|aug|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/i
    ];
    const months = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, oct: 10, nov: 11, dic: 12, jan: 1, apr: 4, aug: 8, dec: 12 };
    for (let i = 0; i < patterns.length; i += 1) {
      const m = t.match(patterns[i]);
      if (!m) continue;
      let y; let mo; let d;
      if (i <= 1) {
        if (i === 0) { d = Number(m[1]); mo = Number(m[2]); y = Number(m[3]); }
        else { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
      } else if (i <= 3) {
        if (i === 2) { d = Number(m[1]); mo = Number(m[2]); y = Number(m[3]); }
        else { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
      } else if (i === 4) {
        d = Number(m[1]); mo = months[m[2].toLowerCase().slice(0, 3)]; y = Number(m[3]);
      } else {
        mo = months[m[1].toLowerCase().slice(0, 3)]; d = Number(m[2]); y = Number(m[3]);
      }
      if (!mo) continue;
      if (y < 100) y += 2000;
      if (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        const iso = y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        if (parseISODate(iso)) candidates.push(iso);
      }
    }
    return candidates[0] || null;
  }

  function firstScaleNumber(text, patterns, min, max) {
    for (let i = 0; i < patterns.length; i += 1) {
      const regex = new RegExp(patterns[i], 'ig');
      let m;
      while ((m = regex.exec(text))) {
        const raw = m[1] || m[2];
        const n = toNumber(raw);
        if (n == null) continue;
        let value = n;
        const unit = (m[2] || m[3] || '').toLowerCase();
        if (unit === 'lb' || unit === 'lbs' || unit === 'pounds') value = lbToKg(n);
        if (value >= min && value <= max) return value;
      }
    }
    return null;
  }

  function parseScaleText(text) {
    const raw = normalizeScaleText(text);
    if (!raw) return { ok: false, error: 'El PDF no contiene texto legible.' };
    const result = {
      ok: true,
      date: extractScaleDate(raw),
      weightKg: null,
      bodyFatPct: null,
      muscleMassKg: null,
      waterPct: null,
      visceralFat: null,
      boneMassKg: null,
      bmrKcal: null,
      bmi: null,
      matches: 0,
      text: raw.slice(0, 3000)
    };
    const weight = firstScaleNumber(raw, [
      '(?:^|\\n)\\s*(?:peso(?:\\s+corporal)?|weight|body\\s*weight|peso\\s+actual|poids)\\b(?!\\s*(?:ideal|objetivo|m[aá]ximo|max|m[ií]nimo|muscular))[^\\d\\n]{0,30}(\\d+(?:[.,]\\d+)?)\\s*(kg|kgs|kilogramos?|lb|lbs|pounds?)?',
      '(?:peso(?:\\s+corporal)?|weight|body\\s*weight)\\s*[:=]\\s*(\\d+(?:[.,]\\d+)?)\\s*(kg|kgs|lb|lbs)?'
    ], 20, 400);
    if (weight != null) result.weightKg = round(weight, 2);
    result.bodyFatPct = firstScaleNumber(raw, [
      '(?:grasa\\s+corporal|body\\s*fat(?:\\s+percentage|\\s*%)?|porcentaje\\s+de\\s+grasa|%\\s*grasa|%\\s*fat|masa\\s+grasa)\\s*[:=\\-]?\\s*(\\d+(?:[.,]\\d+)?)\\s*%?'
    ], 2, 70);
    result.muscleMassKg = firstScaleNumber(raw, [
      '(?:masa\\s+muscular|m[uú]sculo|muscle\\s+mass|skeletal\\s+muscle)\\s*[:=\\-]?\\s*(\\d+(?:[.,]\\d+)?)\\s*(kg|lb|lbs)?'
    ], 3, 150);
    result.waterPct = firstScaleNumber(raw, [
      '(?:agua\\s+corporal|agua|body\\s+water|total\\s+body\\s+water|hidrataci[oó]n)\\s*[:=\\-]?\\s*(\\d+(?:[.,]\\d+)?)\\s*%?'
    ], 10, 90);
    result.visceralFat = firstScaleNumber(raw, [
      '(?:grasa\\s+visceral|visceral\\s+fat|nivel\\s+de\\s+grasa\\s+visceral)\\s*[:=\\-]?\\s*(\\d+(?:[.,]\\d+)?)'
    ], 1, 60);
    result.boneMassKg = firstScaleNumber(raw, [
      '(?:masa\\s+[oó]sea|bone\\s+mass|peso\\s+[oó]seo)\\s*[:=\\-]?\\s*(\\d+(?:[.,]\\d+)?)\\s*(kg|lb|lbs)?'
    ], 0.3, 15);
    result.bmrKcal = firstScaleNumber(raw, [
      '(?:tmb|bmr|metabolismo\\s+basal|basal\\s+metabolic\\s+rate|calor[ií]as\\s+en\\s+reposo)\\s*[:=\\-]?\\s*(\\d{3,5})\\s*(?:kcal|cal)?'
    ], 400, 6000);
    result.bmi = firstScaleNumber(raw, [
      '(?:imc|bmi|[ií]ndice\\s+de\\s+masa\\s+corporal|body\\s+mass\\s+index)\\s*[:=\\-]?\\s*(\\d+(?:[.,]\\d+)?)'
    ], 8, 80);
    if (result.weightKg != null && result.muscleMassKg != null && result.muscleMassKg > result.weightKg) {
      result.muscleMassKg = null;
    }
    result.matches = ['weightKg', 'bodyFatPct', 'muscleMassKg', 'waterPct', 'visceralFat', 'boneMassKg', 'bmrKcal', 'bmi']
      .filter((key) => result[key] != null).length;
    if (!result.matches) {
      return {
        ok: false,
        error: 'He podido leer el PDF, pero no he reconocido datos de composición corporal.',
        text: result.text
      };
    }
    return result;
  }

  function measurementFromScale(parsed, extra) {
    const ex = extra || {};
    const measurement = {
      id: uid('m'),
      date: parsed.date || ex.date || todayISO(),
      weightKg: parsed.weightKg || null,
      bodyFatPct: parsed.bodyFatPct || null,
      muscleMassKg: parsed.muscleMassKg || null,
      waterPct: parsed.waterPct || null,
      visceralFat: parsed.visceralFat || null,
      boneMassKg: parsed.boneMassKg || null,
      bmrKcal: parsed.bmrKcal || null,
      bmi: parsed.bmi || null,
      waistCm: ex.waistCm || null,
      note: ex.note || 'Importado desde PDF de báscula',
      source: 'scale',
      createdAt: new Date().toISOString()
    };
    return measurement;
  }

  /* ------------------------------------------------------------------ *
   * Importación de Strava (CSV / GPX / JSON)
   * ------------------------------------------------------------------ */

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    const src = String(text || '').replace(/^\uFEFF/, '');
    for (let i = 0; i < src.length; i += 1) {
      const c = src[i];
      if (quoted) {
        if (c === '"' && src[i + 1] === '"') { field += '"'; i += 1; }
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ',' || c === ';') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); if (row.some((v) => v.trim() !== '')) rows.push(row); row = []; field = ''; }
      else if (c === '\r') { /* ignorar */ }
      else field += c;
    }
    if (field !== '' || row.length) { row.push(field); if (row.some((v) => v.trim() !== '')) rows.push(row); }
    return rows;
  }

  function findHeaderValue(headers, names) {
    for (const name of names) {
      const idx = headers.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
      if (idx !== -1) return idx;
    }
    for (const name of names) {
      const idx = headers.findIndex((h) => h.trim().toLowerCase().includes(name.toLowerCase()));
      if (idx !== -1) return idx;
    }
    return -1;
  }

  function parseStravaDate(value) {
    if (!value) return null;
    const direct = toISO(value);
    if (direct) return direct;
    const m = String(value).match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
    if (m) {
      const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
      const iso = y + '-' + String(Number(m[2])).padStart(2, '0') + '-' + String(Number(m[1])).padStart(2, '0');
      if (parseISODate(iso)) return iso;
    }
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return toISO(parsed);
    return null;
  }

  function parseStravaDuration(value) {
    if (value == null || value === '') return null;
    const s = String(value).trim();
    // El export oficial de Strava (activities.csv) expresa los tiempos en segundos.
    if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
    const parsed = parseDuration(s);
    return parsed;
  }

  function activityFromStravaType(type) {
    const t = String(type || '').toLowerCase();
    if (/run|correr|carrera/i.test(t)) return { activity: 'Correr al aire libre', group: 'Correr' };
    if (/walk|camin/i.test(t)) return { activity: 'Caminar', group: 'Caminar' };
    if (/ride|bike|bici|ciclismo|cycling/i.test(t)) return { activity: 'Ciclismo', group: 'Bici' };
    if (/swim|nataci/i.test(t)) return { activity: 'Natación', group: 'Natación' };
    if (/row|remo/i.test(t)) return { activity: 'Remo', group: 'Remo' };
    return { activity: 'Otro cardio', group: 'Otro' };
  }

  function inferStravaDistance(value, header) {
    const raw = toNumber(value);
    if (raw == null) return null;
    const lower = String(header || '').toLowerCase();
    if (/km|kil[oó]metro/.test(lower)) return raw;
    if (/mi|mile|milla/.test(lower)) return miToKm(raw);
    if (/meter|metros|\bm\b/.test(lower)) return raw / 1000;
    return raw > 300 ? raw / 1000 : raw;
  }

  function parseStravaCsv(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) return { ok: false, error: 'El CSV no tiene filas de actividades.' };
    const headers = rows[0];
    const dateIdx = findHeaderValue(headers, ['Activity Date', 'Fecha de actividad', 'date', 'fecha']);
    const nameIdx = findHeaderValue(headers, ['Activity Name', 'Nombre de actividad', 'name', 'nombre']);
    const typeIdx = findHeaderValue(headers, ['Activity Type', 'Tipo de actividad', 'type', 'tipo']);
    const distanceIdx = findHeaderValue(headers, ['Distance', 'Distancia']);
    const durationIdx = findHeaderValue(headers, ['Elapsed Time', 'Moving Time', 'Tiempo transcurrido', 'Tiempo', 'Duration']);
    const hrIdx = findHeaderValue(headers, ['Average Heart Rate', 'Avg HR', 'Frecuencia cardíaca media']);
    const elevationIdx = findHeaderValue(headers, ['Elevation Gain', 'Desnivel positivo', 'Elevation']);
    if (dateIdx === -1 || distanceIdx === -1) return { ok: false, error: 'No encuentro las columnas de fecha y distancia. Prueba con el CSV completo de Strava.' };
    const drafts = [];
    for (let r = 1; r < rows.length; r += 1) {
      const row = rows[r];
      if (!row[dateIdx]) continue;
      const date = parseStravaDate(row[dateIdx]);
      if (!date) continue;
      const type = activityFromStravaType(typeIdx >= 0 ? row[typeIdx] : '');
      const distanceKm = inferStravaDistance(row[distanceIdx], headers[distanceIdx]);
      const durationSec = durationIdx >= 0 ? parseStravaDuration(row[durationIdx]) : null;
      if (!distanceKm && !durationSec) continue;
      drafts.push({
        id: uid('imp'),
        source: 'strava',
        date,
        title: (nameIdx >= 0 && row[nameIdx]) || (type.group + ' importado'),
        activity: type.activity,
        activityGroup: type.group,
        distanceKm: distanceKm || 0,
        durationSec: durationSec || 0,
        avgHr: hrIdx >= 0 ? toNumber(row[hrIdx]) : null,
        elevationM: elevationIdx >= 0 ? toNumber(row[elevationIdx]) : null,
        distanceUnit: 'km',
        rawType: typeIdx >= 0 ? row[typeIdx] : ''
      });
    }
    return { ok: drafts.length > 0, drafts, count: drafts.length, error: drafts.length ? null : 'No he encontrado actividades válidas en el CSV.' };
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toRad = (x) => (x * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function parseGpx(text) {
    const raw = String(text || '');
    if (!raw.includes('<gpx') && !raw.includes(':gpx')) return { ok: false, error: 'El archivo no parece un GPX válido.' };
    const tracks = [];
    const trkMatches = raw.match(/<trk[\s\S]*?<\/trk>/gi) || [];
    const segments = trkMatches.length ? trkMatches : [raw];
    segments.forEach((trk) => {
      const nameMatch = trk.match(/<name>([^<]+)<\/name>/i);
      const pts = [];
      const pointRegex = /<trkpt[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*>([\s\S]*?)<\/trkpt>/gi;
      let m;
      while ((m = pointRegex.exec(trk))) {
        const timeMatch = m[3].match(/<time>([^<]+)<\/time>/i);
        const eleMatch = m[3].match(/<ele>([^<]+)<\/ele>/i);
        pts.push({
          lat: Number(m[1]),
          lon: Number(m[2]),
          time: timeMatch ? new Date(timeMatch[1]) : null,
          ele: eleMatch ? Number(eleMatch[1]) : null
        });
      }
      if (pts.length < 2) return;
      let distance = 0;
      let elevation = 0;
      for (let i = 1; i < pts.length; i += 1) {
        distance += haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
        if (pts[i].ele != null && pts[i - 1].ele != null && pts[i].ele > pts[i - 1].ele) elevation += pts[i].ele - pts[i - 1].ele;
      }
      const dated = pts.filter((p) => p.time && !Number.isNaN(p.time.getTime()));
      const start = dated.length ? dated[0].time : null;
      const end = dated.length ? dated[dated.length - 1].time : null;
      const durationSec = start && end ? Math.round((end - start) / 1000) : 0;
      tracks.push({
        id: uid('imp'),
        source: 'strava',
        date: start ? todayISO(start) : todayISO(),
        title: nameMatch ? nameMatch[1] : 'Ruta importada',
        activity: 'Correr al aire libre',
        activityGroup: 'Correr',
        distanceKm: round(distance, 3),
        durationSec,
        elevationM: Math.round(elevation),
        avgHr: null,
        distanceUnit: 'km'
      });
    });
    if (!tracks.length) return { ok: false, error: 'El GPX no contiene una ruta con al menos dos puntos.' };
    return { ok: true, drafts: tracks, count: tracks.length };
  }

  function parseStravaJson(text) {
    let data;
    try { data = JSON.parse(text); } catch (_) { return { ok: false, error: 'El JSON no es válido.' }; }
    const list = Array.isArray(data) ? data : (data.activities || data.data || []);
    if (!Array.isArray(list) || !list.length) return { ok: false, error: 'El JSON no contiene una lista de actividades.' };
    const drafts = [];
    list.forEach((a) => {
      if (!a) return;
      const date = parseStravaDate(a.start_date_local || a.start_date || a.date);
      if (!date) return;
      const type = activityFromStravaType(a.type || a.sport_type || a.activity_type || '');
      const distanceKm = a.distanceKm != null ? Number(a.distanceKm) : a.distance != null ? Number(a.distance) / 1000 : null;
      const durationSec = a.durationSec != null ? Number(a.durationSec) : a.elapsed_time != null ? Number(a.elapsed_time) : null;
      if (distanceKm == null && durationSec == null) return;
      drafts.push({
        id: uid('imp'),
        source: 'strava',
        date,
        title: a.name || (type.group + ' importado'),
        activity: type.activity,
        activityGroup: type.group,
        distanceKm: distanceKm || 0,
        durationSec: durationSec || 0,
        elevationM: a.total_elevation_gain || null,
        avgHr: a.average_heartrate || a.avgHr || null,
        distanceUnit: 'km'
      });
    });
    return { ok: drafts.length > 0, drafts, count: drafts.length, error: drafts.length ? null : 'No se encontraron actividades compatibles.' };
  }

  function stravaDraftToWorkout(draft) {
    return normalizeWorkout({
      id: uid('w'),
      date: draft.date,
      title: draft.title || defaultWorkoutTitle(draft.date),
      type: 'cardio',
      status: 'done',
      notes: 'Importado desde Strava',
      cardio: {
        activity: draft.activity || 'Correr al aire libre',
        activityGroup: draft.activityGroup || groupForActivity(draft.activity),
        distanceKm: draft.distanceKm || 0,
        distanceUnit: 'km',
        durationSec: draft.durationSec || null,
        elevationM: draft.elevationM || null,
        avgHr: draft.avgHr || null,
        source: 'strava'
      },
      createdAt: new Date().toISOString()
    });
  }

  /* ------------------------------------------------------------------ *
   * Datos de ejemplo
   * ------------------------------------------------------------------ */

  function demoState() {
    const state = createDefaultState();
    const today = todayISO();
    state.profile = {
      ...state.profile,
      name: 'Enrique',
      birthDate: '1996-04-18',
      sex: 'hombre',
      heightCm: 178,
      activityLevel: 'moderado',
      notes: 'Objetivo: recomposición corporal y correr 10 km sin parar.'
    };
    state.meta.onboarded = true;
    state.settings = { ...state.settings, weightUnit: 'kg', distanceUnit: 'km' };
    const startWeight = 86.4;
    const points = 18;
    for (let i = 0; i < points; i += 1) {
      const daysAgo = (points - 1 - i) * 7;
      const factor = i / (points - 1);
      const weight = startWeight - factor * 6.4 + (i % 3 === 0 ? 0.25 : i % 4 === 0 ? -0.2 : 0);
      const fat = 26.2 - factor * 4.4 + (i % 3 === 0 ? 0.15 : -0.05);
      const muscle = 34.8 + factor * 1.8 + (i % 4 === 0 ? 0.1 : 0);
      state.measurements.push({
        id: uid('m'),
        date: addDays(today, -daysAgo),
        weightKg: round(weight, 1),
        bodyFatPct: round(fat, 1),
        muscleMassKg: round(muscle, 1),
        waterPct: round(55.5 + factor * 1.2, 1),
        visceralFat: Math.max(5, Math.round(10 - factor * 3)),
        boneMassKg: 3.3,
        bmrKcal: Math.round(1780 + factor * 40),
        bmi: round(weight / (1.78 * 1.78), 1),
        waistCm: round(94 - factor * 6, 1),
        note: i === points - 1 ? 'Medición semanal en ayunas.' : '',
        source: i % 4 === 0 ? 'manual' : 'scale',
        createdAt: new Date().toISOString()
      });
    }
    state.bodyGoal = {
      metric: 'weight',
      startValue: startWeight,
      targetValue: 78,
      startDate: addDays(today, -119),
      targetDate: addDays(today, 30),
      createdAt: new Date().toISOString()
    };
    state.goals = [
      { id: uid('g'), title: 'Correr 25 km a la semana', kind: 'distance', activityGroup: 'Correr', target: 25, displayUnit: 'km', period: 'week', createdAt: new Date().toISOString() },
      { id: uid('g'), title: 'Entrenar 4 días a la semana', kind: 'sessions', target: 4, period: 'week', createdAt: new Date().toISOString() },
      { id: uid('g'), title: 'Press banca · 100 kg', kind: 'exercise_weight', exerciseId: 'ex-bench', target: 100, displayUnit: 'kg', period: 'month', createdAt: new Date().toISOString() }
    ];
    const benchSets = [[70, 8], [75, 6], [80, 5]];
    for (let week = 7; week >= 0; week -= 1) {
      const base = addDays(today, -week * 7);
      state.workouts.push(normalizeWorkout({
        id: uid('w'),
        date: addDays(base, -1),
        title: defaultWorkoutTitle(addDays(base, -1)),
        type: 'strength',
        status: 'done',
        durationMin: 62,
        notes: week === 0 ? 'Buenas sensaciones, subimos carga.' : '',
        exercises: [
          {
            exerciseId: 'ex-bench', name: 'Press banca', type: 'weighted', muscle: 'Pecho', equipment: 'Barra',
            sets: benchSets.map(([w, r], idx) => ({ weightKg: w + (7 - week) * 2.5, reps: r, rpe: 7 + idx * 0.5 }))
          },
          {
            exerciseId: 'ex-squat', name: 'Sentadilla', type: 'weighted', muscle: 'Pierna', equipment: 'Barra',
            sets: [[90, 8], [100, 6], [105, 5]].map(([w, r]) => ({ weightKg: w + (7 - week) * 2.5, reps: r }))
          },
          {
            exerciseId: 'ex-pushup', name: 'Flexiones', type: 'bodyweight', muscle: 'Pecho', equipment: 'Peso corporal',
            sets: [[0, 18], [0, 15], [0, 12]].map(([w, r]) => ({ weightKg: null, reps: r + (7 - week) }))
          }
        ]
      }));
      state.workouts.push(normalizeWorkout({
        id: uid('w'),
        date: addDays(base, -3),
        title: 'Rodaje ' + formatDateShort(addDays(base, -3)),
        type: 'cardio',
        status: week > 0 ? 'done' : 'planned',
        notes: 'Zona 2',
        cardio: {
          activity: week % 2 === 0 ? 'Correr al aire libre' : 'Correr en cinta',
          activityGroup: 'Correr',
          distanceKm: round(6 + (7 - week) * 0.55 + (week === 3 ? 2 : 0), 2),
          durationSec: Math.round((36 - (7 - week) * 0.7) * 60),
          distanceUnit: 'km',
          elevationM: week % 2 === 0 ? 70 : 0,
          avgHr: 148,
          calories: 430
        }
      }));
    }
    state.workouts.push(normalizeWorkout({
      id: uid('w'),
      date: today,
      title: 'Entrenamiento ' + formatDateShort(today),
      type: 'strength',
      status: 'planned',
      durationMin: null,
      notes: 'Torso: press banca y remo.',
      exercises: [
        { exerciseId: 'ex-bench', name: 'Press banca', type: 'weighted', muscle: 'Pecho', equipment: 'Barra', sets: [{ weightKg: 82.5, reps: 8, rpe: 7 }, { weightKg: 85, reps: 6, rpe: 8 }] }
      ]
    }));
    state.workouts.sort((a, b) => a.date.localeCompare(b.date));
    return state;
  }

  function buildBackup(state, photos) {
    return {
      app: APP_NAME,
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      state,
      photos: (photos || []).map((p) => ({
        id: p.id,
        dataUrl: p.dataUrl,
        thumbUrl: p.thumbUrl || null,
        mime: p.mime || 'image/jpeg'
      }))
    };
  }

  function validateBackup(data) {
    if (!data || typeof data !== 'object') return { ok: false, error: 'El archivo no contiene datos válidos.' };
    if (data.app && data.app !== APP_NAME) return { ok: false, error: 'La copia pertenece a otra aplicación.' };
    const candidate = data.state || data;
    if (!candidate || typeof candidate !== 'object' || (!candidate.profile && !candidate.measurements && !candidate.workouts)) {
      return { ok: false, error: 'No encuentro un perfil de SkibidiFitness en esta copia.' };
    }
    return { ok: true, state: sanitizeState(candidate), photos: Array.isArray(data.photos) ? data.photos : [] };
  }

  /* ------------------------------------------------------------------ *
   * Exportación
   * ------------------------------------------------------------------ */

  return {
    APP_NAME,
    APP_VERSION,
    DAY_MS,
    MUSCLE_GROUPS,
    EQUIPMENT,
    METRICS,
    BODY_GOAL_METRICS,
    ACTIVITY_PRESETS,
    CARDIO_GROUPS,
    DEFAULT_EXERCISES,
    uid,
    clamp,
    round,
    toNumber,
    fmtNumber,
    parseISODate,
    toISO,
    todayISO,
    nowISO,
    addDays,
    addMonths,
    diffDays,
    startOfWeek,
    startOfMonth,
    endOfMonth,
    startOfYear,
    endOfYear,
    periodRange,
    periodLabel,
    shiftPeriod,
    formatDate,
    formatDateShort,
    formatMonthYear,
    formatDateTime,
    weekdayShort,
    isoWeekNumber,
    kgToLb,
    lbToKg,
    kgToUnit,
    unitToKg,
    cmToIn,
    inToCm,
    cmToUnit,
    unitToCm,
    kmToMi,
    miToKm,
    mToKm,
    kmToM,
    distanceToKm,
    kmToUnit,
    mToDistanceUnit,
    distanceUnitToM,
    elevationToUnit,
    weightUnitLabel,
    distanceUnitLabel,
    lengthUnitLabel,
    formatWeight,
    formatDistance,
    formatLength,
    formatSpeed,
    formatDuration,
    parseDuration,
    paceSecondsPerKm,
    formatPace,
    speedKmh,
    createDefaultState,
    sanitizeState,
    normalizeWorkout,
    defaultWorkoutTitle,
    groupForActivity,
    metricInfo,
    sortedMeasurements,
    latestMeasurement,
    previousMeasurement,
    measurementValue,
    calculateBMI,
    bmiCategory,
    formatMetric,
    bodyGoalProgress,
    bodyGoalSuggestion,
    analyzeMeasurement,
    bodyTimeline,
    measurementDelta,
    workoutExerciseVolume,
    workoutVolume,
    workoutSets,
    workoutReps,
    workoutDurationSec,
    workoutDistanceKm,
    workoutBestWeight,
    filterWorkouts,
    trainingSummary,
    activeDays,
    workoutStreak,
    exerciseHistory,
    personalRecordForExercise,
    weightEstimate1RM,
    cardioGroupHistory,
    cardioRecords,
    personalRecords,
    exerciseProgress,
    exerciseListWithStats,
    trainingGoalProgress,
    trainingGoalDisplay,
    weeklyGoalSummary,
    parseScaleText,
    measurementFromScale,
    parseCsv,
    parseStravaCsv,
    parseGpx,
    parseStravaJson,
    stravaDraftToWorkout,
    demoState,
    buildBackup,
    validateBackup
  };
});
