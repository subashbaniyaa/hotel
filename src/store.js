'use strict';

const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { initOraclePool, closeOraclePool, oracleStore } = require('./db/oracleAdapter');
const { dateToday, calculateBookingAmounts, formatRoomTypeLabel, round2, truncateUtf8Bytes } = require('./helpers');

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

function isoDaysAgo (days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

// In-memory store (fallback when Oracle env vars are not configured)
const customers = new Map([
  [1, {
    cid: 1,
    fullname: 'Subash',
    email: 'subash@gmail.com',
    password: '$2y$10$PL42QZbLLE9/SiHKMqjF5uVK3KUywAmnpUvQNC59USPPLK8085meu',
    phone: '',
    isadmin: 1,
    is_verified: 1,
    created_at: isoDaysAgo(30)
  }],
  [2, {
    cid: 2,
    fullname: 'Alsan',
    email: 'alsan@gmail.com',
    password: '$2y$10$7Ahl8sbikd0NlCBtdn5EMu38izCk9sO2BoVZVrszOtq2WDs07deGy',
    phone: '',
    isadmin: 0,
    is_verified: 1,
    created_at: isoDaysAgo(25)
  }],
  [3, {
    cid: 3,
    fullname: 'Sushil',
    email: 'sushil@gmail.com',
    password: '$2y$10$R6mC.Uo3wTDDjovHJtORvuuupXOfFdyQ2KLbwYl8DBj62/Q4KC75i',
    phone: '',
    isadmin: 0,
    is_verified: 1,
    created_at: isoDaysAgo(20)
  }]
]);

// Seed individual rooms matching default inventory (10 Single, 8 Double, 5 Deluxe)
const rooms = new Map();
let nextRoomId = 1;
for (let i = 1; i <= 10; i++) {
  const id = nextRoomId++;
  rooms.set(id, {
    room_id: id,
    room_number: String(100 + i),
    room_type: 'Single',
    floor: 1,
    housekeeping_status: 'AVAILABLE'
  });
}
for (let i = 1; i <= 8; i++) {
  const id = nextRoomId++;
  rooms.set(id, {
    room_id: id,
    room_number: String(200 + i),
    room_type: 'Double',
    floor: 2,
    housekeeping_status: 'AVAILABLE'
  });
}
for (let i = 1; i <= 5; i++) {
  const id = nextRoomId++;
  rooms.set(id, {
    room_id: id,
    room_number: String(300 + i),
    room_type: 'Deluxe',
    floor: 3,
    housekeeping_status: 'AVAILABLE'
  });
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

const seedBooking4Start = dateToday(0);
const seedBooking4End = dateToday(2);
const seedBooking4Amounts = calculateBookingAmounts({
  type: 'Single',
  rate: 150,
  nights: 2,
  settings: { deluxeDiscountPct: 10, taxPct: 13 }
});

const bookings = new Map([
  [1, {
    id: 1,
    cid: 2,
    room_id: 11,
    room_number: '201',
    status: 'CHECKED_OUT',
    notes: 'Airport transfer requested',
    checked_in_at: isoDaysAgo(10),
    checked_out_at: isoDaysAgo(8),
    cancelled_at: null,
    cancellation_reason: '',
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
    extra_charges: 0,
    total_price: seedBooking1Amounts.totalPrice,
    payment_status: 'PAID',
    booked_date: dateToday(-12)
  }],
  [2, {
    id: 2,
    cid: 2,
    room_id: 19,
    room_number: '301',
    status: 'CHECKED_OUT',
    notes: '',
    checked_in_at: isoDaysAgo(4),
    checked_out_at: isoDaysAgo(2),
    cancelled_at: null,
    cancellation_reason: '',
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
    extra_charges: 0,
    total_price: seedBooking2Amounts.totalPrice,
    payment_status: 'PAID',
    booked_date: dateToday(-5)
  }],
  [3, {
    id: 3,
    cid: 3,
    room_id: 20,
    room_number: '302',
    status: 'CHECKED_OUT',
    notes: 'Late check-out approved',
    checked_in_at: isoDaysAgo(6),
    checked_out_at: isoDaysAgo(3),
    cancelled_at: null,
    cancellation_reason: '',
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
    extra_charges: 0,
    total_price: seedBooking3Amounts.totalPrice,
    payment_status: 'PAID',
    booked_date: dateToday(-8)
  }],
  [4, {
    id: 4,
    cid: 2,
    room_id: null,
    room_number: null,
    status: 'CONFIRMED',
    notes: 'Arriving around 3 PM',
    checked_in_at: null,
    checked_out_at: null,
    cancelled_at: null,
    cancellation_reason: '',
    start: seedBooking4Start,
    end: seedBooking4End,
    type: 'Single',
    requirement: 'non smoking',
    adults: 1,
    children: 0,
    requests: 'Near elevator',
    timestamp: isoDaysAgo(1),
    hash: 'seed_booking_4',
    nights: 2,
    base_amount: seedBooking4Amounts.baseAmount,
    discount_amount: seedBooking4Amounts.discountAmount,
    tax_amount: seedBooking4Amounts.taxAmount,
    extra_charges: 0,
    total_price: seedBooking4Amounts.totalPrice,
    payment_status: 'UNPAID',
    booked_date: dateToday(-1)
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

const payments = [
  {
    payment_id: 1,
    booking_id: 1,
    amount: seedBooking1Amounts.totalPrice,
    method: 'CASH',
    transaction_ref: 'RCPT-SEED-001',
    status: 'PAID',
    paid_at: isoDaysAgo(8)
  },
  {
    payment_id: 2,
    booking_id: 2,
    amount: seedBooking2Amounts.totalPrice,
    method: 'CARD',
    transaction_ref: 'RCPT-SEED-002',
    status: 'PAID',
    paid_at: isoDaysAgo(2)
  },
  {
    payment_id: 3,
    booking_id: 3,
    amount: seedBooking3Amounts.totalPrice,
    method: 'ESEWA',
    transaction_ref: 'RCPT-SEED-003',
    status: 'PAID',
    paid_at: isoDaysAgo(3)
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

// Seed starter in-room dining menu (3 options each for BREAKFAST, LUNCH, DINNER)
const SEED_MENU_DATA = [
  { name: 'Heritage Himalayan Breakfast', category: 'BREAKFAST', description: 'Two eggs to order, hash browns, toast, seasonal fruit and tea or coffee.', price: 450, is_veg: 1, is_available: 1 },
  { name: 'Nepali Sel Roti & Aloo Tarkari', category: 'BREAKFAST', description: 'Traditional sweet rice rings served hot with spiced potato curry and achar.', price: 320, is_veg: 1, is_available: 1 },
  { name: 'Masala Omelette & Toast', category: 'BREAKFAST', description: 'Three-egg spiced omelette with buttered toast and milk tea.', price: 280, is_veg: 0, is_available: 1 },
  { name: 'Traditional Nepali Thali (Veg)', category: 'LUNCH', description: 'Steamed rice, black lentil dal, seasonal tarkari, saag and achar.', price: 520, is_veg: 1, is_available: 1 },
  { name: 'Traditional Nepali Thali (Chicken)', category: 'LUNCH', description: 'Steamed rice, black dal, spiced local chicken curry, saag and achar.', price: 640, is_veg: 0, is_available: 1 },
  { name: 'Steamed Chicken Momo (10 pcs)', category: 'LUNCH', description: 'Handmade minced chicken dumplings served with roasted sesame achar.', price: 340, is_veg: 0, is_available: 1 },
  { name: 'Butter Chicken & Garlic Naan', category: 'DINNER', description: 'Tender chicken in velvety tomato-butter gravy with two garlic naan.', price: 680, is_veg: 0, is_available: 1 },
  { name: 'Paneer Tikka Masala & Jeera Rice', category: 'DINNER', description: 'Char-grilled cottage cheese in spiced masala sauce with cumin rice.', price: 590, is_veg: 1, is_available: 1 },
  { name: 'Grilled Himalayan Trout', category: 'DINNER', description: 'Herb-crusted local trout with garlic greens, lemon butter and mash.', price: 890, is_veg: 0, is_available: 1 }
];

const menuItems = new Map();
let nextMenuItemId = 1;
for (const m of SEED_MENU_DATA) {
  const id = nextMenuItemId++;
  menuItems.set(id, {
    item_id: id,
    name: m.name,
    category: m.category,
    description: m.description,
    price: round2(m.price),
    is_veg: m.is_veg,
    is_available: m.is_available,
    created_at: isoDaysAgo(15)
  });
}

const foodOrders = new Map();
let nextFoodOrderId = 1;
let nextFoodOrderItemId = 1;

let nextCid = 4;
let nextBookingId = 5;
let nextReviewId = 2;
let nextEmailLogId = 2;
let nextPaymentId = 4;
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
      isadmin: isadmin ? 1 : 0,
      is_verified: 0,
      created_at: new Date().toISOString()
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
      if (b.cid === id) {
        if (b.room_id && String(b.status).toUpperCase() === 'CHECKED_IN') {
          const rm = rooms.get(Number(b.room_id));
          if (rm) rm.housekeeping_status = 'NEEDS_CLEANING';
        }
        bookings.delete(bid);
      }
    }
    for (const [rid, rv] of reviews.entries()) {
      if (rv.cid === id) reviews.delete(rid);
    }
    for (const mail of emailLogs) {
      if (mail.cid === id) mail.cid = null;
    }
    for (const fo of foodOrders.values()) {
      if (fo.cid === id) fo.cid = null;
      if (fo.booking_id && !bookings.has(fo.booking_id)) fo.booking_id = null;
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

  async getRooms () {
    const occupiedRoomBooking = new Map();
    for (const b of bookings.values()) {
      if (String(b.status).toUpperCase() === 'CHECKED_IN' && b.room_id) {
        occupiedRoomBooking.set(Number(b.room_id), b.id);
      }
    }
    return Array.from(rooms.values())
      .map((r) => ({
        ...r,
        current_booking_id: occupiedRoomBooking.get(r.room_id) || null
      }))
      .sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true }));
  },

  async getRoomById (roomId) {
    const r = rooms.get(Number(roomId));
    if (!r) return null;
    let currentBookingId = null;
    for (const b of bookings.values()) {
      if (String(b.status).toUpperCase() === 'CHECKED_IN' && Number(b.room_id) === r.room_id) {
        currentBookingId = b.id;
        break;
      }
    }
    return { ...r, current_booking_id: currentBookingId };
  },

  async getMaintenanceRoomCountByType (roomType) {
    const target = String(roomType || '').toLowerCase();
    let count = 0;
    for (const r of rooms.values()) {
      if (r.room_type.toLowerCase() === target && r.housekeeping_status === 'MAINTENANCE') {
        count++;
      }
    }
    return count;
  },

  async updateRoomHousekeepingStatus (roomId, housekeepingStatus) {
    const nextStatus = String(housekeepingStatus || '').toUpperCase().trim();
    if (!['AVAILABLE', 'NEEDS_CLEANING', 'MAINTENANCE'].includes(nextStatus)) {
      return { ok: false, error: 'Invalid housekeeping status.' };
    }
    const r = rooms.get(Number(roomId));
    if (!r) return { ok: false, error: 'Room not found.' };

    for (const b of bookings.values()) {
      if (String(b.status).toUpperCase() === 'CHECKED_IN' && Number(b.room_id) === r.room_id) {
        return { ok: false, error: `Room ${r.room_number} is currently occupied by a checked-in guest. Check out the guest first.` };
      }
    }

    r.housekeeping_status = nextStatus;
    return { ok: true, room_number: r.room_number, housekeeping_status: nextStatus };
  },

  async setRoomConfig ({ prices, inventory, settings }) {
    const floorMap = { single: 1, double: 2, deluxe: 3 };
    const occupiedByType = new Map();
    for (const b of bookings.values()) {
      if (String(b.status).toUpperCase() === 'CHECKED_IN' && b.room_id) {
        const rm = rooms.get(Number(b.room_id));
        if (rm) {
          const t = rm.room_type.toLowerCase();
          occupiedByType.set(t, (occupiedByType.get(t) || 0) + 1);
        }
      }
    }

    for (const type of ['single', 'double', 'deluxe']) {
      const targetCount = Number(inventory[type]);
      const occ = occupiedByType.get(type) || 0;
      if (targetCount < occ) {
        return {
          ok: false,
          error: `Cannot reduce ${formatRoomTypeLabel(type)} rooms to ${targetCount} while ${occ} room(s) are currently occupied.`
        };
      }
    }

    roomPrices.set('deluxe', round2(Number(prices.deluxe)));
    roomPrices.set('double', round2(Number(prices.double)));
    roomPrices.set('single', round2(Number(prices.single)));
    roomInventory.set('deluxe', Number(inventory.deluxe));
    roomInventory.set('double', Number(inventory.double));
    roomInventory.set('single', Number(inventory.single));
    hotelSettings.deluxeDiscountPct = Number(settings.deluxeDiscountPct);
    hotelSettings.taxPct = Number(settings.taxPct);

    for (const type of ['single', 'double', 'deluxe']) {
      const label = formatRoomTypeLabel(type);
      const targetCount = Number(inventory[type]);
      const matching = Array.from(rooms.values())
        .filter((r) => r.room_type.toLowerCase() === type)
        .sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true }));

      if (targetCount > matching.length) {
        const floor = floorMap[type];
        const baseNum = floor * 100;
        const usedNums = new Set(Array.from(rooms.values()).map((r) => r.room_number));
        let offset = 1;
        let added = 0;
        while (matching.length + added < targetCount) {
          const candidate = String(baseNum + offset);
          offset++;
          if (usedNums.has(candidate)) continue;
          usedNums.add(candidate);
          const id = nextRoomId++;
          rooms.set(id, {
            room_id: id,
            room_number: candidate,
            room_type: label,
            floor,
            housekeeping_status: 'AVAILABLE'
          });
          added++;
        }
      } else if (targetCount < matching.length) {
        let toRemove = matching.length - targetCount;
        // Remove highest-numbered unoccupied rooms first (prefer AVAILABLE / NEEDS_CLEANING / MAINTENANCE over OCCUPIED)
        const candidates = [...matching].reverse().filter((r) => r.housekeeping_status !== 'OCCUPIED');
        for (const rm of candidates) {
          if (toRemove <= 0) break;
          rooms.delete(rm.room_id);
          toRemove--;
        }
      }
    }
    return { ok: true };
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
      if (st !== 'PENDING' && st !== 'CONFIRMED' && st !== 'CHECKED_IN') continue;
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
      room_id: null,
      room_number: null,
      status: 'PENDING',
      notes: '',
      checked_in_at: null,
      checked_out_at: null,
      cancelled_at: null,
      cancellation_reason: '',
      start,
      end,
      type: formatRoomTypeLabel(type),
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
      extra_charges: 0,
      total_price: Number(total_price),
      payment_status: 'UNPAID',
      booked_date
    };
    bookings.set(id, record);
    return record;
  },

  async getBookingStatus (id) {
    const b = bookings.get(Number(id));
    return b ? String(b.status).toUpperCase() : null;
  },

  async updateBookingStatus (id, status, reason = '') {
    const b = bookings.get(Number(id));
    if (!b) return false;
    const upper = String(status || '').toUpperCase();
    b.status = upper;
    if (upper === 'CANCELLED') {
      b.cancelled_at = new Date().toISOString();
      b.cancellation_reason = truncateUtf8Bytes(reason || '', 250);
    }
    return true;
  },

  async checkInBooking (bookingId, roomId, notes = null, { allowEarly = false } = {}) {
    const booking = bookings.get(Number(bookingId));
    if (!booking) return { ok: false, error: 'Reservation not found.' };
    if (String(booking.status).toUpperCase() !== 'CONFIRMED') {
      return { ok: false, error: 'Only CONFIRMED reservations can be checked in.' };
    }
    const todayStr = dateToday(0);
    if (booking.start && todayStr < booking.start && !allowEarly) {
      return {
        ok: false,
        code: 'EARLY_CHECKIN',
        error: `This reservation is scheduled to start on ${booking.start}. Confirm early check-in to proceed.`
      };
    }
    const room = rooms.get(Number(roomId));
    if (!room) return { ok: false, error: 'Selected room not found.' };
    if (room.room_type.toLowerCase() !== String(booking.type).toLowerCase()) {
      return { ok: false, error: `Room ${room.room_number} is a ${room.room_type} room, not ${booking.type}.` };
    }
    if (room.housekeeping_status !== 'AVAILABLE') {
      return { ok: false, error: `Room ${room.room_number} is currently ${room.housekeeping_status} and cannot be assigned.` };
    }

    booking.status = 'CHECKED_IN';
    booking.room_id = room.room_id;
    booking.room_number = room.room_number;
    booking.checked_in_at = new Date().toISOString();
    if (notes !== null && String(notes).trim() !== '') {
      booking.notes = truncateUtf8Bytes(String(notes).trim(), 500);
    } else if (booking.start && todayStr < booking.start && !String(booking.notes || '').includes('Early check-in')) {
      booking.notes = truncateUtf8Bytes(booking.notes ? `${booking.notes} | Early check-in` : 'Early check-in', 500);
    }
    room.housekeeping_status = 'OCCUPIED';
    return { ok: true, booking: { ...booking }, early: Boolean(booking.start && todayStr < booking.start) };
  },

  async swapBookingRoom (bookingId, newRoomId, notes = null) {
    const booking = bookings.get(Number(bookingId));
    if (!booking) return { ok: false, error: 'Reservation not found.' };
    if (String(booking.status).toUpperCase() !== 'CHECKED_IN') {
      return { ok: false, error: 'Only CHECKED IN reservations can transfer rooms.' };
    }
    const newRoom = rooms.get(Number(newRoomId));
    if (!newRoom) return { ok: false, error: 'Selected destination room not found.' };
    if (Number(booking.room_id) === newRoom.room_id) {
      return { ok: false, error: 'Guest is already assigned to that room.' };
    }
    if (newRoom.room_type.toLowerCase() !== String(booking.type).toLowerCase()) {
      return { ok: false, error: `Room ${newRoom.room_number} is a ${newRoom.room_type} room, not ${booking.type}.` };
    }
    if (newRoom.housekeeping_status !== 'AVAILABLE') {
      return { ok: false, error: `Room ${newRoom.room_number} is currently ${newRoom.housekeeping_status} and cannot be assigned.` };
    }

    const oldRoomNumber = booking.room_number || null;
    if (booking.room_id) {
      const oldRoom = rooms.get(Number(booking.room_id));
      if (oldRoom) oldRoom.housekeeping_status = 'NEEDS_CLEANING';
    }
    newRoom.housekeeping_status = 'OCCUPIED';
    booking.room_id = newRoom.room_id;
    booking.room_number = newRoom.room_number;
    for (const fo of foodOrders.values()) {
      const fSt = String(fo.status || '').toUpperCase();
      if (Number(fo.booking_id) === Number(bookingId) && (fSt === 'PENDING' || fSt === 'PREPARING')) {
        fo.room_number = newRoom.room_number;
      }
    }

    const cleanNote = notes !== null ? String(notes).trim() : '';
    const transferTag = oldRoomNumber
      ? `Room transfer: ${oldRoomNumber} -> ${newRoom.room_number}`
      : `Assigned Room ${newRoom.room_number}`;
    const noteText = cleanNote ? `${transferTag} (${cleanNote})` : transferTag;
    booking.notes = truncateUtf8Bytes(booking.notes ? `${booking.notes} | ${noteText}` : noteText, 500);
    return { ok: true, booking: { ...booking }, oldRoomNumber, newRoomNumber: newRoom.room_number };
  },

  async checkOutBooking (bookingId, { extraCharges = 0, notes = null, paymentStatus = 'PAID', paymentMethod = 'CASH', transactionRef = '', paymentAmount = null } = {}) {
    const booking = bookings.get(Number(bookingId));
    if (!booking) return { ok: false, error: 'Reservation not found.' };
    if (String(booking.status).toUpperCase() !== 'CHECKED_IN') {
      return { ok: false, error: 'Only CHECKED IN reservations can be checked out.' };
    }

    const allowedPayStatuses = ['UNPAID', 'PARTIAL', 'PAID', 'REFUNDED'];
    const safePayStatus = allowedPayStatuses.includes(String(paymentStatus || '').toUpperCase())
      ? String(paymentStatus).toUpperCase()
      : 'PAID';
    const allowedMethods = ['CASH', 'CARD', 'ESEWA', 'KHALTI', 'BANK_TRANSFER'];
    const safeMethod = allowedMethods.includes(String(paymentMethod || '').toUpperCase())
      ? String(paymentMethod).toUpperCase()
      : 'CASH';
    const safeExtra = Math.max(0, round2(Number(extraCharges || 0)));
    const todayStr = dateToday(0);
    let timing = 'ON_TIME';
    if (booking.end && todayStr < booking.end) timing = 'EARLY';
    else if (booking.end && todayStr > booking.end) timing = 'LATE';

    const timingNote = timing === 'EARLY'
      ? 'Early check-out'
      : (timing === 'LATE' ? 'Late check-out' : '');
    const cleanUserNote = notes !== null ? String(notes).trim() : '';
    if (cleanUserNote) {
      let merged = cleanUserNote;
      if (timingNote && !merged.includes(timingNote)) {
        merged = `${merged} | ${timingNote}`;
      }
      booking.notes = truncateUtf8Bytes(merged, 500);
    } else if (timingNote && !String(booking.notes || '').includes(timingNote)) {
      booking.notes = truncateUtf8Bytes(booking.notes ? `${booking.notes} | ${timingNote}` : timingNote, 500);
    }

    booking.status = 'CHECKED_OUT';
    booking.checked_out_at = new Date().toISOString();
    booking.payment_status = safePayStatus;
    if (safeExtra > 0) {
      booking.extra_charges = round2(Number(booking.extra_charges || 0) + safeExtra);
      booking.total_price = round2(Number(booking.total_price || 0) + safeExtra);
    }

    let recordedPayment = null;
    if (safePayStatus === 'PAID' || safePayStatus === 'PARTIAL' || safePayStatus === 'REFUNDED') {
      const existingPaid = payments
        .filter((p) => p.booking_id === booking.id && p.status === 'PAID')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const dueAmount = Math.max(0, round2(Number(booking.total_price || 0) - existingPaid));
      const amt = paymentAmount !== null && paymentAmount !== undefined && Number(paymentAmount) > 0
        ? round2(Number(paymentAmount))
        : (safePayStatus === 'PAID' ? dueAmount : 0);
      if (amt > 0) {
        recordedPayment = {
          payment_id: nextPaymentId++,
          booking_id: booking.id,
          amount: amt,
          method: safeMethod,
          transaction_ref: truncateUtf8Bytes(String(transactionRef || '').trim(), 100),
          status: safePayStatus === 'REFUNDED' ? 'REFUNDED' : 'PAID',
          paid_at: new Date().toISOString()
        };
        payments.unshift(recordedPayment);
      }
    }

    if (booking.room_id) {
      const room = rooms.get(Number(booking.room_id));
      if (room) room.housekeeping_status = 'NEEDS_CLEANING';
    }
    return { ok: true, booking: { ...booking }, timing, extraCharges: safeExtra, payment: recordedPayment };
  },

  async recordPayment ({ booking_id, amount, method = 'CASH', transaction_ref = '', status = 'PAID' }) {
    const bid = Number(booking_id);
    const booking = bookings.get(bid);
    if (!booking) return { ok: false, error: 'Reservation not found.' };
    const safeAmt = round2(Number(amount));
    if (!Number.isFinite(safeAmt) || safeAmt <= 0 || safeAmt > 10000000) {
      return { ok: false, error: 'Payment amount must be greater than 0.' };
    }
    const allowedMethods = ['CASH', 'CARD', 'ESEWA', 'KHALTI', 'BANK_TRANSFER'];
    const safeMethod = allowedMethods.includes(String(method || '').toUpperCase())
      ? String(method).toUpperCase()
      : 'CASH';
    const allowedPayStatuses = ['PAID', 'PARTIAL', 'REFUNDED'];
    const safeStatus = allowedPayStatuses.includes(String(status || '').toUpperCase())
      ? String(status).toUpperCase()
      : 'PAID';

    const rec = {
      payment_id: nextPaymentId++,
      booking_id: bid,
      amount: safeAmt,
      method: safeMethod,
      transaction_ref: truncateUtf8Bytes(String(transaction_ref || '').trim(), 100),
      status: safeStatus,
      paid_at: new Date().toISOString()
    };
    payments.unshift(rec);

    const netPaid = payments
      .filter((p) => p.booking_id === bid)
      .reduce((sum, p) => sum + (p.status === 'REFUNDED' ? -Number(p.amount) : Number(p.amount)), 0);
    if (safeStatus === 'REFUNDED' && netPaid <= 0) {
      booking.payment_status = 'REFUNDED';
    } else if (netPaid >= Number(booking.total_price || 0) - 0.01) {
      booking.payment_status = 'PAID';
    } else if (netPaid > 0) {
      booking.payment_status = 'PARTIAL';
    } else {
      booking.payment_status = 'UNPAID';
    }

    return { ok: true, payment: { ...rec }, payment_status: booking.payment_status };
  },

  async getPaymentsByBookingId (bookingId) {
    const bid = Number(bookingId);
    return payments.filter((p) => p.booking_id === bid).map((p) => ({ ...p }));
  },

  async getAllPayments () {
    return payments.map((p) => ({ ...p }));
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
    b.total_price = round2(Number(total_price) + Number(b.extra_charges || 0));
    return true;
  },

  async deleteBooking (id) {
    const bid = Number(id);
    const existing = bookings.get(bid);
    const deleted = bookings.delete(bid);
    if (deleted) {
      if (existing && existing.room_id && String(existing.status).toUpperCase() === 'CHECKED_IN') {
        const rm = rooms.get(Number(existing.room_id));
        if (rm) rm.housekeeping_status = 'NEEDS_CLEANING';
      }
      for (const [rid, rv] of reviews.entries()) {
        if (rv.booking_id === bid) reviews.delete(rid);
      }
      for (const fo of foodOrders.values()) {
        if (fo.booking_id === bid) fo.booking_id = null;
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
      room_type: formatRoomTypeLabel(room_type),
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
  },

  async getMenuItems () {
    const catOrder = { BREAKFAST: 1, LUNCH: 2, DINNER: 3, DRINKS: 4 };
    return Array.from(menuItems.values())
      .map((m) => ({ ...m }))
      .sort((a, b) => (catOrder[a.category] || 9) - (catOrder[b.category] || 9) || a.item_id - b.item_id);
  },

  async getMenuItemById (itemId) {
    const m = menuItems.get(Number(itemId));
    return m ? { ...m } : null;
  },

  async saveMenuItem ({ item_id = null, name, category, description = '', price, is_veg = 1, is_available = 1 }) {
    const cleanName = truncateUtf8Bytes(String(name || '').trim(), 100);
    const cleanCat = String(category || 'BREAKFAST').toUpperCase().trim();
    const cleanDesc = truncateUtf8Bytes(String(description || '').trim(), 250);
    const cleanPrice = round2(Number(price));
    const vegFlag = Number(is_veg) ? 1 : 0;
    const availFlag = Number(is_available) ? 1 : 0;

    if (item_id && menuItems.has(Number(item_id))) {
      const existing = menuItems.get(Number(item_id));
      existing.name = cleanName;
      existing.category = cleanCat;
      existing.description = cleanDesc;
      existing.price = cleanPrice;
      existing.is_veg = vegFlag;
      existing.is_available = availFlag;
      return { ...existing };
    }
    const id = nextMenuItemId++;
    const record = {
      item_id: id,
      name: cleanName,
      category: cleanCat,
      description: cleanDesc,
      price: cleanPrice,
      is_veg: vegFlag,
      is_available: availFlag,
      created_at: new Date().toISOString()
    };
    menuItems.set(id, record);
    return { ...record };
  },

  async toggleMenuItemAvailability (itemId, isAvailable) {
    const m = menuItems.get(Number(itemId));
    if (!m) return null;
    m.is_available = Number(isAvailable) ? 1 : 0;
    return { ...m };
  },

  async deleteMenuItem (itemId) {
    return menuItems.delete(Number(itemId));
  },

  async getAllFoodOrders () {
    return Array.from(foodOrders.values())
      .map((fo) => {
        const owner = fo.cid != null ? customers.get(Number(fo.cid)) : null;
        return {
          ...fo,
          guest_name: owner ? owner.fullname : (fo.guest_name || 'Guest'),
          guest_email: owner ? owner.email : (fo.guest_email || ''),
          items: fo.items.map((it) => ({ ...it }))
        };
      })
      .sort((a, b) => b.order_id - a.order_id);
  },

  async getFoodOrdersByCid (cid) {
    const id = Number(cid);
    return Array.from(foodOrders.values())
      .filter((fo) => fo.cid === id)
      .map((fo) => ({
        ...fo,
        items: fo.items.map((it) => ({ ...it }))
      }))
      .sort((a, b) => b.order_id - a.order_id);
  },

  async getFoodOrderById (orderId) {
    const fo = foodOrders.get(Number(orderId));
    if (!fo) return null;
    const owner = fo.cid != null ? customers.get(Number(fo.cid)) : null;
    return {
      ...fo,
      guest_name: owner ? owner.fullname : (fo.guest_name || 'Guest'),
      guest_email: owner ? owner.email : (fo.guest_email || ''),
      items: fo.items.map((it) => ({ ...it }))
    };
  },

  async createFoodOrder ({ booking_id = null, cid = null, room_number = '', service_type = 'ROOM_SERVICE', billing_mode = 'ROOM_BILL', subtotal, tax_amount, total_amount, notes = '', items = [] }) {
    const id = nextFoodOrderId++;
    const now = new Date().toISOString();
    const orderItems = items.map((it) => ({
      order_item_id: nextFoodOrderItemId++,
      order_id: id,
      item_id: it.item_id != null ? Number(it.item_id) : null,
      item_name: truncateUtf8Bytes(String(it.item_name || ''), 100),
      unit_price: round2(Number(it.unit_price)),
      quantity: Number(it.quantity),
      line_total: round2(Number(it.line_total))
    }));
    const owner = cid != null ? customers.get(Number(cid)) : null;
    const record = {
      order_id: id,
      booking_id: booking_id != null ? Number(booking_id) : null,
      cid: cid != null ? Number(cid) : null,
      guest_name: owner ? owner.fullname : 'Guest',
      guest_email: owner ? owner.email : '',
      room_number: String(room_number || ''),
      service_type: service_type === 'DINE_IN' ? 'DINE_IN' : 'ROOM_SERVICE',
      billing_mode: billing_mode === 'PAY_SEPARATELY' ? 'PAY_SEPARATELY' : 'ROOM_BILL',
      payment_status: 'UNPAID',
      posted_to_room: 0,
      status: 'PENDING',
      subtotal: round2(Number(subtotal)),
      tax_amount: round2(Number(tax_amount)),
      total_amount: round2(Number(total_amount)),
      notes: truncateUtf8Bytes(String(notes || '').trim(), 300),
      created_at: now,
      updated_at: now,
      items: orderItems
    };
    foodOrders.set(id, record);
    return {
      ...record,
      items: record.items.map((it) => ({ ...it }))
    };
  },

  async updateFoodOrderStatus (orderId, { status = null, payment_status = null } = {}) {
    const fo = foodOrders.get(Number(orderId));
    if (!fo) return { ok: false, error: 'Food order not found.' };

    const curStatus = String(fo.status || '').toUpperCase();
    let postedAmount = 0;

    if (status) {
      const nextStatus = String(status).toUpperCase().trim();
      if (!['PENDING', 'PREPARING', 'SERVED', 'CANCELLED'].includes(nextStatus)) {
        return { ok: false, error: 'Invalid order status.' };
      }
      if (curStatus === 'CANCELLED' && nextStatus !== 'CANCELLED') {
        return { ok: false, error: 'Cancelled orders cannot be reopened.' };
      }
      if (nextStatus === 'CANCELLED' && fo.posted_to_room === 1) {
        return { ok: false, error: 'This order is already posted to the room bill and cannot be cancelled.' };
      }
      if (curStatus === 'SERVED' && nextStatus !== 'SERVED') {
        return { ok: false, error: 'Served orders cannot be moved back.' };
      }
      fo.status = nextStatus;

      // Atomically and idempotently post ROOM_BILL order to the booking folio once when served
      if (nextStatus === 'SERVED' && fo.billing_mode === 'ROOM_BILL' && fo.posted_to_room === 0 && fo.booking_id != null) {
        const b = bookings.get(Number(fo.booking_id));
        if (b) {
          b.extra_charges = round2(Number(b.extra_charges || 0) + Number(fo.total_amount || 0));
          b.total_price = round2(Number(b.total_price || 0) + Number(fo.total_amount || 0));
          if (String(b.payment_status || '').toUpperCase() === 'PAID') {
            b.payment_status = 'PARTIAL';
          }
          fo.posted_to_room = 1;
          fo.payment_status = 'POSTED_TO_ROOM';
          postedAmount = Number(fo.total_amount || 0);
        }
      }
    }

    if (payment_status) {
      const nextPay = String(payment_status).toUpperCase().trim();
      if (!['UNPAID', 'PAID', 'REFUNDED'].includes(nextPay)) {
        return { ok: false, error: 'Invalid payment status.' };
      }
      if (fo.posted_to_room === 1) {
        return { ok: false, error: 'Room-billed orders are settled through the room booking folio.' };
      }
      if (fo.status === 'CANCELLED' && nextPay === 'PAID') {
        return { ok: false, error: 'Cancelled orders cannot be marked paid.' };
      }
      fo.payment_status = nextPay;
    }

    fo.updated_at = new Date().toISOString();
    return {
      ok: true,
      postedAmount,
      order: { ...fo, items: fo.items.map((it) => ({ ...it })) }
    };
  },

  async cancelCustomerFoodOrder (orderId, cid) {
    const fo = foodOrders.get(Number(orderId));
    if (!fo || fo.cid !== Number(cid)) {
      return { ok: false, error: 'Order not found.' };
    }
    if (String(fo.status).toUpperCase() !== 'PENDING') {
      return { ok: false, error: 'Only pending orders can be cancelled before preparation starts.' };
    }
    fo.status = 'CANCELLED';
    fo.updated_at = new Date().toISOString();
    return { ok: true, order: { ...fo, items: fo.items.map((it) => ({ ...it })) } };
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
    const [booked, maintenanceCount] = await Promise.all([
      active().countOverlappingBookings(label, startDate, endDate, excludeBookingId),
      active().getMaintenanceRoomCountByType(label)
    ]);
    const configuredTotal = Number(inventory[key] || 0);
    const operationalTotal = Math.max(0, configuredTotal - Number(maintenanceCount || 0));
    result[key] = {
      total: operationalTotal,
      configuredTotal,
      maintenance: Number(maintenanceCount || 0),
      booked,
      available: Math.max(0, operationalTotal - booked),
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
  getRooms: (...a) => active().getRooms(...a),
  getRoomById: (...a) => active().getRoomById(...a),
  getMaintenanceRoomCountByType: (...a) => active().getMaintenanceRoomCountByType(...a),
  updateRoomHousekeepingStatus: (...a) => active().updateRoomHousekeepingStatus(...a),
  setRoomConfig: (...a) => active().setRoomConfig(...a),
  getAllBookings: (...a) => active().getAllBookings(...a),
  getBookingsByCid: (...a) => active().getBookingsByCid(...a),
  getBookingById: (...a) => active().getBookingById(...a),
  findBookingByCidAndHash: (...a) => active().findBookingByCidAndHash(...a),
  countOverlappingBookings: (...a) => active().countOverlappingBookings(...a),
  createBooking: (...a) => active().createBooking(...a),
  getBookingStatus: (...a) => active().getBookingStatus(...a),
  updateBookingStatus: (...a) => active().updateBookingStatus(...a),
  checkInBooking: (...a) => active().checkInBooking(...a),
  swapBookingRoom: (...a) => active().swapBookingRoom(...a),
  checkOutBooking: (...a) => active().checkOutBooking(...a),
  recordPayment: (...a) => active().recordPayment(...a),
  getPaymentsByBookingId: (...a) => active().getPaymentsByBookingId(...a),
  getAllPayments: (...a) => active().getAllPayments(...a),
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
  hasReminderForBooking: (...a) => active().hasReminderForBooking(...a),
  getMenuItems: (...a) => active().getMenuItems(...a),
  getMenuItemById: (...a) => active().getMenuItemById(...a),
  saveMenuItem: (...a) => active().saveMenuItem(...a),
  toggleMenuItemAvailability: (...a) => active().toggleMenuItemAvailability(...a),
  deleteMenuItem: (...a) => active().deleteMenuItem(...a),
  getAllFoodOrders: (...a) => active().getAllFoodOrders(...a),
  getFoodOrdersByCid: (...a) => active().getFoodOrdersByCid(...a),
  getFoodOrderById: (...a) => active().getFoodOrderById(...a),
  createFoodOrder: (...a) => active().createFoodOrder(...a),
  updateFoodOrderStatus: (...a) => active().updateFoodOrderStatus(...a),
  cancelCustomerFoodOrder: (...a) => active().cancelCustomerFoodOrder(...a)
};
