'use strict';

const crypto = require('crypto');

function escapeHtml (value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function displayAlertV1 (msg, type) {
  return `<div class="alert alert-${type} alert-dismissible fade show" role="alert">\n` +
    `          ${msg}\n` +
    `          <button type="button" class="close" data-dismiss="alert" aria-label="Close">\n` +
    `            <span aria-hidden="true">&times;</span>\n` +
    `          </button>\n` +
    `        </div>`;
}

function dateToday (plusDays = 0) {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + Number(plusDays || 0));
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function localDateFromIso (isoTimestamp) {
  if (!isoTimestamp) return '';
  if (typeof isoTimestamp === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoTimestamp)) {
    return isoTimestamp;
  }
  const d = isoTimestamp instanceof Date ? isoTimestamp : new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isValidEmail (email) {
  if (typeof email !== 'string' || email.length === 0 || Buffer.byteLength(email, 'utf8') > 120) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function passwordError (password) {
  if (typeof password !== 'string') {
    return 'Password is required.';
  }
  if (password.includes('\0')) {
    return 'Passwords cannot contain a null character.';
  }
  const charLen = [...password].length;
  const byteLen = Buffer.byteLength(password, 'utf8');
  if (charLen < 8 || byteLen > 72) {
    return 'Use at least 8 characters and no more than 72 UTF-8 bytes for your password.';
  }
  return null;
}

function parseIsoDate (str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return null;
  }
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

function diffDays (startStr, endStr) {
  const s = parseIsoDate(startStr);
  const e = parseIsoDate(endStr);
  if (!s || !e) return 0;
  return Math.round((e.getTime() - s.getTime()) / 86400000);
}

function formatTime12h (isoTimestamp) {
  if (!isoTimestamp) return '—';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '—';
  let hours = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${String(hours).padStart(2, '0')}:${mins} ${ampm}`;
}

function formatRoomTypeLabel (roomType) {
  const lower = String(roomType || '').trim().toLowerCase();
  if (lower === 'deluxe') return 'Deluxe';
  if (lower === 'double') return 'Double';
  if (lower === 'single') return 'Single';
  return String(roomType || '');
}

function effectiveStatus (status, start, end) {
  const upper = String(status || '').toUpperCase().trim();
  const today = dateToday(0);
  if (upper === 'CHECKED_IN' || upper === 'CHECKED IN') {
    return 'CHECKED IN';
  }
  if (upper === 'CHECKED_OUT' || upper === 'CHECKED OUT') {
    return 'CHECKED OUT';
  }
  if (upper === 'PENDING' && end && today > end) {
    return 'EXPIRED';
  }
  return upper;
}

function round2 (num) {
  return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
}

function calculateBookingAmounts ({ type, rate, nights, settings }) {
  const baseAmount = round2(Number(rate) * Number(nights));
  const isDeluxe = String(type || '').toLowerCase() === 'deluxe';
  const discountPct = isDeluxe ? Number(settings?.deluxeDiscountPct ?? 10) : 0;
  const taxPct = Number(settings?.taxPct ?? 13);
  const discountAmount = round2(baseAmount * (discountPct / 100));
  const taxableAmount = round2(baseAmount - discountAmount);
  const taxAmount = round2(taxableAmount * (taxPct / 100));
  const totalPrice = round2(taxableAmount + taxAmount);
  return {
    baseAmount,
    discountPct,
    discountAmount,
    taxPct,
    taxAmount,
    totalPrice
  };
}

function toCsvCell (value) {
  let str = String(value ?? '');
  // Prevent CSV formula injection in spreadsheet apps
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function randomToken () {
  return crypto.randomBytes(32).toString('hex');
}

function safeTimingEqual (a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function truncateUtf8Bytes (value, maxBytes) {
  const str = String(value ?? '');
  const limit = Number(maxBytes);
  if (!Number.isFinite(limit) || limit <= 0) return '';
  if (Buffer.byteLength(str, 'utf8') <= limit) return str;
  let result = '';
  let usedBytes = 0;
  for (const ch of str) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (usedBytes + chBytes > limit) break;
    result += ch;
    usedBytes += chBytes;
  }
  return result;
}

module.exports = {
  escapeHtml,
  displayAlertV1,
  dateToday,
  localDateFromIso,
  isValidEmail,
  passwordError,
  parseIsoDate,
  diffDays,
  formatTime12h,
  formatRoomTypeLabel,
  effectiveStatus,
  round2,
  calculateBookingAmounts,
  toCsvCell,
  randomToken,
  safeTimingEqual,
  truncateUtf8Bytes
};
