'use strict';

const path = require('path');
const express = require('express');
const store = require('./src/store');
const mailer = require('./src/mailer');
const {
  escapeHtml,
  displayAlertV1,
  dateToday,
  localDateFromIso,
  isValidEmail,
  passwordError,
  parseIsoDate,
  diffDays,
  formatTime12h,
  effectiveStatus,
  round2,
  calculateBookingAmounts,
  toCsvCell,
  randomToken,
  safeTimingEqual
} = require('./src/helpers');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Security headers matching app/security.php
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// Lightweight in-memory session store
const SESSION_COOKIE = 'HOTEL_SID';
const sessions = new Map();

function parseCookies (cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function setSessionCookie (req, res, sid) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(sid)}`,
    'Path=/',
    'HttpOnly',
    isHttps ? 'SameSite=None' : 'SameSite=Lax'
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie (req, res) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    isHttps ? 'SameSite=None' : 'SameSite=Lax'
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', [
    attrs.join('; '),
    'is_admin=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ]);
}

app.use((req, res, next) => {
  const cookies = parseCookies(req.headers.cookie);
  let sid = cookies[SESSION_COOKIE];
  let session = sid && sessions.get(sid);

  if (!session) {
    sid = randomToken();
    session = {
      csrf_token: randomToken(),
      booking_token: randomToken()
    };
    sessions.set(sid, session);
    setSessionCookie(req, res, sid);
  }

  req.sessionId = sid;
  req.session = session;
  req.regenerateSession = () => {
    const oldData = { ...req.session };
    sessions.delete(req.sessionId);
    const newSid = randomToken();
    req.sessionId = newSid;
    req.session = oldData;
    sessions.set(newSid, req.session);
    setSessionCookie(req, res, newSid);
  };
  req.destroySession = () => {
    sessions.delete(req.sessionId);
    req.session = {};
    clearSessionCookie(req, res);
  };

  next();
});

// Security rules matching .htaccess (block config, lockfiles, SQL/log, and internal paths)
app.use((req, res, next) => {
  const reqPath = req.path || '/';
  if (
    /(?:^|\/)(?:\.data|\.git|db|tests|scripts|vendor|documentation|src|views)(?:\/|$)/i.test(reqPath) ||
    /(?:^|\/)(?:config\.php|composer\.(?:json|lock)|package(?:-lock)?\.json|\.env.*|\.htaccess|\.eslintrc.*|\.gitignore)$/i.test(reqPath) ||
    /\.(?:sql|log)$/i.test(reqPath)
  ) {
    return res.status(403).send('Access denied.');
  }
  next();
});

// Static public assets only
app.use('/assets', express.static(path.join(__dirname, 'assets')));
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));
app.use('/image', express.static(path.join(__dirname, 'image')));

async function isAdminSession (session) {
  if (!session || !Array.isArray(session.isAdmin) || session.isAdmin[1] !== 'true' || !session.accountEmail) {
    return false;
  }
  const c = await store.findCustomerByEmail(session.accountEmail);
  return Boolean(c && c.isadmin === 1);
}

async function getSessionCustomer (session) {
  if (!session || !session.accountEmail) return null;
  return store.findCustomerByEmail(session.accountEmail);
}

async function processExpiredPendingBookings () {
  const expiredBookings = await store.expirePastPendingBookings(dateToday(0));
  for (const b of expiredBookings) {
    const customer = await store.findCustomerByCid(b.cid);
    if (customer && customer.email) {
      await mailer.dispatchBookingEmail(store, 'BOOKING_EXPIRED', { customer, booking: b });
    }
  }
  return expiredBookings.length;
}

async function dispatchUpcomingReminders () {
  const todayStr = dateToday(0);
  const tomorrowStr = dateToday(1);
  const allBookings = await store.getAllBookings();
  let sentCount = 0;
  for (const b of allBookings) {
    if (String(b.status || '').toUpperCase() !== 'CONFIRMED') continue;
    if (b.start !== todayStr && b.start !== tomorrowStr) continue;
    const alreadySent = await store.hasReminderForBooking(b.id, b.start);
    if (alreadySent) continue;
    const customer = await store.findCustomerByCid(b.cid);
    if (!customer || !customer.email) continue;
    await mailer.dispatchBookingEmail(store, 'CHECKIN_REMINDER', { customer, booking: b });
    sentCount++;
  }
  return sentCount;
}

function requirePostCsrf (req, res, next) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).send('POST required.');
  }
  const token = req.get('X-CSRF-Token') || (req.body && req.body.csrf_token) || '';
  if (!req.session || !req.session.csrf_token || !safeTimingEqual(String(token), req.session.csrf_token)) {
    return res.status(403).send('Your session expired. Reload the page and try again.');
  }
  for (const [key, value] of Object.entries(req.body || {})) {
    if (Array.isArray(value)) {
      if (!['item', 'booking_id'].includes(key) || value.length > 1000) {
        return res.status(400).send('Invalid request fields.');
      }
      for (const id of value) {
        if (typeof id !== 'string' || !/^\d+$/.test(id) || Number(id) < 1) {
          return res.status(400).send('Invalid reservation selection.');
        }
      }
    }
  }
  next();
}

function requireAdmin (req, res, next) {
  requirePostCsrf(req, res, async () => {
    try {
      if (!(await isAdminSession(req.session))) {
        return res.status(403).send('Administrator access required.');
      }
      next();
    } catch (err) {
      next(err);
    }
  });
}

// ---------- Page Routes ----------

app.get(['/', '/index.php'], async (req, res, next) => {
  try {
    await processExpiredPendingBookings().catch((e) => console.warn('Expiry check error:', e.message));
    await dispatchUpcomingReminders().catch((e) => console.warn('Reminder check error:', e.message));

    const session = req.session;
    const adminFlag = await isAdminSession(session);
    let isSessionExists = false;
    let username = null;
    let customer = null;
    let cBookings = [];
    let isAdminState = [];

    if (session.authenticated) {
      customer = await getSessionCustomer(session);
      if (!customer) {
        req.destroySession();
      } else {
        username = customer.fullname || session.username;
        cBookings = await store.getBookingsByCid(customer.cid);
        isSessionExists = true;
        isAdminState = session.authenticated;
      }
    }

    if (session.isAdmin && session.username) {
      if (!adminFlag) {
        req.destroySession();
      } else {
        isSessionExists = true;
        username = session.username;
        isAdminState = session.isAdmin;
      }
    }

    const [roomPrices, roomInventory, settings, allReviews, customerEmails, menuItems, customerFoodOrders] = await Promise.all([
      store.getRoomPrices(),
      store.getRoomInventory(),
      store.getSettings(),
      store.getAllReviews(),
      customer ? store.getEmailLogsByCid(customer.cid) : Promise.resolve([]),
      store.getMenuItems(),
      customer ? store.getFoodOrdersByCid(customer.cid) : Promise.resolve([])
    ]);

    const reviewByBookingId = new Map(allReviews.map((rv) => [rv.booking_id, rv]));

    res.render('index', {
      csrfToken: session.csrf_token,
      bookingToken: session.booking_token,
      isSessionExists,
      isAdminSession: adminFlag,
      isAdminState,
      username,
      customer,
      cBookings,
      roomPrices,
      roomInventory,
      settings,
      reviews: allReviews,
      reviewByBookingId,
      customerEmails,
      menuItems,
      customerFoodOrders,
      smtpConfigured: mailer.isSmtpConfigured(),
      minStartDate: dateToday(0),
      minEndDate: dateToday(1),
      effectiveStatus,
      formatTime12h
    });
  } catch (err) {
    next(err);
  }
});

app.get(['/admin.php', '/admin'], async (req, res, next) => {
  try {
    if (!(await isAdminSession(req.session))) {
      return res.redirect('/index.php');
    }

    await processExpiredPendingBookings().catch((e) => console.warn('Expiry check error:', e.message));
    await dispatchUpcomingReminders().catch((e) => console.warn('Reminder check error:', e.message));

    const [allBookings, allCustomer, roomPrices, roomInventory, settings, allReviews, allEmailLogs, allRooms, allPayments, menuItems, allFoodOrders] = await Promise.all([
      store.getAllBookings(),
      store.getAllCustomers(),
      store.getRoomPrices(),
      store.getRoomInventory(),
      store.getSettings(),
      store.getAllReviews(),
      store.getAllEmailLogs(),
      store.getRooms(),
      store.getAllPayments(),
      store.getMenuItems(),
      store.getAllFoodOrders()
    ]);

    const customerMap = new Map(allCustomer.map((c) => [c.cid, c]));
    const bookingMap = new Map(allBookings.map((b) => [b.id, b]));
    const today = dateToday(0);

    let pendingReservation = 0;
    let confirmedReservation = 0;
    let checkedInReservation = 0;
    let checkedOutReservation = 0;
    let cancelledReservation = 0;
    let expiredReservation = 0;
    let confirmedRevenue = 0;
    let checkInsToday = 0;
    let checkOutsToday = 0;

    for (const b of allBookings) {
      const st = String(b.status || '').toUpperCase();
      if (st === 'PENDING') pendingReservation++;
      else if (st === 'CONFIRMED') {
        confirmedReservation++;
        confirmedRevenue = round2(confirmedRevenue + Number(b.total_price || 0));
        if (b.start === today) checkInsToday++;
      } else if (st === 'CHECKED_IN') {
        checkedInReservation++;
        confirmedRevenue = round2(confirmedRevenue + Number(b.total_price || 0));
        if ((b.checked_in_at && localDateFromIso(b.checked_in_at) === today) || b.start === today) checkInsToday++;
        if (b.end === today) checkOutsToday++;
      } else if (st === 'CHECKED_OUT') {
        checkedOutReservation++;
        confirmedRevenue = round2(confirmedRevenue + Number(b.total_price || 0));
        if (b.checked_out_at && localDateFromIso(b.checked_out_at) === today) checkOutsToday++;
      } else if (st === 'CANCELLED') cancelledReservation++;
      else if (st === 'EXPIRED') expiredReservation++;
    }

    let availableRoomsCount = 0;
    let occupiedRoomsCount = 0;
    let cleaningRoomsCount = 0;
    let maintenanceRoomsCount = 0;
    for (const rm of allRooms) {
      const hk = String(rm.housekeeping_status || '').toUpperCase();
      if (hk === 'AVAILABLE') availableRoomsCount++;
      else if (hk === 'OCCUPIED') occupiedRoomsCount++;
      else if (hk === 'NEEDS_CLEANING') cleaningRoomsCount++;
      else if (hk === 'MAINTENANCE') maintenanceRoomsCount++;
    }

    let pendingFoodOrders = 0;
    let restaurantRevenueToday = 0;
    let totalRestaurantRevenue = 0;
    let unpostedRestaurantRevenue = 0;
    for (const fo of allFoodOrders) {
      const fSt = String(fo.status || '').toUpperCase();
      if (fSt === 'PENDING' || fSt === 'PREPARING') pendingFoodOrders++;
      if (fSt !== 'CANCELLED') {
        const amt = Number(fo.total_amount || 0);
        totalRestaurantRevenue = round2(totalRestaurantRevenue + amt);
        if (String(fo.billing_mode || '').toUpperCase() !== 'ROOM_BILL' || String(fo.payment_status || '').toUpperCase() !== 'POSTED_TO_ROOM') {
          unpostedRestaurantRevenue = round2(unpostedRestaurantRevenue + amt);
        }
        if (fo.created_at && localDateFromIso(fo.created_at) === today) {
          restaurantRevenueToday = round2(restaurantRevenueToday + amt);
        }
      }
    }

    // Build real analytics payload for Overview trading charts & pie charts
    const dayKeys = [];
    for (let i = 29; i >= 0; i--) {
      dayKeys.push(dateToday(-i));
    }
    const dayBuckets = new Map();
    for (const d of dayKeys) {
      dayBuckets.set(d, {
        date: d,
        roomRevenue: 0,
        diningRevenue: 0,
        collectedRevenue: 0,
        bookingsCount: 0,
        ordersCount: 0
      });
    }

    const roomTypeStats = {
      Deluxe: { type: 'Deluxe', revenue: 0, count: 0 },
      Double: { type: 'Double', revenue: 0, count: 0 },
      Single: { type: 'Single', revenue: 0, count: 0 }
    };
    let totalExtraCharges = 0;
    let activeStaysCount = 0;
    let revenueBookingsCount = 0;
    let roomOnlyRevenueTotal = 0;
    let totalCollectedPayments = 0;
    const paymentMethodTotals = new Map();

    const bookingDateKey = (b) => {
      if (b.booked_date && /^\d{4}-\d{2}-\d{2}$/.test(String(b.booked_date))) {
        return String(b.booked_date);
      }
      if (b.timestamp) {
        const ld = localDateFromIso(b.timestamp);
        if (ld) return ld;
      }
      return b.start && /^\d{4}-\d{2}-\d{2}$/.test(String(b.start)) ? String(b.start) : today;
    };

    for (const b of allBookings) {
      const st = String(b.status || '').toUpperCase();
      const bKey = bookingDateKey(b);
      const bucket = dayBuckets.get(bKey);
      if (bucket) bucket.bookingsCount += 1;

      if (st === 'CONFIRMED' || st === 'CHECKED_IN' || st === 'CHECKED_OUT') {
        revenueBookingsCount += 1;
        if (st === 'CONFIRMED' || st === 'CHECKED_IN') activeStaysCount += 1;
        const tot = Number(b.total_price || 0);
        const extra = Number(b.extra_charges || 0);
        const roomOnly = Math.max(0, round2(tot - extra));
        roomOnlyRevenueTotal = round2(roomOnlyRevenueTotal + roomOnly);
        totalExtraCharges = round2(totalExtraCharges + extra);

        const rawType = String(b.type || 'Single');
        const normType = /deluxe/i.test(rawType) ? 'Deluxe' : (/double/i.test(rawType) ? 'Double' : 'Single');
        roomTypeStats[normType].revenue = round2(roomTypeStats[normType].revenue + tot);
        roomTypeStats[normType].count += 1;

        if (bucket) {
          bucket.roomRevenue = round2(bucket.roomRevenue + roomOnly);
        }
      }
    }

    for (const fo of allFoodOrders) {
      const fSt = String(fo.status || '').toUpperCase();
      if (fSt === 'CANCELLED') continue;
      const fKey = fo.created_at ? localDateFromIso(fo.created_at) : today;
      const bucket = dayBuckets.get(fKey);
      if (bucket) {
        bucket.diningRevenue = round2(bucket.diningRevenue + Number(fo.total_amount || 0));
        bucket.ordersCount += 1;
      }
    }

    for (const p of allPayments) {
      const pSt = String(p.status || '').toUpperCase();
      if (pSt !== 'PAID' && pSt !== 'PARTIAL') continue;
      const amt = Number(p.amount || 0);
      totalCollectedPayments = round2(totalCollectedPayments + amt);
      const method = String(p.method || 'OTHER').toUpperCase();
      paymentMethodTotals.set(method, round2((paymentMethodTotals.get(method) || 0) + amt));
      const pKey = p.paid_at ? localDateFromIso(p.paid_at) : today;
      const bucket = dayBuckets.get(pKey);
      if (bucket) {
        bucket.collectedRevenue = round2(bucket.collectedRevenue + amt);
      }
    }

    // Also include bookings/orders older than 30 days into cumulative baseline
    const firstDayKey = dayKeys[0];
    let baselineRoom = 0;
    let baselineDining = 0;
    let baselineCollected = 0;
    for (const b of allBookings) {
      const st = String(b.status || '').toUpperCase();
      if (st !== 'CONFIRMED' && st !== 'CHECKED_IN' && st !== 'CHECKED_OUT') continue;
      if (bookingDateKey(b) < firstDayKey) {
        baselineRoom = round2(baselineRoom + Math.max(0, Number(b.total_price || 0) - Number(b.extra_charges || 0)));
      }
    }
    for (const fo of allFoodOrders) {
      if (String(fo.status || '').toUpperCase() === 'CANCELLED') continue;
      const fKey = fo.created_at ? localDateFromIso(fo.created_at) : today;
      if (fKey < firstDayKey) {
        baselineDining = round2(baselineDining + Number(fo.total_amount || 0));
      }
    }
    for (const p of allPayments) {
      const pSt = String(p.status || '').toUpperCase();
      if (pSt !== 'PAID' && pSt !== 'PARTIAL') continue;
      const pKey = p.paid_at ? localDateFromIso(p.paid_at) : today;
      if (pKey < firstDayKey) {
        baselineCollected = round2(baselineCollected + Number(p.amount || 0));
      }
    }

    const totalCombinedRevenue = round2(confirmedRevenue + unpostedRestaurantRevenue);
    const outstandingBalance = Math.max(0, round2(confirmedRevenue - totalCollectedPayments));
    const collectionRate = confirmedRevenue > 0 ? Math.min(100, Math.round((totalCollectedPayments / confirmedRevenue) * 100)) : 0;
    const avgBookingValue = revenueBookingsCount > 0 ? round2(confirmedRevenue / revenueBookingsCount) : 0;
    const totalRoomsCount = allRooms.length || 0;
    const occupancyRate = totalRoomsCount > 0 ? Math.round((occupiedRoomsCount / totalRoomsCount) * 100) : 0;

    const overviewAnalytics = {
      today,
      series: dayKeys.map((d) => dayBuckets.get(d)),
      baselines: {
        room: baselineRoom,
        dining: baselineDining,
        collected: baselineCollected
      },
      summary: {
        totalCombinedRevenue,
        confirmedRevenue,
        roomOnlyRevenue: roomOnlyRevenueTotal,
        totalExtraCharges,
        totalRestaurantRevenue,
        restaurantRevenueToday,
        totalCollectedPayments,
        outstandingBalance,
        collectionRate,
        avgBookingValue,
        revenueBookingsCount,
        activeStaysCount,
        occupancyRate,
        totalRoomsCount,
        pendingFoodOrders
      },
      roomTypeMix: [
        roomTypeStats.Deluxe,
        roomTypeStats.Double,
        roomTypeStats.Single
      ],
      statusMix: [
        { key: 'confirmed', label: 'Confirmed', count: confirmedReservation, color: '#0d9488' },
        { key: 'checked in', label: 'Checked In', count: checkedInReservation, color: '#2563eb' },
        { key: 'checked out', label: 'Checked Out', count: checkedOutReservation, color: '#475569' },
        { key: 'pending', label: 'Pending', count: pendingReservation, color: '#d97706' },
        { key: 'cancelled', label: 'Cancelled', count: cancelledReservation, color: '#dc2626' },
        { key: 'expired', label: 'Expired', count: expiredReservation, color: '#94a3b8' }
      ],
      housekeepingMix: [
        { key: 'AVAILABLE', label: 'Available', count: availableRoomsCount, color: '#16a34a' },
        { key: 'OCCUPIED', label: 'Occupied', count: occupiedRoomsCount, color: '#2563eb' },
        { key: 'NEEDS_CLEANING', label: 'Needs Cleaning', count: cleaningRoomsCount, color: '#d97706' },
        { key: 'MAINTENANCE', label: 'Maintenance', count: maintenanceRoomsCount, color: '#64748b' }
      ],
      paymentMethods: Array.from(paymentMethodTotals.entries())
        .map(([method, amount]) => ({ method, amount }))
        .sort((a, b) => b.amount - a.amount)
    };

    res.render('admin', {
      csrfToken: req.session.csrf_token,
      isSessionExists: true,
      isAdmin: true,
      username: req.session.username,
      allBookings,
      allCustomer,
      customerMap,
      bookingMap,
      allRooms,
      availableRoomsCount,
      occupiedRoomsCount,
      cleaningRoomsCount,
      maintenanceRoomsCount,
      totalCustomers: allCustomer.length,
      totalReservations: allBookings.length,
      pendingReservation,
      confirmedReservation,
      checkedInReservation,
      checkedOutReservation,
      cancelledReservation,
      expiredReservation,
      confirmedRevenue,
      checkInsToday,
      checkOutsToday,
      todayStr: today,
      roomPrices,
      roomInventory,
      settings,
      allReviews,
      allEmailLogs,
      allPayments,
      menuItems,
      allFoodOrders,
      pendingFoodOrders,
      restaurantRevenueToday,
      totalRestaurantRevenue,
      overviewAnalytics,
      smtpConfigured: mailer.isSmtpConfigured(),
      effectiveStatus,
      diffDays,
      formatTime12h
    });
  } catch (err) {
    next(err);
  }
});

app.get(['/sign-in.php', '/sign-in'], async (req, res, next) => {
  try {
    if (req.session.authenticated || (await isAdminSession(req.session))) {
      return res.redirect('/index.php');
    }
    res.render('sign-in', { csrfToken: req.session.csrf_token });
  } catch (err) {
    next(err);
  }
});

app.get(['/register.php', '/register'], async (req, res, next) => {
  try {
    if (req.session.authenticated || (await isAdminSession(req.session))) {
      return res.redirect('/index.php');
    }
    res.render('register', { csrfToken: req.session.csrf_token });
  } catch (err) {
    next(err);
  }
});

app.get(['/setup.php', '/setup'], async (req, res, next) => {
  try {
    res.render('setup', {
      csrfToken: req.session.csrf_token,
      locked: await store.hasAdminAccount(),
      message: ''
    });
  } catch (err) {
    next(err);
  }
});

app.post(['/setup.php', '/setup'], requirePostCsrf, async (req, res, next) => {
  try {
    if (await store.hasAdminAccount()) {
      return res.render('setup', {
        csrfToken: req.session.csrf_token,
        locked: true,
        message: 'An administrator already exists. Setup is locked.'
      });
    }
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim();
    const password = String(req.body.password || '');
    if (!name || [...name].length > 100 || !isValidEmail(email) || passwordError(password) !== null) {
      return res.render('setup', {
        csrfToken: req.session.csrf_token,
        locked: false,
        message: 'Enter a name, valid email, and password of at least 8 characters (maximum 72 UTF-8 bytes).'
      });
    }
    if (await store.findCustomerByEmail(email)) {
      return res.render('setup', {
        csrfToken: req.session.csrf_token,
        locked: false,
        message: 'Could not create the account. An account with that email already exists.'
      });
    }
    await store.createCustomer({
      fullname: name,
      email,
      passwordHash: store.hashPassword(password),
      phone: '',
      isadmin: 1
    });
    res.render('setup', {
      csrfToken: req.session.csrf_token,
      locked: true,
      message: 'Administrator created. Sign in with the email and password you just chose.'
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Public Availability & Pricing Routes ----------

app.get('/app/get_room_prices.php', async (req, res, next) => {
  try {
    res.json(await store.getRoomPrices());
  } catch (err) {
    next(err);
  }
});

app.get(['/app/availability.php', '/api/availability'], async (req, res, next) => {
  try {
    const startRaw = typeof req.query.start === 'string' ? req.query.start : '';
    const endRaw = typeof req.query.end === 'string' ? req.query.end : '';
    const startDt = parseIsoDate(startRaw);
    const endDt = parseIsoDate(endRaw);
    const todayStr = dateToday(0);

    if (!startDt || !endDt || startRaw < todayStr || endRaw <= startRaw) {
      return res.status(400).json({ error: 'Check-in cannot be in the past and check-out must be after check-in.' });
    }
    const nights = diffDays(startRaw, endRaw);
    if (nights > 365) {
      return res.status(400).json({ error: 'Stay period cannot exceed 365 nights.' });
    }

    let excludeBookingId = null;
    if (req.query.excludeBookingId) {
      const candidateId = parseInt(String(req.query.excludeBookingId), 10);
      const sessionCust = await getSessionCustomer(req.session);
      if (candidateId > 0 && sessionCust) {
        const existing = await store.getBookingById(candidateId);
        if (existing && existing.cid === sessionCust.cid) {
          excludeBookingId = candidateId;
        }
      }
    }

    await processExpiredPendingBookings().catch((e) => console.warn('Expiry check error:', e.message));
    const { rooms, settings } = await store.getAvailability(startRaw, endRaw, excludeBookingId);
    const enriched = {};
    for (const [key, label] of [['deluxe', 'Deluxe'], ['double', 'Double'], ['single', 'Single']]) {
      const item = rooms[key];
      enriched[key] = {
        ...item,
        estimate: calculateBookingAmounts({
          type: label,
          rate: item.price,
          nights,
          settings
        })
      };
    }

    res.json({
      start: startRaw,
      end: endRaw,
      nights,
      settings,
      rooms: enriched
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Auth & Customer API Routes ----------

app.post('/logout.php', requirePostCsrf, (req, res) => {
  req.destroySession();
  res.send('Signed out.');
});

app.post('/app/process_login.php', requirePostCsrf, async (req, res, next) => {
  try {
    if (!req.body || req.body.submitBtn === undefined) {
      return res.send('');
    }

    let errors = '';
    const emailInput = String(req.body.email || '').trim();
    const passwordInput = String(req.body.password || '');

    if (!emailInput) {
      errors += displayAlertV1('Email address is required.', 'warning');
    } else if (!isValidEmail(emailInput)) {
      errors += displayAlertV1('Please enter a valid email address.', 'warning');
    }

    if (!passwordInput) {
      errors += displayAlertV1('Password is required.', 'warning');
    } else if (Buffer.byteLength(passwordInput, 'utf8') > 72 || passwordInput.includes('\0')) {
      errors += displayAlertV1('Invalid email or password. Please try again.', 'danger');
    }

    if (errors) {
      return res.send(errors);
    }

    const customer = await store.findCustomerByEmail(emailInput);
    if (!customer || !store.verifyPassword(passwordInput, customer.password)) {
      return res.send(displayAlertV1('Invalid email or password. Please try again.', 'danger'));
    }

    req.regenerateSession();
    req.session.booking_token = randomToken();
    delete req.session.isAdmin;
    delete req.session.authenticated;
    delete req.session.phoneNumber;

    if (customer.isadmin === 1) {
      req.session.username = customer.email;
      req.session.accountEmail = customer.email;
      req.session.isAdmin = [1, 'true'];
      return res.json(req.session.isAdmin);
    }

    const displayName = customer.fullname || customer.email.slice(0, customer.email.indexOf('@'));
    req.session.username = displayName;
    req.session.accountEmail = customer.email;
    req.session.authenticated = [1, 'false'];
    if (customer.phone) {
      req.session.phoneNumber = customer.phone;
    }
    return res.json(req.session.authenticated);
  } catch (err) {
    next(err);
  }
});

app.post('/app/process_registration.php', requirePostCsrf, async (req, res, next) => {
  try {
    if (!req.body || req.body.submitBtn === undefined) {
      return res.send('');
    }

    let errors = '';
    const fullName = String(req.body.fullName || '').trim();
    const email = String(req.body.email || '').trim();
    const phone = String(req.body.phoneNumber || '').trim();
    const password = String(req.body.password || '');
    const password2 = String(req.body.password2 || '');

    if (!fullName || [...fullName].length > 100) {
      errors += displayAlertV1('Enter a full name of 1–100 characters.', 'warning');
    }
    if (Buffer.byteLength(email, 'utf8') > 120 || [...phone].length > 25) {
      errors += displayAlertV1('Email must be at most 120 bytes and phone at most 25 characters.', 'warning');
    }
    if (!email) {
      errors += displayAlertV1('Email address is required.', 'warning');
    } else if (!isValidEmail(email)) {
      errors += displayAlertV1('Please enter a valid email address.', 'warning');
    }

    const pwdErr = !password ? 'Password is required.' : passwordError(password);
    if (pwdErr) {
      errors += displayAlertV1(pwdErr, 'warning');
    }
    if (!password2) {
      errors += displayAlertV1('Please confirm your password.', 'warning');
    } else if (password && password !== password2) {
      errors += displayAlertV1('Passwords do not match.', 'warning');
    }

    if (errors) {
      return res.send(errors);
    }

    if (await store.findCustomerByEmail(email)) {
      return res.send(displayAlertV1('Email already registered.', 'info'));
    }

    await store.createCustomer({
      fullname: fullName,
      email,
      passwordHash: store.hashPassword(password),
      phone,
      isadmin: 0
    });

    return res.send(displayAlertV1('You have successfully registered! You can now login.', 'info'));
  } catch (err) {
    next(err);
  }
});

app.post('/app/process_reservation.php', requirePostCsrf, async (req, res, next) => {
  const sendBooking = (success, message, extra = {}) => {
    return res.json({
      success: success ? 'true' : 'false',
      response: displayAlertV1(escapeHtml(message), success ? 'success' : 'danger'),
      ...extra
    });
  };

  try {
    const customer = await getSessionCustomer(req.session);
    if ((await isAdminSession(req.session)) || !req.session.authenticated || !customer) {
      return sendBooking(false, 'Sign in with a customer account to reserve a room.');
    }

    const bookingToken = String(req.body.bookingToken || '');
    if (!/^[a-f0-9]{64}$/.test(bookingToken)) {
      return sendBooking(false, 'Reload the reservation form before submitting.');
    }

    const retry = await store.findBookingByCidAndHash(customer.cid, bookingToken);
    if (retry) {
      return sendBooking(
        true,
        `Reservation #${retry.id} is already saved for ${retry.nights} night(s). Total: Rs. ${Number(retry.total_price).toFixed(2)}. View My Reservations for its current status.`
      );
    }

    if (!safeTimingEqual(req.session.booking_token || '', bookingToken)) {
      return sendBooking(false, 'This reservation form expired. Reload the page and try again.');
    }

    const startRaw = typeof req.body.start === 'string' ? req.body.start : '';
    const endRaw = typeof req.body.end === 'string' ? req.body.end : '';
    const startDt = parseIsoDate(startRaw);
    const endDt = parseIsoDate(endRaw);
    if (!startDt || !endDt) {
      return sendBooking(false, 'Enter valid check-in and check-out dates.');
    }

    const todayStr = dateToday(0);
    if (startRaw < todayStr || endRaw <= startRaw) {
      return sendBooking(false, 'Check-in cannot be in the past and check-out must be after check-in.');
    }

    const nights = diffDays(startRaw, endRaw);
    if (nights > 365) {
      return sendBooking(false, 'A reservation cannot exceed 365 nights.');
    }

    const type = String(req.body.type || '');
    const requirement = String(req.body.requirement || 'no preference');
    const adults = Number(req.body.adults);
    const children = req.body.children === undefined || req.body.children === '' ? 0 : Number(req.body.children);
    const requests = typeof req.body.requests === 'string' ? req.body.requests.trim() : '';

    if (
      !['Single', 'Double', 'Deluxe'].includes(type) ||
      !['no preference', 'non smoking', 'smoking'].includes(requirement) ||
      !Number.isInteger(adults) || adults < 1 || adults > 4 ||
      !Number.isInteger(children) || children < 0 || children > 4 ||
      [...requests].length > 500
    ) {
      return sendBooking(false, 'Check the room type, guests and special requests (maximum 500 characters).');
    }

    const [prices, availability, settings] = await Promise.all([
      store.getRoomPrices(),
      store.getAvailability(startRaw, endRaw),
      store.getSettings()
    ]);

    const key = type.toLowerCase();
    const rate = prices[key];
    if (!rate || rate <= 0) {
      return sendBooking(false, 'The room price is unavailable. Please contact the hotel.');
    }

    const availInfo = availability.rooms && availability.rooms[key];
    if (!availInfo || availInfo.available <= 0) {
      return sendBooking(false, `No ${type} rooms are available for ${startRaw} to ${endRaw}. Please choose another room type or date range.`);
    }

    const amounts = calculateBookingAmounts({ type, rate, nights, settings });
    const saved = await store.createBooking({
      cid: customer.cid,
      start: startRaw,
      end: endRaw,
      type,
      requirement,
      adults,
      children,
      requests,
      hash: bookingToken,
      nights,
      base_amount: amounts.baseAmount,
      discount_amount: amounts.discountAmount,
      tax_amount: amounts.taxAmount,
      total_price: amounts.totalPrice,
      booked_date: todayStr
    });

    await mailer.dispatchBookingEmail(store, 'BOOKING_CREATED', { customer, booking: saved });

    req.session.booking_token = randomToken();
    return sendBooking(
      true,
      `Reservation #${saved.id} saved for ${nights} night(s). Total: Rs. ${amounts.totalPrice.toFixed(2)}. A confirmation email has been queued for ${customer.email}. Reload the page to view it in My Reservations.`,
      { bookingToken: req.session.booking_token }
    );
  } catch (err) {
    next(err);
  }
});

app.post('/app/cancel_booking.php', requirePostCsrf, async (req, res, next) => {
  try {
    const customer = await getSessionCustomer(req.session);
    if ((await isAdminSession(req.session)) || !req.session.authenticated || !customer) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Sign in with a customer account to manage your reservations.', 'danger')
      });
    }

    const bookingId = parseInt(req.body.bookingId, 10) || 0;
    if (bookingId <= 0) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Invalid reservation ID.', 'danger')
      });
    }

    await processExpiredPendingBookings().catch((e) => console.warn('Expiry check error:', e.message));

    const booking = await store.getBookingById(bookingId);
    if (!booking || booking.cid !== customer.cid) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Reservation not found.', 'danger')
      });
    }

    if (String(booking.status).toUpperCase() !== 'PENDING') {
      return res.json({
        success: 'false',
        response: displayAlertV1('Only pending reservations can be cancelled directly. Please contact the hotel for assistance.', 'warning')
      });
    }

    await store.updateBookingStatus(bookingId, 'CANCELLED');
    await mailer.dispatchBookingEmail(store, 'BOOKING_CANCELLED', {
      customer,
      booking: { ...booking, status: 'CANCELLED' }
    });
    return res.json({
      success: 'true',
      response: displayAlertV1(`Reservation #${bookingId} has been cancelled and a confirmation email was sent to ${escapeHtml(customer.email)}. This page will reload.`, 'info')
    });
  } catch (err) {
    next(err);
  }
});

app.post('/app/modify_booking.php', requirePostCsrf, async (req, res, next) => {
  try {
    const customer = await getSessionCustomer(req.session);
    if ((await isAdminSession(req.session)) || !req.session.authenticated || !customer) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Sign in with a customer account to modify reservations.', 'danger')
      });
    }

    await processExpiredPendingBookings().catch((e) => console.warn('Expiry check error:', e.message));

    const bookingId = parseInt(req.body.bookingId, 10) || 0;
    const booking = bookingId > 0 ? await store.getBookingById(bookingId) : null;
    if (!booking || booking.cid !== customer.cid) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Reservation not found.', 'danger')
      });
    }

    const statusUpper = String(booking.status || '').toUpperCase();
    const todayStr = dateToday(0);
    const canModify = statusUpper === 'PENDING' || (statusUpper === 'CONFIRMED' && todayStr < booking.start);
    if (!canModify) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Only pending reservations or upcoming confirmed stays before check-in day can be modified.', 'warning')
      });
    }

    const startRaw = typeof req.body.start === 'string' ? req.body.start.trim() : '';
    const endRaw = typeof req.body.end === 'string' ? req.body.end.trim() : '';
    const startDt = parseIsoDate(startRaw);
    const endDt = parseIsoDate(endRaw);
    if (!startDt || !endDt || startRaw < todayStr || endRaw <= startRaw) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Check-in cannot be in the past and check-out must be after check-in.', 'warning')
      });
    }
    if (startRaw === booking.start && endRaw === booking.end) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Stay dates are unchanged. Please choose a different check-in or check-out date.', 'info')
      });
    }

    const nights = diffDays(startRaw, endRaw);
    if (nights > 365) {
      return res.json({
        success: 'false',
        response: displayAlertV1('A reservation cannot exceed 365 nights.', 'warning')
      });
    }

    const [prices, availability, settings] = await Promise.all([
      store.getRoomPrices(),
      store.getAvailability(startRaw, endRaw, booking.id),
      store.getSettings()
    ]);

    const key = String(booking.type || '').toLowerCase();
    const rate = prices[key];
    const availInfo = availability.rooms && availability.rooms[key];
    if (!rate || rate <= 0) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Room pricing is unavailable right now.', 'danger')
      });
    }
    if (!availInfo || availInfo.available <= 0) {
      return res.json({
        success: 'false',
        response: displayAlertV1(`No ${escapeHtml(booking.type)} rooms are available for ${escapeHtml(startRaw)} to ${escapeHtml(endRaw)}.`, 'danger')
      });
    }

    const amounts = calculateBookingAmounts({ type: booking.type, rate, nights, settings });
    await store.updateBookingDates(bookingId, {
      start: startRaw,
      end: endRaw,
      nights,
      base_amount: amounts.baseAmount,
      discount_amount: amounts.discountAmount,
      tax_amount: amounts.taxAmount,
      total_price: amounts.totalPrice
    });

    const adjustedTotal = round2(amounts.totalPrice + Number(booking.extra_charges || 0));
    const updatedBooking = {
      ...booking,
      start: startRaw,
      end: endRaw,
      nights,
      base_amount: amounts.baseAmount,
      discount_amount: amounts.discountAmount,
      tax_amount: amounts.taxAmount,
      total_price: adjustedTotal
    };
    await mailer.dispatchBookingEmail(store, 'BOOKING_MODIFIED', { customer, booking: updatedBooking });

    return res.json({
      success: 'true',
      response: displayAlertV1(
        `Reservation #${bookingId} updated to ${escapeHtml(startRaw)} – ${escapeHtml(endRaw)} (${nights} night(s), new total Rs. ${adjustedTotal.toFixed(2)}). This page will reload.`,
        'success'
      )
    });
  } catch (err) {
    next(err);
  }
});

app.post('/app/submit_review.php', requirePostCsrf, async (req, res, next) => {
  try {
    const customer = await getSessionCustomer(req.session);
    if ((await isAdminSession(req.session)) || !req.session.authenticated || !customer) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Sign in with a customer account to submit a review.', 'danger')
      });
    }

    const bookingId = parseInt(req.body.bookingId, 10) || 0;
    const booking = bookingId > 0 ? await store.getBookingById(bookingId) : null;
    if (!booking || booking.cid !== customer.cid) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Reservation not found.', 'danger')
      });
    }

    if (effectiveStatus(booking.status, booking.start, booking.end) !== 'CHECKED OUT') {
      return res.json({
        success: 'false',
        response: displayAlertV1('Post-stay reviews can only be submitted after check-out.', 'warning')
      });
    }

    const rating = parseInt(req.body.rating, 10);
    const title = String(req.body.title || '').trim();
    const comment = String(req.body.comment || '').trim();

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Please select a rating between 1 and 5 stars.', 'warning')
      });
    }
    if (!title || [...title].length > 120 || !comment || [...comment].length < 5 || [...comment].length > 500) {
      return res.json({
        success: 'false',
        response: displayAlertV1('Enter a review title (1–120 characters) and comment (5–500 characters).', 'warning')
      });
    }

    await store.createOrUpdateReview({
      booking_id: bookingId,
      cid: customer.cid,
      guest_name: customer.fullname,
      room_type: booking.type,
      rating,
      title,
      comment
    });

    return res.json({
      success: 'true',
      response: displayAlertV1(`Thank you for reviewing Reservation #${bookingId}! This page will reload.`, 'success')
    });
  } catch (err) {
    next(err);
  }
});

app.post('/app/process_update_profile.php', requirePostCsrf, async (req, res, next) => {
  try {
    if (!req.session.authenticated || req.session.authenticated[1] !== 'false') {
      return res.json({
        success: 'false',
        response: displayAlertV1('Session expired. Please log in again.', 'danger')
      });
    }

    if (!req.body || req.body.submitBtn === undefined) {
      return res.json({ success: 'false', response: '' });
    }

    let errors = '';
    const fullName = String(req.body.fullName || '').trim();
    const phone = String(req.body.phone || '').trim();
    const email = req.session.accountEmail || '';
    const customer = await getSessionCustomer(req.session);
    const newPwd = String(req.body.newPassword || '');

    if (!fullName || [...fullName].length > 100 || [...phone].length > 25) {
      errors += displayAlertV1('Enter a name of 1–100 characters and phone of at most 25 characters.', 'warning');
    }
    if (!email || !isValidEmail(email)) {
      errors += displayAlertV1('A valid email address is required.', 'warning');
    }
    if (!customer || customer.cid <= 0) {
      errors += displayAlertV1('Invalid session. Please log in again.', 'danger');
    }

    let newPasswordHash = null;
    if (newPwd !== '') {
      const pwdErr = passwordError(newPwd);
      if (pwdErr) {
        errors += displayAlertV1(pwdErr, 'warning');
      } else if (newPwd !== String(req.body.newPasswordConfirm || '')) {
        errors += displayAlertV1('New passwords do not match.', 'warning');
      } else if (!customer || !store.verifyPassword(String(req.body.currentPassword || ''), customer.password)) {
        errors += displayAlertV1('Your current password is incorrect.', 'warning');
      } else {
        newPasswordHash = store.hashPassword(newPwd);
      }
    }

    if (errors) {
      return res.json({ success: 'false', response: errors });
    }

    const updated = await store.updateCustomer(customer.cid, {
      fullname: fullName,
      phone,
      passwordHash: newPasswordHash
    });
    if (!updated) {
      return res.json({
        success: 'false',
        response: displayAlertV1('A server error occurred. Please try again later.', 'danger')
      });
    }

    req.session.username = fullName;
    req.session.phoneNumber = phone;
    if (newPasswordHash) {
      req.regenerateSession();
    }

    return res.json({
      success: 'true',
      response: displayAlertV1('You have successfully updated your profile!', 'success')
    });
  } catch (err) {
    next(err);
  }
});

// ---------- Admin API Routes ----------

app.post('/app/admin/manage_reservation.php', requireAdmin, async (req, res, next) => {
  try {
    await processExpiredPendingBookings().catch((e) => console.warn('Expiry check error:', e.message));
    const items = Array.isArray(req.body.item) ? req.body.item : [];

    if (req.body.confirm !== undefined) {
      if (items.length === 0) {
        return res.send(displayAlertV1('No reservations selected.', 'warning'));
      }
      const inventory = await store.getRoomInventory();
      const todayStr = dateToday(0);
      let alreadyConfirmed = 0;
      let expiredSkipped = 0;
      let successCount = 0;
      let fullCount = 0;
      let errorCount = 0;

      for (const id of items) {
        const booking = await store.getBookingById(id);
        if (!booking) {
          errorCount++;
          continue;
        }
        const current = String(booking.status || '').toUpperCase();
        if (current === 'CONFIRMED' || current === 'CHECKED_IN' || current === 'CHECKED_OUT') {
          alreadyConfirmed++;
          continue;
        }
        if (current === 'EXPIRED' || (booking.end && todayStr > booking.end)) {
          expiredSkipped++;
          continue;
        }
        if (current === 'CANCELLED') {
          const typeKey = String(booking.type || '').toLowerCase();
          const [overlap, maint] = await Promise.all([
            store.countOverlappingBookings(booking.type, booking.start, booking.end, booking.id),
            store.getMaintenanceRoomCountByType(booking.type)
          ]);
          const cap = Math.max(0, Number(inventory[typeKey] || 0) - Number(maint || 0));
          if (overlap >= cap) {
            fullCount++;
            continue;
          }
        }
        if (await store.updateBookingStatus(id, 'CONFIRMED')) {
          successCount++;
          const owner = await store.findCustomerByCid(booking.cid);
          if (owner) {
            await mailer.dispatchBookingEmail(store, 'BOOKING_CONFIRMED', {
              customer: owner,
              booking: { ...booking, status: 'CONFIRMED' }
            });
          }
        } else errorCount++;
      }

      if (alreadyConfirmed > 0 && successCount === 0 && fullCount === 0 && expiredSkipped === 0 && errorCount === 0) {
        return res.send(displayAlertV1('Already confirmed. No changes were made.', 'warning'));
      }
      if (expiredSkipped > 0 && successCount === 0 && fullCount === 0) {
        return res.send(displayAlertV1('Cannot confirm expired reservations whose check-out date has already passed.', 'warning'));
      }
      if (fullCount > 0 && successCount === 0) {
        return res.send(displayAlertV1('Cannot re-confirm: room inventory is already full for those dates.', 'danger'));
      }
      if (successCount > 0) {
        let msg = 'These reservations have been successfully <b>confirmed</b> and confirmation emails were sent. This page will reload to reflect changes.';
        if (alreadyConfirmed > 0) msg += ` (${alreadyConfirmed} reservation(s) were already confirmed and skipped.)`;
        if (expiredSkipped > 0) msg += ` (${expiredSkipped} expired reservation(s) skipped.)`;
        if (fullCount > 0) msg += ` (${fullCount} skipped due to full room capacity.)`;
        if (errorCount > 0) msg += ` ${errorCount} selection(s) could not be found or updated.`;
        return res.send(displayAlertV1(msg, 'info'));
      }
      return res.send(displayAlertV1('There must be an error processing your request. Please try again later.', 'danger'));
    }

    if (req.body.cancel !== undefined) {
      if (items.length === 0) {
        return res.send(displayAlertV1('No reservations selected.', 'warning'));
      }
      let alreadyCancelled = 0;
      let expiredSkipped = 0;
      let checkedInSkipped = 0;
      let successCount = 0;
      let errorCount = 0;
      const rawReason = typeof req.body.cancellationReason === 'string' ? req.body.cancellationReason.trim() : '';
      if ([...rawReason].length > 250) {
        return res.send(displayAlertV1('Cancellation reason must not exceed 250 characters.', 'warning'));
      }
      const cancellationReason = rawReason || 'Cancelled by administrator';
      for (const id of items) {
        const booking = await store.getBookingById(id);
        const stUpper = booking ? String(booking.status || '').toUpperCase() : '';
        if (!booking) errorCount++;
        else if (stUpper === 'CANCELLED') alreadyCancelled++;
        else if (stUpper === 'EXPIRED') expiredSkipped++;
        else if (stUpper === 'CHECKED_IN' || stUpper === 'CHECKED_OUT') checkedInSkipped++;
        else if (await store.updateBookingStatus(id, 'CANCELLED', cancellationReason)) {
          successCount++;
          const owner = await store.findCustomerByCid(booking.cid);
          if (owner) {
            await mailer.dispatchBookingEmail(store, 'BOOKING_CANCELLED', {
              customer: owner,
              booking: { ...booking, status: 'CANCELLED' }
            });
          }
        } else errorCount++;
      }
      if (alreadyCancelled > 0 && successCount === 0 && expiredSkipped === 0 && checkedInSkipped === 0 && errorCount === 0) {
        return res.send(displayAlertV1('Already cancelled. No changes were made.', 'warning'));
      }
      if (checkedInSkipped > 0 && successCount === 0) {
        return res.send(displayAlertV1('Checked-in or checked-out stays cannot be cancelled directly. Use Check Out instead.', 'warning'));
      }
      if (expiredSkipped > 0 && successCount === 0 && alreadyCancelled === 0) {
        return res.send(displayAlertV1('Selected reservation(s) have already expired past check-out.', 'warning'));
      }
      if (successCount > 0) {
        let msg = 'These reservations have been successfully <b>cancelled</b> and cancellation emails were sent. This page will reload to reflect changes.';
        if (alreadyCancelled > 0) msg += ` (${alreadyCancelled} reservation(s) were already cancelled and skipped.)`;
        if (checkedInSkipped > 0) msg += ` (${checkedInSkipped} active/completed stay(s) skipped.)`;
        if (expiredSkipped > 0) msg += ` (${expiredSkipped} expired reservation(s) skipped.)`;
        if (errorCount > 0) msg += ` ${errorCount} selection(s) could not be found or updated.`;
        return res.send(displayAlertV1(msg, 'info'));
      }
      return res.send(displayAlertV1('There must be an error processing your request. Please try again later.', 'danger'));
    }

    if (req.body.delete !== undefined) {
      if (items.length === 0) {
        return res.send(displayAlertV1('No reservations selected.', 'warning'));
      }
      let successCount = 0;
      let errorCount = 0;
      for (const id of items) {
        if (await store.deleteBooking(id)) successCount++;
        else errorCount++;
      }
      if (successCount > 0) {
        let msg = `${successCount} reservation(s) have been successfully <b>deleted</b>. This page will reload to reflect changes.`;
        if (errorCount > 0) msg += ` ${errorCount} selection(s) could not be found or deleted.`;
        return res.send(displayAlertV1(msg, 'success'));
      }
      return res.send(displayAlertV1('There must be an error processing your request. Please try again later.', 'danger'));
    }

    return res.send('');
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/manage_notes.php', requireAdmin, async (req, res, next) => {
  try {
    if (req.body.booking_id === undefined || req.body.notes === undefined) {
      return res.send('');
    }
    const ids = Array.isArray(req.body.booking_id) ? req.body.booking_id : [req.body.booking_id];
    const notes = String(req.body.notes || '').trim();
    if ([...notes].length > 500) {
      return res.send(displayAlertV1('Notes must not exceed 500 characters.', 'danger'));
    }
    let successCount = 0;
    for (const rawId of ids) {
      const id = parseInt(rawId, 10);
      if (id > 0 && (await store.updateBookingNotes(id, notes))) {
        successCount++;
      }
    }
    if (successCount > 0) {
      return res.send(displayAlertV1(`Note saved successfully for ${successCount} reservation(s).`, 'success'));
    }
    return res.send(displayAlertV1('Failed to save note. Please try again.', 'danger'));
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/manage_customer.php', requireAdmin, async (req, res, next) => {
  try {
    const action = String(req.body.action || '');
    if (action === 'delete') {
      const cid = parseInt(req.body.cid, 10) || 0;
      if (cid <= 0) {
        return res.send(displayAlertV1('Invalid customer ID.', 'danger'));
      }
      if (await store.deleteNonAdminCustomer(cid)) {
        return res.send(displayAlertV1('Customer has been <b>deleted</b> successfully. This page will reload to reflect changes.', 'success'));
      }
      return res.send(displayAlertV1('Failed to delete customer. Please try again.', 'danger'));
    }

    if (action === 'update') {
      const cid = parseInt(req.body.cid, 10) || 0;
      const fullname = String(req.body.fullname || '').trim();
      const phone = String(req.body.phone || '').trim();
      if (cid <= 0 || !fullname || [...fullname].length > 100 || [...phone].length > 25) {
        return res.send(displayAlertV1('Invalid data provided.', 'danger'));
      }
      const existing = await store.findCustomerByCid(cid);
      const currentAdmin = await getSessionCustomer(req.session);
      if (!existing || (existing.isadmin === 1 && (!currentAdmin || existing.cid !== currentAdmin.cid))) {
        return res.send(displayAlertV1('Customer not found or cannot edit another administrator.', 'danger'));
      }
      let passwordHash = null;
      const newPwd = String(req.body.newPassword || '');
      if (existing.isadmin === 1 && newPwd !== '') {
        const pwdErr = passwordError(newPwd);
        if (pwdErr) {
          return res.send(displayAlertV1(pwdErr, 'danger'));
        }
        if (newPwd !== String(req.body.newPasswordConfirm || '')) {
          return res.send(displayAlertV1('New passwords do not match.', 'danger'));
        }
        passwordHash = store.hashPassword(newPwd);
      }
      if (await store.updateCustomer(cid, { fullname, phone, passwordHash })) {
        if (passwordHash && currentAdmin && existing.cid === currentAdmin.cid) {
          req.regenerateSession();
        }
        const label = existing.isadmin === 1 ? 'Administrator details' : 'Customer details';
        return res.send(displayAlertV1(`${label} <b>updated</b> successfully. This page will reload to reflect changes.`, 'success'));
      }
      return res.send(displayAlertV1('Failed to update details. Please try again.', 'danger'));
    }

    return res.send(displayAlertV1('Unknown action.', 'danger'));
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/manage_room_prices.php', requireAdmin, async (req, res, next) => {
  try {
    const prices = {};
    for (const type of ['deluxe', 'double', 'single']) {
      const parsed = Number(req.body[type]);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10000000) {
        return res.send(displayAlertV1('Each room price must be between 1 and 10,000,000.', 'danger'));
      }
      prices[type] = round2(parsed);
    }

    const [currentInventory, currentSettings] = await Promise.all([
      store.getRoomInventory(),
      store.getSettings()
    ]);

    const inventory = {};
    for (const [key, field] of [['deluxe', 'deluxeRooms'], ['double', 'doubleRooms'], ['single', 'singleRooms']]) {
      if (req.body[field] === undefined) {
        inventory[key] = currentInventory[key];
      } else {
        const count = Number(req.body[field]);
        if (!Number.isInteger(count) || count < 1 || count > 1000) {
          return res.send(displayAlertV1('Room counts must be integers between 1 and 1,000.', 'danger'));
        }
        inventory[key] = count;
      }
    }

    const deluxeDiscountPct = req.body.deluxeDiscountPct === undefined
      ? currentSettings.deluxeDiscountPct
      : Number(req.body.deluxeDiscountPct);
    const taxPct = req.body.taxPct === undefined
      ? currentSettings.taxPct
      : Number(req.body.taxPct);

    if (
      !Number.isFinite(deluxeDiscountPct) || deluxeDiscountPct < 0 || deluxeDiscountPct > 90 ||
      !Number.isFinite(taxPct) || taxPct < 0 || taxPct > 50
    ) {
      return res.send(displayAlertV1('Discount must be 0–90% and tax must be 0–50%.', 'danger'));
    }

    const cfgResult = await store.setRoomConfig({
      prices,
      inventory,
      settings: { deluxeDiscountPct, taxPct }
    });
    if (cfgResult && cfgResult.ok === false) {
      return res.send(displayAlertV1(escapeHtml(cfgResult.error), 'danger'));
    }

    return res.send(displayAlertV1('Room prices and settings updated successfully. This page will reload.', 'success'));
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/send_reminders.php', requireAdmin, async (req, res, next) => {
  try {
    const sentCount = await dispatchUpcomingReminders();
    if (sentCount > 0) {
      return res.send(displayAlertV1(`Dispatched ${sentCount} check-in reminder email(s) for upcoming stays. This page will reload.`, 'success'));
    }
    return res.send(displayAlertV1('All upcoming check-in reminders (today & tomorrow) have already been sent.', 'info'));
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/delete_review.php', requireAdmin, async (req, res, next) => {
  try {
    const reviewId = parseInt(req.body.reviewId, 10) || 0;
    if (reviewId <= 0) {
      return res.send(displayAlertV1('Invalid review ID.', 'danger'));
    }
    if (await store.deleteReview(reviewId)) {
      return res.send(displayAlertV1('Review deleted successfully. This page will reload.', 'success'));
    }
    return res.send(displayAlertV1('Review not found.', 'danger'));
  } catch (err) {
    next(err);
  }
});

app.get('/app/admin/available_rooms.php', async (req, res, next) => {
  try {
    if (!(await isAdminSession(req.session))) {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    const bookingId = parseInt(String(req.query.bookingId || ''), 10) || 0;
    const booking = bookingId > 0 ? await store.getBookingById(bookingId) : null;
    if (!booking) {
      return res.status(404).json({ error: 'Reservation not found.' });
    }
    const allRooms = await store.getRooms();
    const matchingRooms = allRooms.filter(
      (r) => String(r.room_type || '').toLowerCase() === String(booking.type || '').toLowerCase()
    );
    const availableRooms = matchingRooms.filter((r) => r.housekeeping_status === 'AVAILABLE');
    return res.json({
      booking: {
        id: booking.id,
        type: booking.type,
        start: booking.start,
        end: booking.end,
        status: booking.status,
        notes: booking.notes || ''
      },
      availableRooms,
      matchingRooms
    });
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/checkin_booking.php', requireAdmin, async (req, res, next) => {
  try {
    const bookingId = parseInt(req.body.bookingId, 10) || 0;
    const roomId = parseInt(req.body.roomId, 10) || 0;
    const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : null;
    if (bookingId <= 0 || roomId <= 0) {
      return res.send(displayAlertV1('Select a valid reservation and room number to check in.', 'danger'));
    }
    if (notes && [...notes].length > 500) {
      return res.send(displayAlertV1('Front-desk note must not exceed 500 characters.', 'danger'));
    }

    const allowEarly = req.body.allowEarly === 'true' || req.body.allowEarly === '1' || req.body.allowEarly === true;
    const result = await store.checkInBooking(bookingId, roomId, notes, { allowEarly });
    if (!result.ok) {
      const alertType = result.code === 'EARLY_CHECKIN' ? 'warning' : 'danger';
      return res.send(displayAlertV1(escapeHtml(result.error), alertType));
    }

    const owner = await store.findCustomerByCid(result.booking.cid);
    if (owner) {
      await mailer.dispatchBookingEmail(store, 'BOOKING_CHECKED_IN', {
        customer: owner,
        booking: result.booking
      });
    }

    return res.send(displayAlertV1(
      `Reservation #${bookingId} checked in to <b>Room ${escapeHtml(result.booking.room_number)}</b>. This page will reload.`,
      'success'
    ));
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/swap_room.php', requireAdmin, async (req, res, next) => {
  try {
    const bookingId = parseInt(req.body.bookingId, 10) || 0;
    const newRoomId = parseInt(req.body.newRoomId, 10) || 0;
    const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : null;
    if (bookingId <= 0 || newRoomId <= 0) {
      return res.send(displayAlertV1('Select a valid checked-in reservation and destination room.', 'danger'));
    }
    if (notes && [...notes].length > 500) {
      return res.send(displayAlertV1('Transfer note must not exceed 500 characters.', 'danger'));
    }
    const result = await store.swapBookingRoom(bookingId, newRoomId, notes);
    if (!result.ok) {
      return res.send(displayAlertV1(escapeHtml(result.error), 'danger'));
    }
    return res.send(displayAlertV1(
      `Reservation #${bookingId} transferred from <b>Room ${escapeHtml(result.oldRoomNumber || '—')}</b> to <b>Room ${escapeHtml(result.newRoomNumber || result.booking.room_number)}</b>. Previous room marked as Needs Cleaning. This page will reload.`,
      'success'
    ));
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/checkout_booking.php', requireAdmin, async (req, res, next) => {
  try {
    const bookingId = parseInt(req.body.bookingId, 10) || 0;
    const rawExtra = req.body.extraCharges === undefined || req.body.extraCharges === '' ? 0 : Number(req.body.extraCharges);
    const notes = typeof req.body.notes === 'string' ? req.body.notes.trim() : null;
    const paymentStatus = req.body.paymentStatus ? String(req.body.paymentStatus).toUpperCase().trim() : undefined;
    const paymentMethod = req.body.paymentMethod ? String(req.body.paymentMethod).toUpperCase().trim() : 'CASH';
    const transactionRef = typeof req.body.transactionRef === 'string' ? req.body.transactionRef.trim() : '';
    const rawPayAmount = req.body.paymentAmount === undefined || req.body.paymentAmount === '' ? null : Number(req.body.paymentAmount);

    if (bookingId <= 0) {
      return res.send(displayAlertV1('Invalid reservation ID.', 'danger'));
    }
    if (!Number.isFinite(rawExtra) || rawExtra < 0 || rawExtra > 1000000) {
      return res.send(displayAlertV1('Extra charges must be between 0 and 1,000,000.', 'danger'));
    }
    if (notes && [...notes].length > 500) {
      return res.send(displayAlertV1('Front-desk note must not exceed 500 characters.', 'danger'));
    }
    if (paymentStatus && !['UNPAID', 'PARTIAL', 'PAID', 'REFUNDED'].includes(paymentStatus)) {
      return res.send(displayAlertV1('Select a valid payment status.', 'danger'));
    }
    if (!['CASH', 'CARD', 'ESEWA', 'KHALTI', 'BANK_TRANSFER'].includes(paymentMethod)) {
      return res.send(displayAlertV1('Select a valid payment method.', 'danger'));
    }
    if (rawPayAmount !== null && (!Number.isFinite(rawPayAmount) || rawPayAmount < 0 || rawPayAmount > 10000000)) {
      return res.send(displayAlertV1('Payment amount must be between 0 and 10,000,000.', 'danger'));
    }
    if ([...transactionRef].length > 100) {
      return res.send(displayAlertV1('Transaction reference must not exceed 100 characters.', 'danger'));
    }

    const result = await store.checkOutBooking(bookingId, {
      extraCharges: rawExtra,
      notes,
      paymentStatus,
      paymentMethod,
      transactionRef,
      paymentAmount: rawPayAmount
    });
    if (!result.ok) {
      return res.send(displayAlertV1(escapeHtml(result.error), 'danger'));
    }

    const owner = await store.findCustomerByCid(result.booking.cid);
    if (owner) {
      await mailer.dispatchBookingEmail(store, 'BOOKING_CHECKED_OUT', {
        customer: owner,
        booking: result.booking
      });
    }

    const timingLabel = result.timing === 'EARLY'
      ? ' (Early check-out)'
      : (result.timing === 'LATE' ? ' (Late check-out)' : '');
    const roomMsg = result.booking.room_number
      ? ` Room ${escapeHtml(result.booking.room_number)} marked as <b>Needs Cleaning</b>.`
      : '';
    const payMsg = result.booking.payment_status
      ? ` Payment: <b>${escapeHtml(result.booking.payment_status)}</b>.`
      : '';
    return res.send(displayAlertV1(
      `Reservation #${bookingId} checked out${timingLabel}.${roomMsg}${payMsg} This page will reload.`,
      'success'
    ));
  } catch (err) {
    next(err);
  }
});

app.get('/app/admin/payments.php', async (req, res, next) => {
  try {
    if (!(await isAdminSession(req.session))) {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    const payments = await store.getAllPayments();
    return res.json({ payments });
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/record_payment.php', requireAdmin, async (req, res, next) => {
  try {
    const bookingId = parseInt(req.body.bookingId, 10) || 0;
    const amount = Number(req.body.amount);
    const method = String(req.body.method || 'CASH').toUpperCase().trim();
    const status = String(req.body.status || 'PAID').toUpperCase().trim();
    const transactionRef = typeof req.body.transactionRef === 'string' ? req.body.transactionRef.trim() : '';

    if (bookingId <= 0) {
      return res.send(displayAlertV1('Select a valid reservation.', 'danger'));
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
      return res.send(displayAlertV1('Payment amount must be greater than 0 and at most 10,000,000.', 'danger'));
    }
    if (!['CASH', 'CARD', 'ESEWA', 'KHALTI', 'BANK_TRANSFER'].includes(method)) {
      return res.send(displayAlertV1('Select a valid payment method.', 'danger'));
    }
    if (!['PARTIAL', 'PAID', 'REFUNDED'].includes(status)) {
      return res.send(displayAlertV1('Select a valid payment status (PAID, PARTIAL, or REFUNDED).', 'danger'));
    }
    if ([...transactionRef].length > 100) {
      return res.send(displayAlertV1('Transaction reference must not exceed 100 characters.', 'danger'));
    }

    const result = await store.recordPayment({
      booking_id: bookingId,
      amount: round2(amount),
      method,
      transaction_ref: transactionRef,
      status
    });
    if (!result.ok) {
      return res.send(displayAlertV1(escapeHtml(result.error), 'danger'));
    }

    return res.send(displayAlertV1(
      `Payment of <b>Rs. ${round2(amount).toFixed(2)}</b> (${escapeHtml(method)}) recorded for Reservation #${bookingId}. Status: <b>${escapeHtml(result.payment_status)}</b>. This page will reload.`,
      'success'
    ));
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/manage_room_status.php', requireAdmin, async (req, res, next) => {
  try {
    const roomId = parseInt(req.body.roomId, 10) || 0;
    const housekeepingStatus = String(req.body.housekeepingStatus || '').toUpperCase().trim();
    if (roomId <= 0 || !['AVAILABLE', 'NEEDS_CLEANING', 'MAINTENANCE'].includes(housekeepingStatus)) {
      return res.send(displayAlertV1('Select a valid room and housekeeping status.', 'danger'));
    }
    const result = await store.updateRoomHousekeepingStatus(roomId, housekeepingStatus);
    if (!result.ok) {
      return res.send(displayAlertV1(escapeHtml(result.error), 'danger'));
    }
    return res.send(displayAlertV1(
      `Room <b>${escapeHtml(result.room_number)}</b> status updated to <b>${escapeHtml(result.housekeeping_status.replace('_', ' '))}</b>. This page will reload.`,
      'success'
    ));
  } catch (err) {
    next(err);
  }
});

app.get('/app/admin/export_csv.php', async (req, res, next) => {
  try {
    if (!(await isAdminSession(req.session))) {
      return res.status(403).send('Administrator access required.');
    }

    const exportType = String(req.query.type || 'reservations');
    if (exportType === 'customers') {
      const customers = await store.getAllCustomers();
      const lines = [
        ['CID', 'Full Name', 'Email', 'Phone', 'Role'].map(toCsvCell).join(',')
      ];
      for (const c of customers) {
        lines.push([
          c.cid,
          c.fullname,
          c.email,
          c.phone,
          c.isadmin === 1 ? 'Admin' : 'Customer'
        ].map(toCsvCell).join(','));
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="hotel-heritage-customers.csv"');
      return res.send(lines.join('\r\n'));
    }

    if (exportType === 'food_orders') {
      const orders = await store.getAllFoodOrders();
      const foodLines = [
        ['Order ID', 'Booking ID', 'Room #', 'Guest', 'Service', 'Billing Mode', 'Order Status', 'Payment Status', 'Posted To Room', 'Items', 'Subtotal', 'Tax', 'Total', 'Notes', 'Ordered At'].map(toCsvCell).join(',')
      ];
      for (const fo of orders) {
        const itemsText = (fo.items || []).map((it) => `${it.quantity}x ${it.item_name}`).join('; ');
        foodLines.push([
          fo.order_id,
          fo.booking_id || '',
          fo.room_number || '',
          fo.guest_name || '',
          fo.service_type,
          fo.billing_mode,
          fo.status,
          fo.payment_status,
          fo.posted_to_room ? 'YES' : 'NO',
          itemsText,
          Number(fo.subtotal || 0).toFixed(2),
          Number(fo.tax_amount || 0).toFixed(2),
          Number(fo.total_amount || 0).toFixed(2),
          fo.notes || '',
          fo.created_at || ''
        ].map(toCsvCell).join(','));
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="hotel-heritage-food-orders.csv"');
      return res.send(foodLines.join('\r\n'));
    }

    await processExpiredPendingBookings().catch((e) => console.warn('Expiry check error:', e.message));

    const [bookings, customers] = await Promise.all([
      store.getAllBookings(),
      store.getAllCustomers()
    ]);
    const customerMap = new Map(customers.map((c) => [c.cid, c]));
    const lines = [
      ['ID', 'Customer Email', 'Check-In', 'Check-Out', 'Room Type', 'Room #', 'Nights', 'Adults', 'Children', 'Status', 'Payment Status', 'Checked In At', 'Checked Out At', 'Base Amount', 'Discount', 'Tax', 'Extra Charges', 'Total', 'Remark', 'Booked At'].map(toCsvCell).join(',')
    ];
    for (const b of bookings) {
      const owner = customerMap.get(b.cid);
      lines.push([
        b.id,
        owner ? owner.email : '',
        b.start,
        b.end,
        b.type,
        b.room_number || '',
        b.nights,
        b.adults,
        b.children,
        effectiveStatus(b.status, b.start, b.end),
        b.payment_status || 'UNPAID',
        b.checked_in_at || '',
        b.checked_out_at || '',
        Number(b.base_amount || 0).toFixed(2),
        Number(b.discount_amount || 0).toFixed(2),
        Number(b.tax_amount || 0).toFixed(2),
        Number(b.extra_charges || 0).toFixed(2),
        Number(b.total_price || 0).toFixed(2),
        b.notes || '',
        b.timestamp || ''
      ].map(toCsvCell).join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="hotel-heritage-reservations.csv"');
    return res.send(lines.join('\r\n'));
  } catch (err) {
    next(err);
  }
});

// ---------- Restaurant & Room-Service Routes ----------

app.get('/app/menu.php', async (req, res, next) => {
  try {
    const [items, settings] = await Promise.all([
      store.getMenuItems(),
      store.getSettings()
    ]);
    return res.json({ ok: true, items, taxPct: Number(settings.taxPct ?? 13) });
  } catch (err) {
    next(err);
  }
});

app.post('/app/place_food_order.php', requirePostCsrf, async (req, res, next) => {
  try {
    const customer = req.session.authenticated ? await getSessionCustomer(req.session) : null;
    if (!customer) {
      return res.status(401).json({ ok: false, error: 'Please sign in to place a food order.' });
    }

    const bookingId = parseInt(req.body.bookingId, 10) || 0;
    const serviceType = String(req.body.serviceType || 'ROOM_SERVICE').toUpperCase().trim();
    const billingMode = String(req.body.billingMode || 'ROOM_BILL').toUpperCase().trim();
    const notes = String(req.body.notes || '').trim().slice(0, 300);
    const itemsRaw = String(req.body.itemsJson || '');

    if (!['ROOM_SERVICE', 'DINE_IN'].includes(serviceType)) {
      return res.status(400).json({ ok: false, error: 'Choose Room Service or Dine-In.' });
    }
    if (!['ROOM_BILL', 'PAY_SEPARATELY'].includes(billingMode)) {
      return res.status(400).json({ ok: false, error: 'Choose a valid billing option.' });
    }
    if (bookingId <= 0) {
      return res.status(400).json({ ok: false, error: 'Select your active checked-in room stay.' });
    }

    const booking = await store.getBookingById(bookingId);
    if (!booking || booking.cid !== customer.cid) {
      return res.status(403).json({ ok: false, error: 'You can only place orders for your own booking.' });
    }
    if (String(booking.status || '').toUpperCase() !== 'CHECKED_IN') {
      return res.status(400).json({ ok: false, error: 'Food ordering is available once you are checked in.' });
    }

    let parsedItems;
    try {
      parsedItems = JSON.parse(itemsRaw);
    } catch {
      return res.status(400).json({ ok: false, error: 'Invalid order cart data.' });
    }
    if (!Array.isArray(parsedItems) || parsedItems.length === 0 || parsedItems.length > 30) {
      return res.status(400).json({ ok: false, error: 'Add at least 1 dish to your order (max 30 items).' });
    }

    const [menuItems, settings] = await Promise.all([
      store.getMenuItems(),
      store.getSettings()
    ]);
    const menuMap = new Map(menuItems.map((m) => [m.item_id, m]));
    const consolidatedQty = new Map();

    for (const entry of parsedItems) {
      const mid = parseInt(entry && entry.item_id, 10) || 0;
      const qty = parseInt(entry && entry.quantity, 10) || 0;
      if (mid <= 0 || qty < 1 || qty > 20) {
        return res.status(400).json({ ok: false, error: 'Each dish quantity must be between 1 and 20.' });
      }
      const nextQty = (consolidatedQty.get(mid) || 0) + qty;
      if (nextQty > 20) {
        return res.status(400).json({ ok: false, error: 'Maximum 20 portions per dish in a single order.' });
      }
      consolidatedQty.set(mid, nextQty);
    }

    const orderItems = [];
    let subtotal = 0;
    for (const [mid, qty] of consolidatedQty.entries()) {
      const dish = menuMap.get(mid);
      if (!dish) {
        return res.status(400).json({ ok: false, error: 'One or more selected dishes no longer exist.' });
      }
      if (!dish.is_available) {
        return res.status(400).json({ ok: false, error: `"${dish.name}" is currently sold out.` });
      }
      const unitPrice = round2(Number(dish.price));
      const lineTotal = round2(unitPrice * qty);
      subtotal = round2(subtotal + lineTotal);
      orderItems.push({
        item_id: dish.item_id,
        item_name: dish.name,
        unit_price: unitPrice,
        quantity: qty,
        line_total: lineTotal
      });
    }

    const taxPct = Number(settings.taxPct ?? 13);
    const taxAmount = round2(subtotal * (taxPct / 100));
    const totalAmount = round2(subtotal + taxAmount);

    const order = await store.createFoodOrder({
      booking_id: booking.id,
      cid: customer.cid,
      room_number: booking.room_number || '',
      service_type: serviceType,
      billing_mode: billingMode,
      subtotal,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      notes,
      items: orderItems
    });

    // Log in-app notification for guest receipt visibility (non-fatal after order commit)
    const itemsSummary = orderItems.map((i) => `${i.quantity}x ${i.item_name}`).join(', ');
    try {
      await store.createEmailLog({
        booking_id: booking.id,
        cid: customer.cid,
        recipient_email: customer.email,
        event_type: 'FOOD_ORDER_PLACED',
        subject: `Food Order #${order.order_id} Received (${booking.room_number ? 'Room ' + booking.room_number : 'Hotel Heritage'})`,
        body: `Order #${order.order_id} (${serviceType.replace('_', ' ')})\nItems: ${itemsSummary}\nSubtotal: Rs. ${subtotal.toFixed(2)}\nTax (${taxPct}%): Rs. ${taxAmount.toFixed(2)}\nTotal: Rs. ${totalAmount.toFixed(2)}\nBilling: ${billingMode === 'ROOM_BILL' ? 'Added to Room Bill when served' : 'Pay Separately (Cash/QR)'}`,
        delivery_mode: 'in_app',
        status: 'LOGGED'
      });
    } catch (logErr) {
      console.warn('Food order receipt log error:', logErr.message);
    }

    return res.json({ ok: true, order });
  } catch (err) {
    next(err);
  }
});

app.post('/app/cancel_food_order.php', requirePostCsrf, async (req, res, next) => {
  try {
    const customer = req.session.authenticated ? await getSessionCustomer(req.session) : null;
    if (!customer) {
      return res.status(401).json({ ok: false, error: 'Please sign in first.' });
    }
    const orderId = parseInt(req.body.orderId, 10) || 0;
    if (orderId <= 0) {
      return res.status(400).json({ ok: false, error: 'Invalid order ID.' });
    }
    const result = await store.cancelCustomerFoodOrder(orderId, customer.cid);
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json({ ok: true, order: result.order });
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/save_menu_item.php', requireAdmin, async (req, res, next) => {
  try {
    const itemId = parseInt(req.body.itemId, 10) || 0;
    const name = String(req.body.name || '').trim();
    const category = String(req.body.category || '').toUpperCase().trim();
    const description = String(req.body.description || '').trim();
    const price = Number(req.body.price);
    const isVeg = req.body.isVeg === '1' || req.body.isVeg === 'true' ? 1 : 0;
    const isAvailable = req.body.isAvailable === '0' || req.body.isAvailable === 'false' ? 0 : 1;

    if (name.length < 2 || name.length > 100) {
      return res.send(displayAlertV1('Dish name must be between 2 and 100 characters.', 'danger'));
    }
    if (!['BREAKFAST', 'LUNCH', 'DINNER', 'DRINKS'].includes(category)) {
      return res.send(displayAlertV1('Select a valid menu category.', 'danger'));
    }
    if (!Number.isFinite(price) || price < 0 || price > 100000) {
      return res.send(displayAlertV1('Enter a valid price between Rs. 0 and Rs. 100,000.', 'danger'));
    }

    const saved = await store.saveMenuItem({
      item_id: itemId > 0 ? itemId : null,
      name,
      category,
      description,
      price,
      is_veg: isVeg,
      is_available: isAvailable
    });

    return res.send(displayAlertV1(
      `Dish <b>${escapeHtml(saved.name)}</b> saved successfully. This page will reload.`,
      'success'
    ));
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/toggle_menu_item.php', requireAdmin, async (req, res, next) => {
  try {
    const itemId = parseInt(req.body.itemId, 10) || 0;
    const isAvailable = req.body.isAvailable === '1' || req.body.isAvailable === 'true' ? 1 : 0;
    if (itemId <= 0) {
      return res.status(400).json({ ok: false, error: 'Invalid menu item.' });
    }
    const updated = await store.toggleMenuItemAvailability(itemId, isAvailable);
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Menu item not found.' });
    }
    return res.json({ ok: true, item: updated });
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/delete_menu_item.php', requireAdmin, async (req, res, next) => {
  try {
    const itemId = parseInt(req.body.itemId, 10) || 0;
    if (itemId <= 0) {
      return res.status(400).json({ ok: false, error: 'Invalid menu item.' });
    }
    const ok = await store.deleteMenuItem(itemId);
    if (!ok) {
      return res.status(404).json({ ok: false, error: 'Menu item not found.' });
    }
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/app/admin/update_food_order.php', requireAdmin, async (req, res, next) => {
  try {
    const orderId = parseInt(req.body.orderId, 10) || 0;
    const status = req.body.status ? String(req.body.status).toUpperCase().trim() : null;
    const paymentStatus = req.body.paymentStatus ? String(req.body.paymentStatus).toUpperCase().trim() : null;

    if (orderId <= 0 || (!status && !paymentStatus)) {
      return res.status(400).json({ ok: false, error: 'Invalid order update request.' });
    }
    const result = await store.updateFoodOrderStatus(orderId, { status, payment_status: paymentStatus });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    const msg = result.postedAmount > 0
      ? `Order #${orderId} served and Rs. ${result.postedAmount.toFixed(2)} added to Room ${result.order.room_number || '#' + result.order.booking_id} bill.`
      : `Order #${orderId} updated.`;
    return res.json({ ok: true, message: msg, postedAmount: result.postedAmount || 0, order: result.order });
  } catch (err) {
    next(err);
  }
});

app.get('/app/admin/live_counts.php', async (req, res, next) => {
  try {
    if (!(await isAdminSession(req.session))) {
      return res.status(403).json({ ok: false, error: 'Administrator access required.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    const [bookings, foodOrders, customers, rooms, payments, reviews, emailLogs] = await Promise.all([
      store.getAllBookings(),
      store.getAllFoodOrders(),
      store.getAllCustomers(),
      store.getRooms(),
      store.getAllPayments(),
      store.getAllReviews(),
      store.getAllEmailLogs()
    ]);
    const pendingReservations = bookings.filter(
      (b) => effectiveStatus(b.status, b.start, b.end) === 'PENDING'
    ).length;
    const pendingFoodOrders = foodOrders.filter(
      (fo) => String(fo.status || '').toUpperCase() === 'PENDING'
    ).length;
    return res.json({
      ok: true,
      pendingReservations,
      totalReservations: bookings.length,
      pendingFoodOrders,
      totalFoodOrders: foodOrders.length,
      totalCustomers: customers.length,
      totalRooms: rooms.length,
      totalPayments: payments.length,
      totalReviews: reviews.length,
      totalEmailLogs: emailLogs.length
    });
  } catch (err) {
    next(err);
  }
});

// 404 fallback
app.use((req, res) => {
  res.status(404).render('page-404');
});

// Clean error handler (never expose raw stack traces or internal file paths to users)
app.use((err, req, res, next) => {
  console.error('Unhandled request error:', err);
  if (res.headersSent) return next(err);
  if (req.path.startsWith('/app/') || (req.headers.accept && req.headers.accept.includes('application/json'))) {
    return res.status(500).json({ ok: false, error: 'Something went wrong. Please try again.' });
  }
  return res.status(500).send(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Something went wrong</title>' +
    '<link rel="stylesheet" href="/assets/css/bootstrap.min.css"></head>' +
    '<body class="bg-light d-flex align-items-center justify-content-center" style="min-height:100vh;">' +
    '<div class="text-center p-4"><h3 class="mb-2">Something went wrong</h3>' +
    '<p class="text-muted mb-3">Please refresh the page or return home and try again.</p>' +
    '<a href="/index.php" class="btn btn-dark btn-sm">Back to Home</a></div></body></html>'
  );
});

store.initStore().then(() => {
  const server = app.listen(PORT, HOST, () => {
    console.log(`Hotel Heritage server running on http://${HOST}:${PORT} [${store.getStorageMode()}]`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await store.closeStore().catch(() => {});
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}).catch((err) => {
  console.error('Failed to initialize server:', err);
  process.exit(1);
});
