'use strict';

const path = require('path');
const express = require('express');
const store = require('./src/store');
const {
  escapeHtml,
  displayAlertV1,
  dateToday,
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
    const session = req.session;
    const adminFlag = await isAdminSession(session);
    let isSessionExists = false;
    let username = null;
    let customer = null;
    let cBookings = [];
    let isAdminState = [];

    if (session.username && session.authenticated) {
      username = session.username;
      customer = await getSessionCustomer(session);
      if (customer) {
        cBookings = await store.getBookingsByCid(customer.cid);
      }
      isSessionExists = true;
      isAdminState = session.authenticated;
    }

    if (session.isAdmin && session.username) {
      isSessionExists = true;
      username = session.username;
      isAdminState = session.isAdmin;
    }

    const [roomPrices, roomInventory, settings] = await Promise.all([
      store.getRoomPrices(),
      store.getRoomInventory(),
      store.getSettings()
    ]);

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
      minStartDate: dateToday(0),
      minEndDate: dateToday(1),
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

    const [allBookings, allCustomer, roomPrices, roomInventory, settings] = await Promise.all([
      store.getAllBookings(),
      store.getAllCustomers(),
      store.getRoomPrices(),
      store.getRoomInventory(),
      store.getSettings()
    ]);

    const customerMap = new Map(allCustomer.map((c) => [c.cid, c]));
    const today = dateToday(0);

    let pendingReservation = 0;
    let confirmedReservation = 0;
    let cancelledReservation = 0;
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
        if (b.end === today) checkOutsToday++;
      } else if (st === 'CANCELLED') cancelledReservation++;
    }

    res.render('admin', {
      csrfToken: req.session.csrf_token,
      isSessionExists: true,
      isAdmin: true,
      username: req.session.username,
      allBookings,
      allCustomer,
      customerMap,
      totalCustomers: allCustomer.length,
      totalReservations: allBookings.length,
      pendingReservation,
      confirmedReservation,
      cancelledReservation,
      confirmedRevenue,
      checkInsToday,
      checkOutsToday,
      roomPrices,
      roomInventory,
      settings,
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

    const { rooms, settings } = await store.getAvailability(startRaw, endRaw);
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
    if (Buffer.byteLength(email, 'utf8') > 50 || [...phone].length > 25) {
      errors += displayAlertV1('Email must be at most 50 bytes and phone at most 25 characters.', 'warning');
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

    const [prices, inventory, settings, overlapping] = await Promise.all([
      store.getRoomPrices(),
      store.getRoomInventory(),
      store.getSettings(),
      store.countOverlappingBookings(type, startRaw, endRaw)
    ]);

    const key = type.toLowerCase();
    const rate = prices[key];
    if (!rate || rate <= 0) {
      return sendBooking(false, 'The room price is unavailable. Please contact the hotel.');
    }

    const capacity = Number(inventory[key] || 0);
    if (overlapping >= capacity) {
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

    req.session.booking_token = randomToken();
    return sendBooking(
      true,
      `Reservation #${saved.id} saved for ${nights} night(s). Total: Rs. ${amounts.totalPrice.toFixed(2)}. Awaiting hotel confirmation. Reload the page to view it in My Reservations.`,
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
    return res.json({
      success: 'true',
      response: displayAlertV1(`Reservation #${bookingId} has been cancelled. This page will reload.`, 'info')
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
    const items = Array.isArray(req.body.item) ? req.body.item : [];

    if (req.body.confirm !== undefined) {
      if (items.length === 0) {
        return res.send(displayAlertV1('No reservations selected.', 'warning'));
      }
      const inventory = await store.getRoomInventory();
      let alreadyConfirmed = 0;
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
        if (current === 'CONFIRMED') {
          alreadyConfirmed++;
          continue;
        }
        if (current === 'CANCELLED') {
          const overlap = await store.countOverlappingBookings(booking.type, booking.start, booking.end, booking.id);
          const cap = Number(inventory[String(booking.type || '').toLowerCase()] || 0);
          if (overlap >= cap) {
            fullCount++;
            continue;
          }
        }
        if (await store.updateBookingStatus(id, 'CONFIRMED')) successCount++;
        else errorCount++;
      }

      if (alreadyConfirmed > 0 && successCount === 0 && fullCount === 0 && errorCount === 0) {
        return res.send(displayAlertV1('Already confirmed. No changes were made.', 'warning'));
      }
      if (fullCount > 0 && successCount === 0) {
        return res.send(displayAlertV1('Cannot re-confirm: room inventory is already full for those dates.', 'danger'));
      }
      if (successCount > 0) {
        let msg = 'These reservations have been successfully <b>confirmed</b>. This page will reload to reflect changes.';
        if (alreadyConfirmed > 0) msg += ` (${alreadyConfirmed} reservation(s) were already confirmed and skipped.)`;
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
      let successCount = 0;
      let errorCount = 0;
      for (const id of items) {
        const current = await store.getBookingStatus(id);
        if (current === null) errorCount++;
        else if (current === 'CANCELLED') alreadyCancelled++;
        else if (await store.updateBookingStatus(id, 'CANCELLED')) successCount++;
        else errorCount++;
      }
      if (alreadyCancelled > 0 && successCount === 0 && errorCount === 0) {
        return res.send(displayAlertV1('Already cancelled. No changes were made.', 'warning'));
      }
      if (successCount > 0) {
        let msg = 'These reservations have been successfully <b>cancelled</b>. This page will reload to reflect changes.';
        if (alreadyCancelled > 0) msg += ` (${alreadyCancelled} reservation(s) were already cancelled and skipped.)`;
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
        return res.send(displayAlertV1(msg, 'danger'));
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
      if (!existing || existing.isadmin === 1) {
        return res.send(displayAlertV1('Customer not found or account is an administrator.', 'danger'));
      }
      if (await store.updateCustomer(cid, { fullname, phone })) {
        return res.send(displayAlertV1('Customer details <b>updated</b> successfully. This page will reload to reflect changes.', 'success'));
      }
      return res.send(displayAlertV1('Failed to update customer. Please try again.', 'danger'));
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
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10000000) {
        return res.send(displayAlertV1('Each room price must be between 1 and 10,000,000.', 'danger'));
      }
      prices[type] = parsed;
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

    await store.setRoomConfig({
      prices,
      inventory,
      settings: { deluxeDiscountPct, taxPct }
    });

    return res.send(displayAlertV1('Room prices and settings updated successfully. This page will reload.', 'success'));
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

    const [bookings, customers] = await Promise.all([
      store.getAllBookings(),
      store.getAllCustomers()
    ]);
    const customerMap = new Map(customers.map((c) => [c.cid, c]));
    const lines = [
      ['ID', 'Customer Email', 'Check-In', 'Check-Out', 'Room Type', 'Nights', 'Adults', 'Children', 'Status', 'Base Amount', 'Discount', 'Tax', 'Total', 'Remark', 'Booked At'].map(toCsvCell).join(',')
    ];
    for (const b of bookings) {
      const owner = customerMap.get(b.cid);
      lines.push([
        b.id,
        owner ? owner.email : '',
        b.start,
        b.end,
        b.type,
        b.nights,
        b.adults,
        b.children,
        effectiveStatus(b.status, b.start, b.end),
        Number(b.base_amount || 0).toFixed(2),
        Number(b.discount_amount || 0).toFixed(2),
        Number(b.tax_amount || 0).toFixed(2),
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

// 404 fallback
app.use((req, res) => {
  res.status(404).render('page-404');
});

store.initStore().then(() => {
  app.listen(PORT, HOST, () => {
    console.log(`Hotel Heritage server running on http://${HOST}:${PORT} [${store.getStorageMode()}]`);
  });
}).catch((err) => {
  console.error('Failed to initialize server:', err);
  process.exit(1);
});
