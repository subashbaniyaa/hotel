'use strict';

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { initOraclePool, closeOraclePool, oracleStore } = require('./db/oracleAdapter');

function loadDotEnvIfPresent () {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnvIfPresent();

// In-memory store (fallback when Oracle env vars are not configured)
const customers = new Map([
  [1, {
    cid: 1,
    fullname: 'Subash',
    email: 'subash@gmail.com',
    password: '$2y$10$PL42QZbLLE9/SiHKMqjF5uVK3KUywAmnpUvQNC59USPPLK8085meu',
    phone: '',
    isadmin: 1
  }],
  [2, {
    cid: 2,
    fullname: 'Alsan',
    email: 'alsan@gmail.com',
    password: '$2y$10$7Ahl8sbikd0NlCBtdn5EMu38izCk9sO2BoVZVrszOtq2WDs07deGy',
    phone: '',
    isadmin: 0
  }],
  [3, {
    cid: 3,
    fullname: 'Sushil',
    email: 'sushil@gmail.com',
    password: '$2y$10$R6mC.Uo3wTDDjovHJtORvuuupXOfFdyQ2KLbwYl8DBj62/Q4KC75i',
    phone: '',
    isadmin: 0
  }]
]);

const { dateToday, calculateBookingAmounts } = require('./helpers');

function isoDaysAgo (days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

const seedBooking1Start = dateToday(-10);
const seedBooking1End = dateToday(-8);
const seedBooking1Amounts = calculateBookingAmounts({
  type: 'Double',
  rate: 180,
  nights: 2,
  settings: { deluxeDiscountPct: 10, taxPct: 13 }
});

const seedBooking2Start = dateToday(-4);
const seedBooking2End = dateToday(-2);
const seedBooking2Amounts = calculateBookingAmounts({
  type: 'Deluxe',
  rate: 250,
  nights: 2,
  settings: { deluxeDiscountPct: 10, taxPct: 13 }
});

const seedBooking3Start = dateToday(-6);
const seedBooking3End = dateToday(-3);
const seedBooking3Amounts = calculateBookingAmounts({
  type: 'Deluxe',
  rate: 250,
  nights: 3,
  settings: { deluxeDiscountPct: 10, taxPct: 13 }
});

const bookings = new Map([
  [1, {
    id: 1,
    cid: 2,
    status: 'CONFIRMED',
    notes: 'Airport transfer requested',
    start: seedBooking1Start,
    end: seedBooking1End,
    type: 'Double',
    requirement: 'non smoking',
    adults: 2,
    children: 0,
    requests: 'Quiet room on upper floor',
    timestamp: isoDaysAgo(12),
    hash: 'seed_booking_1',
    nights: 2,
    base_amount: seedBooking1Amounts.baseAmount,
    discount_amount: seedBooking1Amounts.discountAmount,
    tax_amount: seedBooking1Amounts.taxAmount,
    total_price: seedBooking1Amounts.totalPrice,
    booked_date: dateToday(-12)
  }],
  [2, {
    id: 2,
    cid: 2,
    status: 'CONFIRMED',
    notes: '',
    start: seedBooking2Start,
    end: seedBooking2End,
    type: 'Deluxe',
    requirement: 'non smoking',
    adults: 2,
    children: 1,
    requests: 'Extra pillow',
    timestamp: isoDaysAgo(5),
    hash: 'seed_booking_2',
    nights: 2,
    base_amount: seedBooking2Amounts.baseAmount,
    discount_amount: seedBooking2Amounts.discountAmount,
    tax_amount: seedBooking2Amounts.taxAmount,
    total_price: seedBooking2Amounts.totalPrice,
    booked_date: dateToday(-5)
  }],
  [3, {
    id: 3,
    cid: 3,
    status: 'CONFIRMED',
    notes: 'Late check-out approved',
    start: seedBooking3Start,
    end: seedBooking3End,
    type: 'Deluxe',
    requirement: 'no preference',
    adults: 2,
    children: 0,
    requests: '',
    timestamp: isoDaysAgo(8),
    hash: 'seed_booking_3',
    nights: 3,
    base_amount: seedBooking3Amounts.baseAmount,
    discount_amount: seedBooking3Amounts.discountAmount,
    tax_amount: seedBooking3Amounts.taxAmount,
    total_price: seedBooking3Amounts.totalPrice,
    booked_date: dateToday(-8)
  }]
]);

const reviews = new Map([
  [1, {
    id: 1,
    booking_id: 3,
    cid: 3,
    guest_name: 'Sushil',
    room_type: 'Deluxe',
    rating: 5,
    title: 'Peaceful stay and attentive service',
    comment: 'Spotless Deluxe room, quiet courtyard at night, and warm front-desk hospitality throughout our 3-night stay.',
    created_at: isoDaysAgo(2)
  }]
]);

const emailLogs = [
  {
    id: 1,
    booking_id: 2,
    cid: 2,
    recipient_email: 'alsan@gmail.com',
    event_type: 'BOOKING_CONFIRMED',
    subject: 'Hotel Heritage — Reservation #2 Confirmed',
    body: `Dear Alsan,\n\nGreat news! Your reservation at Hotel Heritage has been confirmed.\n\nReservation ID: #2\nRoom Type: Deluxe\nCheck-in: ${seedBooking2Start} (from 3:00 PM)\nCheck-out: ${seedBooking2End}\nDuration: 2 night(s)\nGuests: 2 adult(s), 1 child(ren)\nTotal Amount: Rs. ${seedBooking2Amounts.totalPrice.toFixed(2)}\n\nWarm regards,\nHotel Heritage\nTinkune, Kathmandu`,
    delivery_mode: 'in_app',
    status: 'LOGGED',
    created_at: isoDaysAgo(5)
  }
];

const roomPrices = new Map([
  ['deluxe', 250],
  ['double', 180],
  ['single', 150]
]);

const roomInventory = new Map([
  ['deluxe', 5],
  ['double', 8],
  ['single', 10]
]);

const hotelSettings = {
  deluxeDiscountPct: 10,
  taxPct: 13
};

let nextCid = 4;
let nextBookingId = 4;
let nextReviewId = 2;
let nextEmailLogId = 2;
let useOracle = false;

async function initStore () {
  if (process.env.ORACLE_USER && process.env.ORACLE_PASSWORD && process.env.ORACLE_CONNECT_STRING) {
    try {
      const ok = await initOraclePool();
      if (ok) {
        useOracle = true;
        console.log('Connected to Oracle Database.');
        return 'oracle';
      }
    } catch (err) {
      console.warn('Oracle connection failed, falling back to in-memory store:', err.message);
    }
  }
  useOracle = false;
  console.log('Using in-memory store (set ORACLE_USER, ORACLE_PASSWORD, ORACLE_CONNECT_STRING in .env for Oracle).');
  return 'memory';
}

function getStorageMode () {
  return useOracle ? 'oracle' : 'memory';
}

function normalizeBcryptHash (hash) {
  return String(hash || '').replace(/^\$2y\$/, '$2a$');
}

function hashPassword (password) {
  return bcrypt.hashSync(password, 10);
}

function verifyPassword (password, storedHash) {
  if (typeof password !== 'string' || Buffer.byteLength(password, 'utf8') > 72 || password.includes('\0')) {
    return false;
  }
  return bcrypt.compareSync(password, normalizeBcryptHash(storedHash));
}

const memoryStore = {
  async findCustomerByEmail (email) {
    const target = String(email || '').trim().toLowerCase();
    for (const c of customers.values()) {
      if (c.email.toLowerCase() === target) return c;
    }
    return null;
  },

  async findCustomerByCid (cid) {
    return customers.get(Number(cid)) || null;
  },

  async getAllCustomers () {
    return Array.from(customers.values()).sort((a, b) => a.cid - b.cid);
  },

  async createCustomer ({ fullname, email, passwordHash, phone = '', isadmin = 0 }) {
    const cid = nextCid++;
    const record = {
      cid,
      fullname,
      email,
      password: passwordHash,
      phone,
      isadmin: isadmin ? 1 : 0
    };
    customers.set(cid, record);
    return record;
  },

  async updateCustomer (cid, { fullname, phone, passwordHash = null }) {
    const existing = customers.get(Number(cid));
    if (!existing) return false;
    existing.fullname = fullname;
    existing.phone = phone;
    if (passwordHash) {
      existing.password = passwordHash;
    }
    return true;
  },

  async deleteNonAdminCustomer (cid) {
    const id = Number(cid);
    const existing = customers.get(id);
    if (!existing || existing.isadmin === 1) return false;
    customers.delete(id);
    for (const [bid, b] of bookings.entries()) {
      if (b.cid === id) bookings.delete(bid);
    }
    for (const [rid, rv] of reviews.entries()) {
      if (rv.cid === id) reviews.delete(rid);
    }
    return true;
  },

  async hasAdminAccount () {
    for (const c of customers.values()) {
      if (c.isadmin === 1) return true;
    }
    return false;
  },

  async getRoomPrices () {
    return {
      deluxe: Number(roomPrices.get('deluxe') || 250),
      double: Number(roomPrices.get('double') || 180),
      single: Number(roomPrices.get('single') || 150)
    };
  },

  async getRoomInventory () {
    return {
      deluxe: Number(roomInventory.get('deluxe') || 5),
      double: Number(roomInventory.get('double') || 8),
      single: Number(roomInventory.get('single') || 10)
    };
  },

  async getSettings () {
    return { ...hotelSettings };
  },

  async setRoomConfig ({ prices, inventory, settings }) {
    roomPrices.set('deluxe', Number(prices.deluxe));
    roomPrices.set('double', Number(prices.double));
    roomPrices.set('single', Number(prices.single));
    roomInventory.set('deluxe', Number(inventory.deluxe));
    roomInventory.set('double', Number(inventory.double));
    roomInventory.set('single', Number(inventory.single));
    hotelSettings.deluxeDiscountPct = Number(settings.deluxeDiscountPct);
    hotelSettings.taxPct = Number(settings.taxPct);
  },

  async getAllBookings () {
    return Array.from(bookings.values()).sort((a, b) => a.id - b.id);
  },

  async getBookingsByCid (cid) {
    const id = Number(cid);
    return Array.from(bookings.values())
      .filter((b) => b.cid === id)
      .sort((a, b) => a.id - b.id);
  },

  async getBookingById (id) {
    return bookings.get(Number(id)) || null;
  },

  async findBookingByCidAndHash (cid, hash) {
    const id = Number(cid);
    for (const b of bookings.values()) {
      if (b.cid === id && b.hash === hash) return b;
    }
    return null;
  },

  async countOverlappingBookings (roomType, startDate, endDate, excludeId = null) {
    const targetType = String(roomType || '').toLowerCase();
    let count = 0;
    for (const b of bookings.values()) {
      if (excludeId !== null && b.id === Number(excludeId)) continue;
      if (String(b.type || '').toLowerCase() !== targetType) continue;
      const st = String(b.status || '').toUpperCase();
      if (st !== 'PENDING' && st !== 'CONFIRMED') continue;
      if (b.start < endDate && b.end > startDate) {
        count++;
      }
    }
    return count;
  },

  async createBooking ({ cid, start, end, type, requirement, adults, children, requests, hash, nights, base_amount, discount_amount, tax_amount, total_price, booked_date }) {
    const id = nextBookingId++;
    const record = {
      id,
      cid: Number(cid),
      status: 'PENDING',
      notes: '',
      start,
      end,
      type,
      requirement,
      adults: Number(adults),
      children: Number(children),
      requests: requests || '',
      timestamp: new Date().toISOString(),
      hash,
      nights: Number(nights),
      base_amount: Number(base_amount),
      discount_amount: Number(discount_amount),
      tax_amount: Number(tax_amount),
      total_price: Number(total_price),
      booked_date
    };
    bookings.set(id, record);
    return record;
  },

  async getBookingStatus (id) {
    const b = bookings.get(Number(id));
    return b ? String(b.status).toUpperCase() : null;
  },

  async updateBookingStatus (id, status) {
    const b = bookings.get(Number(id));
    if (!b) return false;
    b.status = status;
    return true;
  },

  async updateBookingNotes (id, notes) {
    const b = bookings.get(Number(id));
    if (!b) return false;
    b.notes = notes;
    return true;
  },

  async updateBookingDates (id, { start, end, nights, base_amount, discount_amount, tax_amount, total_price }) {
    const b = bookings.get(Number(id));
    if (!b) return false;
    b.start = start;
    b.end = end;
    b.nights = Number(nights);
    b.base_amount = Number(base_amount);
    b.discount_amount = Number(discount_amount);
    b.tax_amount = Number(tax_amount);
    b.total_price = Number(total_price);
    return true;
  },

  async deleteBooking (id) {
    const bid = Number(id);
    const deleted = bookings.delete(bid);
    if (deleted) {
      for (const [rid, rv] of reviews.entries()) {
        if (rv.booking_id === bid) reviews.delete(rid);
      }
    }
    return deleted;
  },

  async expirePastPendingBookings (todayStr) {
    const expired = [];
    for (const b of bookings.values()) {
      if (String(b.status || '').toUpperCase() === 'PENDING' && b.end && todayStr > b.end) {
        b.status = 'EXPIRED';
        if (!String(b.notes || '').trim()) {
          b.notes = 'Expired automatically (unapproved past check-out)';
        }
        expired.push({ ...b });
      }
    }
    return expired;
  },

  async getAllReviews () {
    return Array.from(reviews.values())
      .map((rv) => {
        const owner = customers.get(Number(rv.cid));
        return { ...rv, guest_name: owner ? owner.fullname : (rv.guest_name || 'Guest') };
      })
      .sort((a, b) => {
        const tDiff = new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        return tDiff !== 0 ? tDiff : (b.id - a.id);
      });
  },

  async getReviewByBookingId (bookingId) {
    const bid = Number(bookingId);
    for (const rv of reviews.values()) {
      if (rv.booking_id === bid) {
        const owner = customers.get(Number(rv.cid));
        return { ...rv, guest_name: owner ? owner.fullname : (rv.guest_name || 'Guest') };
      }
    }
    return null;
  },

  async createOrUpdateReview ({ booking_id, cid, guest_name, room_type, rating, title, comment }) {
    const bid = Number(booking_id);
    const owner = customers.get(Number(cid));
    const resolvedName = guest_name || (owner ? owner.fullname : 'Guest');
    for (const rv of reviews.values()) {
      if (rv.booking_id === bid) {
        rv.guest_name = resolvedName;
        rv.rating = Number(rating);
        rv.title = title;
        rv.comment = comment;
        rv.created_at = new Date().toISOString();
        return { ...rv };
      }
    }
    const id = nextReviewId++;
    const record = {
      id,
      booking_id: bid,
      cid: Number(cid),
      guest_name: resolvedName,
      room_type,
      rating: Number(rating),
      title,
      comment,
      created_at: new Date().toISOString()
    };
    reviews.set(id, record);
    return { ...record };
  },

  async deleteReview (reviewId) {
    return reviews.delete(Number(reviewId));
  },

  async createEmailLog ({ booking_id = null, cid = null, recipient_email, event_type, subject, body, delivery_mode = 'in_app', status = 'LOGGED' }) {
    const record = {
      id: nextEmailLogId++,
      booking_id: booking_id != null ? Number(booking_id) : null,
      cid: cid != null ? Number(cid) : null,
      recipient_email,
      event_type,
      subject,
      body,
      delivery_mode,
      status,
      created_at: new Date().toISOString()
    };
    emailLogs.unshift(record);
    return record;
  },

  async getAllEmailLogs () {
    return [...emailLogs];
  },

  async getEmailLogsByCid (cid) {
    const id = Number(cid);
    return emailLogs.filter((item) => item.cid === id);
  },

  async hasReminderForBooking (bookingId, checkInDate = null) {
    const bid = Number(bookingId);
    return emailLogs.some((item) => {
      if (item.booking_id !== bid || item.event_type !== 'CHECKIN_REMINDER') return false;
      if (checkInDate) {
        return item.body.includes(`Check-in: ${checkInDate}`);
      }
      return true;
    });
  }
};

function active () {
  return useOracle ? oracleStore : memoryStore;
}

async function getAvailability (startDate, endDate, excludeBookingId = null) {
  const [prices, inventory, settings] = await Promise.all([
    active().getRoomPrices(),
    active().getRoomInventory(),
    active().getSettings()
  ]);

  const result = {};
  for (const [key, label] of [['deluxe', 'Deluxe'], ['double', 'Double'], ['single', 'Single']]) {
    const booked = await active().countOverlappingBookings(label, startDate, endDate, excludeBookingId);
    const total = Number(inventory[key] || 0);
    result[key] = {
      total,
      booked,
      available: Math.max(0, total - booked),
      price: Number(prices[key] || 0)
    };
  }
  return { rooms: result, settings };
}

async function closeStore () {
  if (useOracle) {
    await closeOraclePool();
    useOracle = false;
  }
}

module.exports = {
  initStore,
  closeStore,
  getStorageMode,
  hashPassword,
  verifyPassword,
  getAvailability,
  findCustomerByEmail: (...a) => active().findCustomerByEmail(...a),
  findCustomerByCid: (...a) => active().findCustomerByCid(...a),
  getAllCustomers: (...a) => active().getAllCustomers(...a),
  createCustomer: (...a) => active().createCustomer(...a),
  updateCustomer: (...a) => active().updateCustomer(...a),
  deleteNonAdminCustomer: (...a) => active().deleteNonAdminCustomer(...a),
  hasAdminAccount: (...a) => active().hasAdminAccount(...a),
  getRoomPrices: (...a) => active().getRoomPrices(...a),
  getRoomInventory: (...a) => active().getRoomInventory(...a),
  getSettings: (...a) => active().getSettings(...a),
  setRoomConfig: (...a) => active().setRoomConfig(...a),
  getAllBookings: (...a) => active().getAllBookings(...a),
  getBookingsByCid: (...a) => active().getBookingsByCid(...a),
  getBookingById: (...a) => active().getBookingById(...a),
  findBookingByCidAndHash: (...a) => active().findBookingByCidAndHash(...a),
  countOverlappingBookings: (...a) => active().countOverlappingBookings(...a),
  createBooking: (...a) => active().createBooking(...a),
  getBookingStatus: (...a) => active().getBookingStatus(...a),
  updateBookingStatus: (...a) => active().updateBookingStatus(...a),
  updateBookingNotes: (...a) => active().updateBookingNotes(...a),
  updateBookingDates: (...a) => active().updateBookingDates(...a),
  deleteBooking: (...a) => active().deleteBooking(...a),
  expirePastPendingBookings: (...a) => active().expirePastPendingBookings(...a),
  getAllReviews: (...a) => active().getAllReviews(...a),
  getReviewByBookingId: (...a) => active().getReviewByBookingId(...a),
  createOrUpdateReview: (...a) => active().createOrUpdateReview(...a),
  deleteReview: (...a) => active().deleteReview(...a),
  createEmailLog: (...a) => active().createEmailLog(...a),
  getAllEmailLogs: (...a) => active().getAllEmailLogs(...a),
  getEmailLogsByCid: (...a) => active().getEmailLogsByCid(...a),
  hasReminderForBooking: (...a) => active().hasReminderForBooking(...a)
};
