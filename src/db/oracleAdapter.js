'use strict';

const oracledb = require('oracledb');
const { truncateUtf8Bytes } = require('../helpers');

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.autoCommit = true;

let pool = null;

async function initOraclePool () {
  const user = process.env.ORACLE_USER;
  const password = process.env.ORACLE_PASSWORD;
  const connectString = process.env.ORACLE_CONNECT_STRING;

  if (!user || !password || !connectString) {
    return false;
  }

  pool = await oracledb.createPool({
    user,
    password,
    connectString,
    poolMin: 1,
    poolMax: 10,
    poolIncrement: 1
  });

  // Quick verification query
  const conn = await pool.getConnection();
  try {
    await conn.execute('SELECT 1 FROM dual');
  } finally {
    await conn.close();
  }
  return true;
}

async function closeOraclePool () {
  if (pool) {
    const activePool = pool;
    pool = null;
    await activePool.close(0);
  }
}

async function withConnection (fn) {
  if (!pool) {
    throw new Error('Oracle connection pool is not initialized.');
  }
  const conn = await pool.getConnection();
  try {
    return await fn(conn);
  } finally {
    await conn.close();
  }
}

function mapCustomerRow (row) {
  if (!row) return null;
  return {
    cid: Number(row.CID),
    fullname: row.FULLNAME,
    email: row.EMAIL,
    password: row.PASSWORD,
    phone: row.PHONE || '',
    isadmin: Number(row.ISADMIN || 0)
  };
}

function mapBookingRow (row) {
  if (!row) return null;
  return {
    id: Number(row.ID),
    cid: Number(row.CID),
    status: String(row.STATUS || 'PENDING').toUpperCase(),
    notes: row.NOTES || '',
    start: row.START_DATE,
    end: row.END_DATE,
    type: row.ROOM_TYPE,
    requirement: row.REQUIREMENT || 'no preference',
    adults: Number(row.ADULTS || 1),
    children: Number(row.CHILDREN || 0),
    requests: row.REQUESTS || '',
    timestamp: row.CREATED_AT instanceof Date ? row.CREATED_AT.toISOString() : String(row.CREATED_AT || ''),
    hash: row.HASH || '',
    nights: Number(row.NIGHTS || 1),
    base_amount: Number(row.BASE_AMOUNT || 0),
    discount_amount: Number(row.DISCOUNT_AMOUNT || 0),
    tax_amount: Number(row.TAX_AMOUNT || 0),
    total_price: Number(row.TOTAL_PRICE || 0),
    booked_date: row.BOOKED_DATE || ''
  };
}

const BOOKING_JOIN_SELECT = `
  SELECT
    b.id, b.cid, b.status, b.notes,
    r.start_date, r.end_date, r.room_type, r.requirement,
    r.adults, r.children, r.requests, r.created_at, r.hash,
    p.nights, p.base_amount, p.discount_amount, p.tax_amount, p.total_price, p.booked_date
  FROM booking b
  LEFT JOIN reservation r ON r.id = b.id
  LEFT JOIN pricing p ON p.booking_id = b.id
`;

const oracleStore = {
  async findCustomerByEmail (email) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'SELECT cid, fullname, email, password, phone, isadmin FROM customer WHERE LOWER(email) = LOWER(:email)',
        { email: String(email || '').trim() }
      );
      return mapCustomerRow(res.rows[0]);
    });
  },

  async findCustomerByCid (cid) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'SELECT cid, fullname, email, password, phone, isadmin FROM customer WHERE cid = :cid',
        { cid: Number(cid) }
      );
      return mapCustomerRow(res.rows[0]);
    });
  },

  async getAllCustomers () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'SELECT cid, fullname, email, password, phone, isadmin FROM customer ORDER BY cid ASC'
      );
      return res.rows.map(mapCustomerRow);
    });
  },

  async createCustomer ({ fullname, email, passwordHash, phone = '', isadmin = 0 }) {
    const safeName = truncateUtf8Bytes(fullname, 100);
    const safeEmail = truncateUtf8Bytes(email, 50);
    const safePhone = truncateUtf8Bytes(phone || '', 25);
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `INSERT INTO customer (fullname, email, password, phone, isadmin)
         VALUES (:fullname, :email, :password, :phone, :isadmin)
         RETURNING cid INTO :outCid`,
        {
          fullname: safeName,
          email: safeEmail,
          password: passwordHash,
          phone: safePhone,
          isadmin: isadmin ? 1 : 0,
          outCid: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
        }
      );
      return {
        cid: Number(res.outBinds.outCid[0]),
        fullname: safeName,
        email: safeEmail,
        password: passwordHash,
        phone: safePhone,
        isadmin: isadmin ? 1 : 0
      };
    });
  },

  async updateCustomer (cid, { fullname, phone, passwordHash = null }) {
    const safeName = truncateUtf8Bytes(fullname, 100);
    const safePhone = truncateUtf8Bytes(phone || '', 25);
    return withConnection(async (conn) => {
      const res = passwordHash
        ? await conn.execute(
          'UPDATE customer SET fullname = :fullname, phone = :phone, password = :password WHERE cid = :cid',
          { fullname: safeName, phone: safePhone, password: passwordHash, cid: Number(cid) }
        )
        : await conn.execute(
          'UPDATE customer SET fullname = :fullname, phone = :phone WHERE cid = :cid',
          { fullname: safeName, phone: safePhone, cid: Number(cid) }
        );
      return (res.rowsAffected || 0) > 0;
    });
  },

  async deleteNonAdminCustomer (cid) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'DELETE FROM customer WHERE cid = :cid AND isadmin = 0',
        { cid: Number(cid) }
      );
      return (res.rowsAffected || 0) > 0;
    });
  },

  async hasAdminAccount () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'SELECT COUNT(*) AS CNT FROM customer WHERE isadmin = 1'
      );
      return Number(res.rows[0].CNT) > 0;
    });
  },

  async getRoomPrices () {
    return withConnection(async (conn) => {
      const res = await conn.execute('SELECT room_type, price FROM room_prices');
      const prices = { deluxe: 250, double: 180, single: 150 };
      for (const row of res.rows) {
        prices[String(row.ROOM_TYPE).toLowerCase()] = Number(row.PRICE);
      }
      return prices;
    });
  },

  async getRoomInventory () {
    return withConnection(async (conn) => {
      const res = await conn.execute('SELECT room_type, total_rooms FROM room_prices');
      const inv = { deluxe: 5, double: 8, single: 10 };
      for (const row of res.rows) {
        inv[String(row.ROOM_TYPE).toLowerCase()] = Number(row.TOTAL_ROOMS);
      }
      return inv;
    });
  },

  async getSettings () {
    return withConnection(async (conn) => {
      const res = await conn.execute('SELECT setting_key, setting_value FROM hotel_settings');
      const settings = { deluxeDiscountPct: 10, taxPct: 13 };
      for (const row of res.rows) {
        if (row.SETTING_KEY === 'deluxe_discount_pct') {
          settings.deluxeDiscountPct = Number(row.SETTING_VALUE);
        } else if (row.SETTING_KEY === 'tax_pct') {
          settings.taxPct = Number(row.SETTING_VALUE);
        }
      }
      return settings;
    });
  },

  async setRoomConfig ({ prices, inventory, settings }) {
    return withConnection(async (conn) => {
      try {
        for (const type of ['deluxe', 'double', 'single']) {
          await conn.execute(
            `MERGE INTO room_prices t
             USING (SELECT :roomType AS room_type, :price AS price, :totalRooms AS total_rooms FROM dual) s
             ON (t.room_type = s.room_type)
             WHEN MATCHED THEN UPDATE SET t.price = s.price, t.total_rooms = s.total_rooms
             WHEN NOT MATCHED THEN INSERT (room_type, price, total_rooms) VALUES (s.room_type, s.price, s.total_rooms)`,
            {
              roomType: type,
              price: Number(prices[type]),
              totalRooms: Number(inventory[type])
            },
            { autoCommit: false }
          );
        }
        const pairs = [
          ['deluxe_discount_pct', String(settings.deluxeDiscountPct)],
          ['tax_pct', String(settings.taxPct)]
        ];
        for (const [key, value] of pairs) {
          await conn.execute(
            `MERGE INTO hotel_settings t
             USING (SELECT :k AS setting_key, :v AS setting_value FROM dual) s
             ON (t.setting_key = s.setting_key)
             WHEN MATCHED THEN UPDATE SET t.setting_value = s.setting_value
             WHEN NOT MATCHED THEN INSERT (setting_key, setting_value) VALUES (s.setting_key, s.setting_value)`,
            { k: key, v: value },
            { autoCommit: false }
          );
        }
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    });
  },

  async getAllBookings () {
    return withConnection(async (conn) => {
      const res = await conn.execute(`${BOOKING_JOIN_SELECT} ORDER BY b.id ASC`);
      return res.rows.map(mapBookingRow);
    });
  },

  async getBookingsByCid (cid) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `${BOOKING_JOIN_SELECT} WHERE b.cid = :cid ORDER BY b.id ASC`,
        { cid: Number(cid) }
      );
      return res.rows.map(mapBookingRow);
    });
  },

  async getBookingById (id) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `${BOOKING_JOIN_SELECT} WHERE b.id = :id`,
        { id: Number(id) }
      );
      return mapBookingRow(res.rows[0]);
    });
  },

  async findBookingByCidAndHash (cid, hash) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `${BOOKING_JOIN_SELECT} WHERE b.cid = :cid AND r.hash = :hash`,
        { cid: Number(cid), hash }
      );
      return mapBookingRow(res.rows[0]);
    });
  },

  async countOverlappingBookings (roomType, startDate, endDate, excludeId = null) {
    return withConnection(async (conn) => {
      let sql = `
        SELECT COUNT(*) AS CNT
        FROM booking b
        JOIN reservation r ON r.id = b.id
        WHERE LOWER(r.room_type) = LOWER(:roomType)
          AND UPPER(b.status) IN ('PENDING', 'CONFIRMED')
          AND r.start_date < :endDate
          AND r.end_date > :startDate
      `;
      const binds = {
        roomType: String(roomType || ''),
        startDate,
        endDate
      };
      if (excludeId !== null) {
        sql += ' AND b.id != :excludeId';
        binds.excludeId = Number(excludeId);
      }
      const res = await conn.execute(sql, binds);
      return Number(res.rows[0].CNT || 0);
    });
  },

  async createBooking ({ cid, start, end, type, requirement, adults, children, requests, hash, nights, base_amount, discount_amount, tax_amount, total_price, booked_date }) {
    const safeRequests = truncateUtf8Bytes(requests || '', 500);
    return withConnection(async (conn) => {
      const bRes = await conn.execute(
        'INSERT INTO booking (cid, status) VALUES (:cid, :status) RETURNING id INTO :outId',
        {
          cid: Number(cid),
          status: 'PENDING',
          outId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
        },
        { autoCommit: false }
      );
      const id = Number(bRes.outBinds.outId[0]);

      try {
        await conn.execute(
          `INSERT INTO reservation (id, start_date, end_date, room_type, requirement, adults, children, requests, hash)
           VALUES (:id, :startDate, :endDate, :roomType, :requirement, :adults, :children, :requests, :hash)`,
          {
            id,
            startDate: start,
            endDate: end,
            roomType: type,
            requirement,
            adults: Number(adults),
            children: Number(children),
            requests: safeRequests,
            hash
          },
          { autoCommit: false }
        );

        await conn.execute(
          `INSERT INTO pricing (booking_id, nights, base_amount, discount_amount, tax_amount, total_price, booked_date)
           VALUES (:bookingId, :nights, :baseAmount, :discountAmount, :taxAmount, :totalPrice, :bookedDate)`,
          {
            bookingId: id,
            nights: Number(nights),
            baseAmount: Number(base_amount),
            discountAmount: Number(discount_amount),
            taxAmount: Number(tax_amount),
            totalPrice: Number(total_price),
            bookedDate: booked_date
          },
          { autoCommit: false }
        );

        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      }

      return {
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
        requests: safeRequests,
        timestamp: new Date().toISOString(),
        hash,
        nights: Number(nights),
        base_amount: Number(base_amount),
        discount_amount: Number(discount_amount),
        tax_amount: Number(tax_amount),
        total_price: Number(total_price),
        booked_date
      };
    });
  },

  async getBookingStatus (id) {
    return withConnection(async (conn) => {
      const res = await conn.execute('SELECT status FROM booking WHERE id = :id', { id: Number(id) });
      return res.rows[0] ? String(res.rows[0].STATUS).toUpperCase() : null;
    });
  },

  async updateBookingStatus (id, status) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'UPDATE booking SET status = :status WHERE id = :id',
        { id: Number(id), status }
      );
      return (res.rowsAffected || 0) > 0;
    });
  },

  async updateBookingNotes (id, notes) {
    const safeNotes = truncateUtf8Bytes(notes || '', 500);
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'UPDATE booking SET notes = :notes WHERE id = :id',
        { id: Number(id), notes: safeNotes }
      );
      return (res.rowsAffected || 0) > 0;
    });
  },

  async updateBookingDates (id, { start, end, nights, base_amount, discount_amount, tax_amount, total_price }) {
    return withConnection(async (conn) => {
      try {
        const rRes = await conn.execute(
          'UPDATE reservation SET start_date = :startDate, end_date = :endDate WHERE id = :id',
          { id: Number(id), startDate: start, endDate: end },
          { autoCommit: false }
        );
        if ((rRes.rowsAffected || 0) === 0) {
          await conn.rollback();
          return false;
        }
        await conn.execute(
          `UPDATE pricing
           SET nights = :nights, base_amount = :baseAmount, discount_amount = :discountAmount,
               tax_amount = :taxAmount, total_price = :totalPrice
           WHERE booking_id = :bookingId`,
          {
            bookingId: Number(id),
            nights: Number(nights),
            baseAmount: Number(base_amount),
            discountAmount: Number(discount_amount),
            taxAmount: Number(tax_amount),
            totalPrice: Number(total_price)
          },
          { autoCommit: false }
        );
        await conn.commit();
        return true;
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    });
  },

  async deleteBooking (id) {
    return withConnection(async (conn) => {
      const res = await conn.execute('DELETE FROM booking WHERE id = :id', { id: Number(id) });
      return (res.rowsAffected || 0) > 0;
    });
  },

  async expirePastPendingBookings (todayStr) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `${BOOKING_JOIN_SELECT} WHERE UPPER(b.status) = 'PENDING' AND r.end_date < :todayStr`,
        { todayStr }
      );
      if (!res.rows || res.rows.length === 0) return [];
      const expired = [];
      const defaultNote = 'Expired automatically (unapproved past check-out)';
      for (const row of res.rows) {
        const mapped = mapBookingRow(row);
        const upd = await conn.execute(
          `UPDATE booking
           SET status = 'EXPIRED',
               notes = CASE WHEN notes IS NULL OR TRIM(notes) IS NULL THEN :defaultNote ELSE notes END
           WHERE id = :id AND UPPER(status) = 'PENDING'`,
          { id: mapped.id, defaultNote }
        );
        if ((upd.rowsAffected || 0) > 0) {
          mapped.status = 'EXPIRED';
          if (!String(mapped.notes || '').trim()) mapped.notes = defaultNote;
          expired.push(mapped);
        }
      }
      return expired;
    });
  },

  async getAllReviews () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT rv.review_id, rv.booking_id, rv.cid, rv.room_type, rv.rating, rv.title, rv.review_comment, rv.created_at,
                c.fullname AS guest_name
         FROM review rv
         LEFT JOIN customer c ON c.cid = rv.cid
         ORDER BY rv.created_at DESC, rv.review_id DESC`
      );
      return res.rows.map((row) => ({
        id: Number(row.REVIEW_ID),
        booking_id: Number(row.BOOKING_ID),
        cid: Number(row.CID),
        guest_name: row.GUEST_NAME || 'Guest',
        room_type: row.ROOM_TYPE,
        rating: Number(row.RATING),
        title: row.TITLE,
        comment: row.REVIEW_COMMENT,
        created_at: row.CREATED_AT instanceof Date ? row.CREATED_AT.toISOString() : String(row.CREATED_AT || '')
      }));
    });
  },

  async getReviewByBookingId (bookingId) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT rv.review_id, rv.booking_id, rv.cid, rv.room_type, rv.rating, rv.title, rv.review_comment, rv.created_at,
                c.fullname AS guest_name
         FROM review rv
         LEFT JOIN customer c ON c.cid = rv.cid
         WHERE rv.booking_id = :bookingId`,
        { bookingId: Number(bookingId) }
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: Number(row.REVIEW_ID),
        booking_id: Number(row.BOOKING_ID),
        cid: Number(row.CID),
        guest_name: row.GUEST_NAME || 'Guest',
        room_type: row.ROOM_TYPE,
        rating: Number(row.RATING),
        title: row.TITLE,
        comment: row.REVIEW_COMMENT,
        created_at: row.CREATED_AT instanceof Date ? row.CREATED_AT.toISOString() : String(row.CREATED_AT || '')
      };
    });
  },

  async createOrUpdateReview ({ booking_id, cid, room_type, rating, title, comment }) {
    const safeTitle = truncateUtf8Bytes(title, 120);
    const safeComment = truncateUtf8Bytes(comment, 500);
    return withConnection(async (conn) => {
      await conn.execute(
        `MERGE INTO review t
         USING (SELECT :bookingId AS booking_id, :cid AS cid, :roomType AS room_type, :rating AS rating, :title AS title, :reviewComment AS review_comment FROM dual) s
         ON (t.booking_id = s.booking_id)
         WHEN MATCHED THEN UPDATE SET t.rating = s.rating, t.title = s.title, t.review_comment = s.review_comment, t.created_at = CURRENT_TIMESTAMP
         WHEN NOT MATCHED THEN INSERT (booking_id, cid, room_type, rating, title, review_comment)
           VALUES (s.booking_id, s.cid, s.room_type, s.rating, s.title, s.review_comment)`,
        {
          bookingId: Number(booking_id),
          cid: Number(cid),
          roomType: room_type,
          rating: Number(rating),
          title: safeTitle,
          reviewComment: safeComment
        }
      );
      const res = await conn.execute(
        `SELECT rv.review_id, rv.booking_id, rv.cid, rv.room_type, rv.rating, rv.title, rv.review_comment, rv.created_at,
                c.fullname AS guest_name
         FROM review rv
         LEFT JOIN customer c ON c.cid = rv.cid
         WHERE rv.booking_id = :bookingId`,
        { bookingId: Number(booking_id) }
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: Number(row.REVIEW_ID),
        booking_id: Number(row.BOOKING_ID),
        cid: Number(row.CID),
        guest_name: row.GUEST_NAME || 'Guest',
        room_type: row.ROOM_TYPE,
        rating: Number(row.RATING),
        title: row.TITLE,
        comment: row.REVIEW_COMMENT,
        created_at: row.CREATED_AT instanceof Date ? row.CREATED_AT.toISOString() : String(row.CREATED_AT || '')
      };
    });
  },

  async deleteReview (reviewId) {
    return withConnection(async (conn) => {
      const res = await conn.execute('DELETE FROM review WHERE review_id = :id', { id: Number(reviewId) });
      return (res.rowsAffected || 0) > 0;
    });
  },

  async createEmailLog ({ booking_id = null, cid = null, recipient_email, event_type, subject, body, delivery_mode = 'in_app', status = 'LOGGED' }) {
    const safeEmail = truncateUtf8Bytes(recipient_email, 100);
    const safeEventType = truncateUtf8Bytes(event_type, 50);
    const safeSubject = truncateUtf8Bytes(subject, 200);
    const safeBody = truncateUtf8Bytes(body, 2000);
    const safeMode = truncateUtf8Bytes(delivery_mode, 20);
    const safeStatus = truncateUtf8Bytes(status, 20);
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `INSERT INTO email_notification (booking_id, cid, recipient_email, event_type, subject, body, delivery_mode, status)
         VALUES (:bookingId, :cid, :recipientEmail, :eventType, :subject, :body, :deliveryMode, :status)
         RETURNING id INTO :outId`,
        {
          bookingId: booking_id != null ? Number(booking_id) : null,
          cid: cid != null ? Number(cid) : null,
          recipientEmail: safeEmail,
          eventType: safeEventType,
          subject: safeSubject,
          body: safeBody,
          deliveryMode: safeMode,
          status: safeStatus,
          outId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
        }
      );
      return {
        id: Number(res.outBinds.outId[0]),
        booking_id: booking_id != null ? Number(booking_id) : null,
        cid: cid != null ? Number(cid) : null,
        recipient_email: safeEmail,
        event_type: safeEventType,
        subject: safeSubject,
        body: safeBody,
        delivery_mode: safeMode,
        status: safeStatus,
        created_at: new Date().toISOString()
      };
    });
  },

  async getAllEmailLogs () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT id, booking_id, cid, recipient_email, event_type, subject, body, delivery_mode, status, created_at
         FROM email_notification
         ORDER BY id DESC`
      );
      return res.rows.map((row) => ({
        id: Number(row.ID),
        booking_id: row.BOOKING_ID != null ? Number(row.BOOKING_ID) : null,
        cid: row.CID != null ? Number(row.CID) : null,
        recipient_email: row.RECIPIENT_EMAIL,
        event_type: row.EVENT_TYPE,
        subject: row.SUBJECT,
        body: row.BODY,
        delivery_mode: row.DELIVERY_MODE,
        status: row.STATUS,
        created_at: row.CREATED_AT instanceof Date ? row.CREATED_AT.toISOString() : String(row.CREATED_AT || '')
      }));
    });
  },

  async getEmailLogsByCid (cid) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT id, booking_id, cid, recipient_email, event_type, subject, body, delivery_mode, status, created_at
         FROM email_notification
         WHERE cid = :cid
         ORDER BY id DESC`,
        { cid: Number(cid) }
      );
      return res.rows.map((row) => ({
        id: Number(row.ID),
        booking_id: row.BOOKING_ID != null ? Number(row.BOOKING_ID) : null,
        cid: row.CID != null ? Number(row.CID) : null,
        recipient_email: row.RECIPIENT_EMAIL,
        event_type: row.EVENT_TYPE,
        subject: row.SUBJECT,
        body: row.BODY,
        delivery_mode: row.DELIVERY_MODE,
        status: row.STATUS,
        created_at: row.CREATED_AT instanceof Date ? row.CREATED_AT.toISOString() : String(row.CREATED_AT || '')
      }));
    });
  },

  async hasReminderForBooking (bookingId, checkInDate = null) {
    return withConnection(async (conn) => {
      let sql = `SELECT COUNT(*) AS CNT FROM email_notification WHERE booking_id = :bookingId AND event_type = 'CHECKIN_REMINDER'`;
      const binds = { bookingId: Number(bookingId) };
      if (checkInDate) {
        sql += ' AND body LIKE :datePattern';
        binds.datePattern = `%Check-in: ${checkInDate}%`;
      }
      const res = await conn.execute(sql, binds);
      return Number(res.rows[0].CNT || 0) > 0;
    });
  }
};

module.exports = {
  initOraclePool,
  closeOraclePool,
  oracleStore
};
