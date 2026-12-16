'use strict';

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { initOraclePool, oracleStore } = require('./db/oracleAdapter');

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

const bookings = new Map();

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
let nextBookingId = 1;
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

  async deleteBooking (id) {
    return bookings.delete(Number(id));
  }
};

function active () {
  return useOracle ? oracleStore : memoryStore;
}

async function getAvailability (startDate, endDate) {
  const [prices, inventory, settings] = await Promise.all([
    active().getRoomPrices(),
    active().getRoomInventory(),
    active().getSettings()
  ]);

  const result = {};
  for (const [key, label] of [['deluxe', 'Deluxe'], ['double', 'Double'], ['single', 'Single']]) {
    const booked = await active().countOverlappingBookings(label, startDate, endDate);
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

module.exports = {
  initStore,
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
  deleteBooking: (...a) => active().deleteBooking(...a)
};
