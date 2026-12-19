'use strict';

const oracledb = require('oracledb');
const { truncateUtf8Bytes, formatRoomTypeLabel, round2, dateToday } = require('../helpers');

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
    isadmin: Number(row.ISADMIN || 0),
    is_verified: Number(row.IS_VERIFIED || 0),
    created_at: row.CREATED_AT instanceof Date ? row.CREATED_AT.toISOString() : String(row.CREATED_AT || '')
  };
}

function mapRoomRow (row) {
  if (!row) return null;
  return {
    room_id: Number(row.ROOM_ID),
    room_number: row.ROOM_NUMBER,
    room_type: formatRoomTypeLabel(row.ROOM_TYPE),
    floor: Number(row.FLOOR || 1),
    housekeeping_status: String(row.HOUSEKEEPING_STATUS || 'AVAILABLE').toUpperCase(),
    current_booking_id: row.CURRENT_BOOKING_ID != null ? Number(row.CURRENT_BOOKING_ID) : null
  };
}

function mapBookingRow (row) {
  if (!row) return null;
  return {
    id: Number(row.ID),
    cid: Number(row.CID),
    room_id: row.ROOM_ID != null ? Number(row.ROOM_ID) : null,
    room_number: row.ROOM_NUMBER || null,
    status: String(row.STATUS || 'PENDING').toUpperCase(),
    notes: row.NOTES || '',
    checked_in_at: row.CHECKED_IN_AT instanceof Date ? row.CHECKED_IN_AT.toISOString() : (row.CHECKED_IN_AT ? String(row.CHECKED_IN_AT) : null),
    checked_out_at: row.CHECKED_OUT_AT instanceof Date ? row.CHECKED_OUT_AT.toISOString() : (row.CHECKED_OUT_AT ? String(row.CHECKED_OUT_AT) : null),
    cancelled_at: row.CANCELLED_AT instanceof Date ? row.CANCELLED_AT.toISOString() : (row.CANCELLED_AT ? String(row.CANCELLED_AT) : null),
    cancellation_reason: row.CANCELLATION_REASON || '',
    start: row.START_DATE,
    end: row.END_DATE,
    type: formatRoomTypeLabel(row.ROOM_TYPE),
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
    extra_charges: Number(row.EXTRA_CHARGES || 0),
    total_price: Number(row.TOTAL_PRICE || 0),
    payment_status: String(row.PAYMENT_STATUS || 'UNPAID').toUpperCase(),
    booked_date: row.BOOKED_DATE || ''
  };
}

const BOOKING_JOIN_SELECT = `
  SELECT
    b.id, b.cid, b.room_id, rm.room_number, b.status, b.notes,
    b.checked_in_at, b.checked_out_at, b.cancelled_at, b.cancellation_reason,
    TO_CHAR(r.start_date, 'YYYY-MM-DD') AS start_date,
    TO_CHAR(r.end_date, 'YYYY-MM-DD') AS end_date,
    r.room_type, r.requirement,
    r.adults, r.children, r.requests, r.created_at, r.hash,
    p.nights, p.base_amount, p.discount_amount, p.tax_amount, p.extra_charges,
    p.total_price, p.payment_status, p.booked_date
  FROM booking b
  LEFT JOIN rooms rm ON rm.room_id = b.room_id
  LEFT JOIN reservation r ON r.id = b.id
  LEFT JOIN pricing p ON p.booking_id = b.id
`;

const oracleStore = {
  async findCustomerByEmail (email) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'SELECT cid, fullname, email, password, phone, isadmin, is_verified, created_at FROM customer WHERE LOWER(email) = LOWER(:email)',
        { email: String(email || '').trim() }
      );
      return mapCustomerRow(res.rows[0]);
    });
  },

  async findCustomerByCid (cid) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'SELECT cid, fullname, email, password, phone, isadmin, is_verified, created_at FROM customer WHERE cid = :cid',
        { cid: Number(cid) }
      );
      return mapCustomerRow(res.rows[0]);
    });
  },

  async getAllCustomers () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'SELECT cid, fullname, email, password, phone, isadmin, is_verified, created_at FROM customer ORDER BY cid ASC'
      );
      return res.rows.map(mapCustomerRow);
    });
  },

  async createCustomer ({ fullname, email, passwordHash, phone = '', isadmin = 0 }) {
    const safeName = truncateUtf8Bytes(fullname, 100);
    const safeEmail = truncateUtf8Bytes(email, 120);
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
        isadmin: isadmin ? 1 : 0,
        is_verified: 0,
        created_at: new Date().toISOString()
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

  async getRooms () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT r.room_id, r.room_number, r.room_type, r.floor, r.housekeeping_status,
                (SELECT MAX(b.id) FROM booking b WHERE b.room_id = r.room_id AND UPPER(b.status) = 'CHECKED_IN') AS current_booking_id
         FROM rooms r
         ORDER BY r.room_number ASC`
      );
      return res.rows.map(mapRoomRow)
        .sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true }));
    });
  },

  async getRoomById (roomId) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT r.room_id, r.room_number, r.room_type, r.floor, r.housekeeping_status,
                (SELECT MAX(b.id) FROM booking b WHERE b.room_id = r.room_id AND UPPER(b.status) = 'CHECKED_IN') AS current_booking_id
         FROM rooms r
         WHERE r.room_id = :roomId`,
        { roomId: Number(roomId) }
      );
      return mapRoomRow(res.rows[0]);
    });
  },

  async getMaintenanceRoomCountByType (roomType) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT COUNT(*) AS CNT FROM rooms WHERE LOWER(room_type) = LOWER(:roomType) AND UPPER(housekeeping_status) = 'MAINTENANCE'`,
        { roomType: String(roomType || '').toLowerCase() }
      );
      return Number(res.rows[0].CNT || 0);
    });
  },

  async updateRoomHousekeepingStatus (roomId, housekeepingStatus) {
    const nextStatus = String(housekeepingStatus || '').toUpperCase().trim();
    if (!['AVAILABLE', 'NEEDS_CLEANING', 'MAINTENANCE'].includes(nextStatus)) {
      return { ok: false, error: 'Invalid housekeeping status.' };
    }
    return withConnection(async (conn) => {
      const roomRes = await conn.execute(
        'SELECT room_id, room_number, housekeeping_status FROM rooms WHERE room_id = :roomId',
        { roomId: Number(roomId) }
      );
      const room = roomRes.rows[0];
      if (!room) return { ok: false, error: 'Room not found.' };

      const activeRes = await conn.execute(
        `SELECT COUNT(*) AS CNT FROM booking WHERE room_id = :roomId AND UPPER(status) = 'CHECKED_IN'`,
        { roomId: Number(roomId) }
      );
      if (Number(activeRes.rows[0].CNT || 0) > 0) {
        return { ok: false, error: `Room ${room.ROOM_NUMBER} is currently occupied by a checked-in guest. Check out the guest first.` };
      }

      await conn.execute(
        'UPDATE rooms SET housekeeping_status = :status WHERE room_id = :roomId',
        { status: nextStatus, roomId: Number(roomId) }
      );
      return { ok: true, room_number: room.ROOM_NUMBER, housekeeping_status: nextStatus };
    });
  },

  async setRoomConfig ({ prices, inventory, settings }) {
    return withConnection(async (conn) => {
      try {
        const floorMap = { single: 1, double: 2, deluxe: 3 };
        const occRes = await conn.execute(
          `SELECT LOWER(r.room_type) AS ROOM_TYPE, COUNT(*) AS CNT
           FROM booking b
           JOIN rooms r ON r.room_id = b.room_id
           WHERE UPPER(b.status) = 'CHECKED_IN'
           GROUP BY LOWER(r.room_type)`,
          {},
          { autoCommit: false }
        );
        const occupiedByType = new Map();
        for (const row of occRes.rows) {
          occupiedByType.set(String(row.ROOM_TYPE).toLowerCase(), Number(row.CNT || 0));
        }

        for (const type of ['deluxe', 'double', 'single']) {
          const targetCount = Number(inventory[type]);
          const occ = occupiedByType.get(type) || 0;
          if (targetCount < occ) {
            await conn.rollback();
            return {
              ok: false,
              error: `Cannot reduce ${formatRoomTypeLabel(type)} rooms to ${targetCount} while ${occ} room(s) are currently occupied.`
            };
          }
        }

        const allRoomsRes = await conn.execute(
          'SELECT room_id, room_number, LOWER(room_type) AS ROOM_TYPE, UPPER(housekeeping_status) AS HK_STATUS FROM rooms',
          {},
          { autoCommit: false }
        );
        const usedNums = new Set(allRoomsRes.rows.map((r) => String(r.ROOM_NUMBER)));

        for (const type of ['deluxe', 'double', 'single']) {
          await conn.execute(
            `MERGE INTO room_prices t
             USING (SELECT :roomType AS room_type, :price AS price, :totalRooms AS total_rooms FROM dual) s
             ON (t.room_type = s.room_type)
             WHEN MATCHED THEN UPDATE SET t.price = s.price, t.total_rooms = s.total_rooms
             WHEN NOT MATCHED THEN INSERT (room_type, price, total_rooms) VALUES (s.room_type, s.price, s.total_rooms)`,
            {
              roomType: type,
              price: round2(Number(prices[type])),
              totalRooms: Number(inventory[type])
            },
            { autoCommit: false }
          );

          const matching = allRoomsRes.rows
            .filter((r) => String(r.ROOM_TYPE).toLowerCase() === type)
            .sort((a, b) => String(a.ROOM_NUMBER).localeCompare(String(b.ROOM_NUMBER), undefined, { numeric: true }));
          const currentCount = matching.length;
          const targetCount = Number(inventory[type]);
          const floor = floorMap[type];

          if (targetCount > currentCount) {
            const baseNum = floor * 100;
            let offset = 1;
            let added = 0;
            while (currentCount + added < targetCount) {
              const candidate = String(baseNum + offset);
              offset++;
              if (usedNums.has(candidate)) continue;
              usedNums.add(candidate);
              await conn.execute(
                `INSERT INTO rooms (room_number, room_type, floor, housekeeping_status)
                 VALUES (:roomNumber, :roomType, :floor, 'AVAILABLE')`,
                { roomNumber: candidate, roomType: type, floor },
                { autoCommit: false }
              );
              added++;
            }
          } else if (targetCount < currentCount) {
            let toRemove = currentCount - targetCount;
            const candidates = [...matching].reverse().filter((r) => String(r.HK_STATUS).toUpperCase() !== 'OCCUPIED');
            for (const rm of candidates) {
              if (toRemove <= 0) break;
              await conn.execute(
                'DELETE FROM rooms WHERE room_id = :roomId',
                { roomId: Number(rm.ROOM_ID) },
                { autoCommit: false }
              );
              toRemove--;
            }
          }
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
        return { ok: true };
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
          AND UPPER(b.status) IN ('PENDING', 'CONFIRMED', 'CHECKED_IN')
          AND r.start_date < TO_DATE(:endDate, 'YYYY-MM-DD')
          AND r.end_date > TO_DATE(:startDate, 'YYYY-MM-DD')
      `;
      const binds = {
        roomType: String(roomType || '').toLowerCase(),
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
    const normalizedType = String(type || '').toLowerCase();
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
           VALUES (:id, TO_DATE(:startDate, 'YYYY-MM-DD'), TO_DATE(:endDate, 'YYYY-MM-DD'), :roomType, :requirement, :adults, :children, :requests, :hash)`,
          {
            id,
            startDate: start,
            endDate: end,
            roomType: normalizedType,
            requirement,
            adults: Number(adults),
            children: Number(children),
            requests: safeRequests,
            hash
          },
          { autoCommit: false }
        );

        await conn.execute(
          `INSERT INTO pricing (booking_id, nights, base_amount, discount_amount, tax_amount, extra_charges, total_price, payment_status, booked_date)
           VALUES (:bookingId, :nights, :baseAmount, :discountAmount, :taxAmount, 0, :totalPrice, 'UNPAID', :bookedDate)`,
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
        type: formatRoomTypeLabel(normalizedType),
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
        extra_charges: 0,
        total_price: Number(total_price),
        payment_status: 'UNPAID',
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

  async updateBookingStatus (id, status, reason = '') {
    const upper = String(status || '').toUpperCase();
    return withConnection(async (conn) => {
      if (upper === 'CANCELLED') {
        const res = await conn.execute(
          `UPDATE booking
           SET status = 'CANCELLED', cancelled_at = CURRENT_TIMESTAMP, cancellation_reason = :reason
           WHERE id = :id`,
          { id: Number(id), reason: truncateUtf8Bytes(reason || '', 250) }
        );
        return (res.rowsAffected || 0) > 0;
      }
      const res = await conn.execute(
        'UPDATE booking SET status = :status WHERE id = :id',
        { id: Number(id), status: upper }
      );
      return (res.rowsAffected || 0) > 0;
    });
  },

  async checkInBooking (bookingId, roomId, notes = null, { allowEarly = false } = {}) {
    return withConnection(async (conn) => {
      try {
        const bRes = await conn.execute(
          `${BOOKING_JOIN_SELECT} WHERE b.id = :id`,
          { id: Number(bookingId) },
          { autoCommit: false }
        );
        const booking = mapBookingRow(bRes.rows[0]);
        if (!booking) {
          await conn.rollback();
          return { ok: false, error: 'Reservation not found.' };
        }
        if (String(booking.status).toUpperCase() !== 'CONFIRMED') {
          await conn.rollback();
          return { ok: false, error: 'Only CONFIRMED reservations can be checked in.' };
        }
        const todayStr = dateToday(0);
        if (booking.start && todayStr < booking.start && !allowEarly) {
          await conn.rollback();
          return {
            ok: false,
            code: 'EARLY_CHECKIN',
            error: `This reservation is scheduled to start on ${booking.start}. Confirm early check-in to proceed.`
          };
        }

        const rRes = await conn.execute(
          'SELECT room_id, room_number, room_type, floor, housekeeping_status FROM rooms WHERE room_id = :roomId',
          { roomId: Number(roomId) },
          { autoCommit: false }
        );
        const room = rRes.rows[0];
        if (!room) {
          await conn.rollback();
          return { ok: false, error: 'Selected room not found.' };
        }
        if (String(room.ROOM_TYPE).toLowerCase() !== String(booking.type).toLowerCase()) {
          await conn.rollback();
          return { ok: false, error: `Room ${room.ROOM_NUMBER} is a ${formatRoomTypeLabel(room.ROOM_TYPE)} room, not ${booking.type}.` };
        }
        if (String(room.HOUSEKEEPING_STATUS).toUpperCase() !== 'AVAILABLE') {
          await conn.rollback();
          return { ok: false, error: `Room ${room.ROOM_NUMBER} is currently ${room.HOUSEKEEPING_STATUS} and cannot be assigned.` };
        }

        let mergedNotes = booking.notes || '';
        if (notes !== null && String(notes).trim() !== '') {
          mergedNotes = truncateUtf8Bytes(String(notes).trim(), 500);
        } else if (booking.start && todayStr < booking.start && !mergedNotes.includes('Early check-in')) {
          mergedNotes = truncateUtf8Bytes(mergedNotes ? `${mergedNotes} | Early check-in` : 'Early check-in', 500);
        }

        await conn.execute(
          `UPDATE booking
           SET status = 'CHECKED_IN', room_id = :roomId, checked_in_at = CURRENT_TIMESTAMP, notes = :notes
           WHERE id = :id AND UPPER(status) = 'CONFIRMED'`,
          { id: Number(bookingId), roomId: Number(roomId), notes: mergedNotes },
          { autoCommit: false }
        );

        await conn.execute(
          `UPDATE rooms SET housekeeping_status = 'OCCUPIED' WHERE room_id = :roomId`,
          { roomId: Number(roomId) },
          { autoCommit: false }
        );

        await conn.commit();
        const updated = await this.getBookingById(bookingId);
        return { ok: true, booking: updated, early: Boolean(booking.start && todayStr < booking.start) };
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    });
  },

  async swapBookingRoom (bookingId, newRoomId, notes = null) {
    return withConnection(async (conn) => {
      try {
        const bRes = await conn.execute(
          `${BOOKING_JOIN_SELECT} WHERE b.id = :id`,
          { id: Number(bookingId) },
          { autoCommit: false }
        );
        const booking = mapBookingRow(bRes.rows[0]);
        if (!booking) {
          await conn.rollback();
          return { ok: false, error: 'Reservation not found.' };
        }
        if (String(booking.status).toUpperCase() !== 'CHECKED_IN') {
          await conn.rollback();
          return { ok: false, error: 'Only CHECKED IN reservations can transfer rooms.' };
        }

        const rRes = await conn.execute(
          'SELECT room_id, room_number, room_type, housekeeping_status FROM rooms WHERE room_id = :roomId',
          { roomId: Number(newRoomId) },
          { autoCommit: false }
        );
        const newRoom = rRes.rows[0];
        if (!newRoom) {
          await conn.rollback();
          return { ok: false, error: 'Selected destination room not found.' };
        }
        if (Number(booking.room_id) === Number(newRoom.ROOM_ID)) {
          await conn.rollback();
          return { ok: false, error: 'Guest is already assigned to that room.' };
        }
        if (String(newRoom.ROOM_TYPE).toLowerCase() !== String(booking.type).toLowerCase()) {
          await conn.rollback();
          return { ok: false, error: `Room ${newRoom.ROOM_NUMBER} is a ${formatRoomTypeLabel(newRoom.ROOM_TYPE)} room, not ${booking.type}.` };
        }
        if (String(newRoom.HOUSEKEEPING_STATUS).toUpperCase() !== 'AVAILABLE') {
          await conn.rollback();
          return { ok: false, error: `Room ${newRoom.ROOM_NUMBER} is currently ${newRoom.HOUSEKEEPING_STATUS} and cannot be assigned.` };
        }

        const oldRoomNumber = booking.room_number || null;
        if (booking.room_id) {
          await conn.execute(
            `UPDATE rooms SET housekeeping_status = 'NEEDS_CLEANING' WHERE room_id = :oldRoomId`,
            { oldRoomId: Number(booking.room_id) },
            { autoCommit: false }
          );
        }
        await conn.execute(
          `UPDATE rooms SET housekeeping_status = 'OCCUPIED' WHERE room_id = :newRoomId`,
          { newRoomId: Number(newRoom.ROOM_ID) },
          { autoCommit: false }
        );

        const cleanNote = notes !== null ? String(notes).trim() : '';
        const transferTag = oldRoomNumber
          ? `Room transfer: ${oldRoomNumber} -> ${newRoom.ROOM_NUMBER}`
          : `Assigned Room ${newRoom.ROOM_NUMBER}`;
        const noteText = cleanNote ? `${transferTag} (${cleanNote})` : transferTag;
        const mergedNotes = truncateUtf8Bytes(booking.notes ? `${booking.notes} | ${noteText}` : noteText, 500);

        await conn.execute(
          `UPDATE booking SET room_id = :newRoomId, notes = :notes WHERE id = :id AND UPPER(status) = 'CHECKED_IN'`,
          { id: Number(bookingId), newRoomId: Number(newRoom.ROOM_ID), notes: mergedNotes },
          { autoCommit: false }
        );
        await conn.execute(
          `UPDATE food_orders SET room_number = :newRoomNumber WHERE booking_id = :id AND UPPER(status) IN ('PENDING', 'PREPARING')`,
          { id: Number(bookingId), newRoomNumber: String(newRoom.ROOM_NUMBER) },
          { autoCommit: false }
        );

        await conn.commit();
        const updated = await this.getBookingById(bookingId);
        return { ok: true, booking: updated, oldRoomNumber, newRoomNumber: newRoom.ROOM_NUMBER };
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    });
  },

  async checkOutBooking (bookingId, { extraCharges = 0, notes = null, paymentStatus = 'PAID', paymentMethod = 'CASH', transactionRef = '', paymentAmount = null } = {}) {
    const safeExtra = Math.max(0, round2(Number(extraCharges || 0)));
    const allowedPayStatuses = ['UNPAID', 'PARTIAL', 'PAID', 'REFUNDED'];
    const safePayStatus = allowedPayStatuses.includes(String(paymentStatus || '').toUpperCase())
      ? String(paymentStatus).toUpperCase()
      : 'PAID';
    const allowedMethods = ['CASH', 'CARD', 'ESEWA', 'KHALTI', 'BANK_TRANSFER'];
    const safeMethod = allowedMethods.includes(String(paymentMethod || '').toUpperCase())
      ? String(paymentMethod).toUpperCase()
      : 'CASH';
    return withConnection(async (conn) => {
      try {
        const bRes = await conn.execute(
          `${BOOKING_JOIN_SELECT} WHERE b.id = :id`,
          { id: Number(bookingId) },
          { autoCommit: false }
        );
        const booking = mapBookingRow(bRes.rows[0]);
        if (!booking) {
          await conn.rollback();
          return { ok: false, error: 'Reservation not found.' };
        }
        if (String(booking.status).toUpperCase() !== 'CHECKED_IN') {
          await conn.rollback();
          return { ok: false, error: 'Only CHECKED IN reservations can be checked out.' };
        }

        const todayStr = dateToday(0);
        let timing = 'ON_TIME';
        if (booking.end && todayStr < booking.end) timing = 'EARLY';
        else if (booking.end && todayStr > booking.end) timing = 'LATE';

        const timingNote = timing === 'EARLY'
          ? 'Early check-out'
          : (timing === 'LATE' ? 'Late check-out' : '');
        const cleanUserNote = notes !== null ? String(notes).trim() : '';
        let finalNotes = booking.notes || '';
        if (cleanUserNote) {
          finalNotes = cleanUserNote;
          if (timingNote && !finalNotes.includes(timingNote)) {
            finalNotes = `${finalNotes} | ${timingNote}`;
          }
          finalNotes = truncateUtf8Bytes(finalNotes, 500);
        } else if (timingNote && !finalNotes.includes(timingNote)) {
          finalNotes = truncateUtf8Bytes(finalNotes ? `${finalNotes} | ${timingNote}` : timingNote, 500);
        }

        await conn.execute(
          `UPDATE booking
           SET status = 'CHECKED_OUT', checked_out_at = CURRENT_TIMESTAMP, notes = :notes
           WHERE id = :id AND UPPER(status) = 'CHECKED_IN'`,
          { id: Number(bookingId), notes: finalNotes },
          { autoCommit: false }
        );

        await conn.execute(
          `UPDATE pricing
           SET payment_status = :payStatus,
               extra_charges = extra_charges + :extra,
               total_price = total_price + :extra
           WHERE booking_id = :bookingId`,
          { bookingId: Number(bookingId), payStatus: safePayStatus, extra: safeExtra },
          { autoCommit: false }
        );

        let recordedPayment = null;
        if (safePayStatus === 'PAID' || safePayStatus === 'PARTIAL' || safePayStatus === 'REFUNDED') {
          const paidRes = await conn.execute(
            `SELECT NVL(SUM(CASE WHEN UPPER(status) = 'PAID' THEN amount ELSE 0 END), 0) AS PAID_SUM
             FROM payments WHERE booking_id = :bookingId`,
            { bookingId: Number(bookingId) },
            { autoCommit: false }
          );
          const existingPaid = Number(paidRes.rows[0].PAID_SUM || 0);
          const newTotal = round2(Number(booking.total_price || 0) + safeExtra);
          const dueAmount = Math.max(0, round2(newTotal - existingPaid));
          const amt = paymentAmount !== null && paymentAmount !== undefined && Number(paymentAmount) > 0
            ? round2(Number(paymentAmount))
            : (safePayStatus === 'PAID' ? dueAmount : 0);
          if (amt > 0) {
            const safeRef = truncateUtf8Bytes(String(transactionRef || '').trim(), 100);
            const payRowStatus = safePayStatus === 'REFUNDED' ? 'REFUNDED' : 'PAID';
            const pRes = await conn.execute(
              `INSERT INTO payments (booking_id, amount, method, transaction_ref, status)
               VALUES (:bookingId, :amount, :method, :ref, :status)
               RETURNING payment_id INTO :outId`,
              {
                bookingId: Number(bookingId),
                amount: amt,
                method: safeMethod,
                ref: safeRef,
                status: payRowStatus,
                outId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
              },
              { autoCommit: false }
            );
            recordedPayment = {
              payment_id: Number(pRes.outBinds.outId[0]),
              booking_id: Number(bookingId),
              amount: amt,
              method: safeMethod,
              transaction_ref: safeRef,
              status: payRowStatus,
              paid_at: new Date().toISOString()
            };
          }
        }

        if (booking.room_id) {
          await conn.execute(
            `UPDATE rooms SET housekeeping_status = 'NEEDS_CLEANING' WHERE room_id = :roomId`,
            { roomId: Number(booking.room_id) },
            { autoCommit: false }
          );
        }

        await conn.commit();
        const updated = await this.getBookingById(bookingId);
        return { ok: true, booking: updated, timing, extraCharges: safeExtra, payment: recordedPayment };
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    });
  },

  async recordPayment ({ booking_id, amount, method = 'CASH', transaction_ref = '', status = 'PAID' }) {
    const bid = Number(booking_id);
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
    const safeRef = truncateUtf8Bytes(String(transaction_ref || '').trim(), 100);

    return withConnection(async (conn) => {
      try {
        const bRes = await conn.execute(
          `${BOOKING_JOIN_SELECT} WHERE b.id = :id`,
          { id: bid },
          { autoCommit: false }
        );
        const booking = mapBookingRow(bRes.rows[0]);
        if (!booking) {
          await conn.rollback();
          return { ok: false, error: 'Reservation not found.' };
        }

        const pRes = await conn.execute(
          `INSERT INTO payments (booking_id, amount, method, transaction_ref, status)
           VALUES (:bookingId, :amount, :method, :ref, :status)
           RETURNING payment_id INTO :outId`,
          {
            bookingId: bid,
            amount: safeAmt,
            method: safeMethod,
            ref: safeRef,
            status: safeStatus,
            outId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
          },
          { autoCommit: false }
        );

        const sumRes = await conn.execute(
          `SELECT NVL(SUM(CASE WHEN UPPER(status) = 'REFUNDED' THEN -amount ELSE amount END), 0) AS NET_PAID
           FROM payments WHERE booking_id = :bookingId`,
          { bookingId: bid },
          { autoCommit: false }
        );
        const netPaid = Number(sumRes.rows[0].NET_PAID || 0);
        let nextPayStatus = 'UNPAID';
        if (safeStatus === 'REFUNDED' && netPaid <= 0) nextPayStatus = 'REFUNDED';
        else if (netPaid >= Number(booking.total_price || 0) - 0.01) nextPayStatus = 'PAID';
        else if (netPaid > 0) nextPayStatus = 'PARTIAL';

        await conn.execute(
          'UPDATE pricing SET payment_status = :payStatus WHERE booking_id = :bookingId',
          { payStatus: nextPayStatus, bookingId: bid },
          { autoCommit: false }
        );

        await conn.commit();
        return {
          ok: true,
          payment: {
            payment_id: Number(pRes.outBinds.outId[0]),
            booking_id: bid,
            amount: safeAmt,
            method: safeMethod,
            transaction_ref: safeRef,
            status: safeStatus,
            paid_at: new Date().toISOString()
          },
          payment_status: nextPayStatus
        };
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    });
  },

  async getPaymentsByBookingId (bookingId) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT payment_id, booking_id, amount, method, transaction_ref, status, paid_at
         FROM payments WHERE booking_id = :bookingId ORDER BY payment_id DESC`,
        { bookingId: Number(bookingId) }
      );
      return res.rows.map((row) => ({
        payment_id: Number(row.PAYMENT_ID),
        booking_id: Number(row.BOOKING_ID),
        amount: Number(row.AMOUNT || 0),
        method: row.METHOD || 'CASH',
        transaction_ref: row.TRANSACTION_REF || '',
        status: String(row.STATUS || 'PAID').toUpperCase(),
        paid_at: row.PAID_AT instanceof Date ? row.PAID_AT.toISOString() : String(row.PAID_AT || '')
      }));
    });
  },

  async getAllPayments () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT payment_id, booking_id, amount, method, transaction_ref, status, paid_at
         FROM payments ORDER BY payment_id DESC`
      );
      return res.rows.map((row) => ({
        payment_id: Number(row.PAYMENT_ID),
        booking_id: Number(row.BOOKING_ID),
        amount: Number(row.AMOUNT || 0),
        method: row.METHOD || 'CASH',
        transaction_ref: row.TRANSACTION_REF || '',
        status: String(row.STATUS || 'PAID').toUpperCase(),
        paid_at: row.PAID_AT instanceof Date ? row.PAID_AT.toISOString() : String(row.PAID_AT || '')
      }));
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
          `UPDATE reservation
           SET start_date = TO_DATE(:startDate, 'YYYY-MM-DD'),
               end_date = TO_DATE(:endDate, 'YYYY-MM-DD')
           WHERE id = :id`,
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
               tax_amount = :taxAmount, total_price = :totalPrice + extra_charges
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
      const bRes = await conn.execute('SELECT room_id, status FROM booking WHERE id = :id', { id: Number(id) });
      const row = bRes.rows[0];
      const res = await conn.execute('DELETE FROM booking WHERE id = :id', { id: Number(id) });
      if ((res.rowsAffected || 0) > 0 && row && row.ROOM_ID && String(row.STATUS).toUpperCase() === 'CHECKED_IN') {
        await conn.execute(`UPDATE rooms SET housekeeping_status = 'NEEDS_CLEANING' WHERE room_id = :roomId`, { roomId: Number(row.ROOM_ID) });
      }
      return (res.rowsAffected || 0) > 0;
    });
  },

  async expirePastPendingBookings (todayStr) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `${BOOKING_JOIN_SELECT} WHERE UPPER(b.status) = 'PENDING' AND r.end_date < TO_DATE(:todayStr, 'YYYY-MM-DD')`,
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
        room_type: formatRoomTypeLabel(row.ROOM_TYPE),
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
        room_type: formatRoomTypeLabel(row.ROOM_TYPE),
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
    const normalizedType = String(room_type || '').toLowerCase();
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
          roomType: normalizedType,
          rating: Number(rating),
          title: safeTitle,
          reviewComment: safeComment
        }
      );
      return this.getReviewByBookingId(booking_id);
    });
  },

  async deleteReview (reviewId) {
    return withConnection(async (conn) => {
      const res = await conn.execute('DELETE FROM review WHERE review_id = :id', { id: Number(reviewId) });
      return (res.rowsAffected || 0) > 0;
    });
  },

  async createEmailLog ({ booking_id = null, cid = null, recipient_email, event_type, subject, body, delivery_mode = 'in_app', status = 'LOGGED' }) {
    const safeEmail = truncateUtf8Bytes(recipient_email, 120);
    const safeEventType = truncateUtf8Bytes(event_type, 50);
    const safeSubject = truncateUtf8Bytes(subject, 200);
    const safeBody = truncateUtf8Bytes(body, 4000);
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
  },

  async getMenuItems () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT item_id, name, category, description, price, is_veg, is_available, created_at
         FROM menu_items
         ORDER BY CASE category WHEN 'BREAKFAST' THEN 1 WHEN 'LUNCH' THEN 2 WHEN 'DINNER' THEN 3 WHEN 'DRINKS' THEN 4 ELSE 5 END, item_id ASC`
      );
      return res.rows.map((r) => ({
        item_id: Number(r.ITEM_ID),
        name: r.NAME,
        category: String(r.CATEGORY || '').toUpperCase(),
        description: r.DESCRIPTION || '',
        price: round2(Number(r.PRICE || 0)),
        is_veg: Number(r.IS_VEG || 0) ? 1 : 0,
        is_available: Number(r.IS_AVAILABLE || 0) ? 1 : 0,
        created_at: r.CREATED_AT instanceof Date ? r.CREATED_AT.toISOString() : String(r.CREATED_AT || '')
      }));
    });
  },

  async getMenuItemById (itemId) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT item_id, name, category, description, price, is_veg, is_available, created_at
         FROM menu_items WHERE item_id = :id`,
        { id: Number(itemId) }
      );
      const r = res.rows[0];
      if (!r) return null;
      return {
        item_id: Number(r.ITEM_ID),
        name: r.NAME,
        category: String(r.CATEGORY || '').toUpperCase(),
        description: r.DESCRIPTION || '',
        price: round2(Number(r.PRICE || 0)),
        is_veg: Number(r.IS_VEG || 0) ? 1 : 0,
        is_available: Number(r.IS_AVAILABLE || 0) ? 1 : 0,
        created_at: r.CREATED_AT instanceof Date ? r.CREATED_AT.toISOString() : String(r.CREATED_AT || '')
      };
    });
  },

  async saveMenuItem ({ item_id = null, name, category, description = '', price, is_veg = 1, is_available = 1 }) {
    const cleanName = truncateUtf8Bytes(String(name || '').trim(), 100);
    const cleanCat = String(category || 'BREAKFAST').toUpperCase().trim();
    const cleanDesc = truncateUtf8Bytes(String(description || '').trim(), 250);
    const cleanPrice = round2(Number(price));
    const vegFlag = Number(is_veg) ? 1 : 0;
    const availFlag = Number(is_available) ? 1 : 0;

    const outcome = await withConnection(async (conn) => {
      if (item_id && Number(item_id) > 0) {
        const upd = await conn.execute(
          `UPDATE menu_items
           SET name = :name, category = :category, description = :description,
               price = :price, is_veg = :isVeg, is_available = :isAvail
           WHERE item_id = :id`,
          { name: cleanName, category: cleanCat, description: cleanDesc, price: cleanPrice, isVeg: vegFlag, isAvail: availFlag, id: Number(item_id) }
        );
        if ((upd.rowsAffected || 0) > 0) {
          return { updatedId: Number(item_id) };
        }
      }
      const res = await conn.execute(
        `INSERT INTO menu_items (name, category, description, price, is_veg, is_available)
         VALUES (:name, :category, :description, :price, :isVeg, :isAvail)
         RETURNING item_id INTO :outId`,
        {
          name: cleanName,
          category: cleanCat,
          description: cleanDesc,
          price: cleanPrice,
          isVeg: vegFlag,
          isAvail: availFlag,
          outId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
        }
      );
      return {
        created: {
          item_id: Number(res.outBinds.outId[0]),
          name: cleanName,
          category: cleanCat,
          description: cleanDesc,
          price: cleanPrice,
          is_veg: vegFlag,
          is_available: availFlag,
          created_at: new Date().toISOString()
        }
      };
    });
    if (outcome.updatedId) {
      return this.getMenuItemById(outcome.updatedId);
    }
    return outcome.created;
  },

  async toggleMenuItemAvailability (itemId, isAvailable) {
    const availFlag = Number(isAvailable) ? 1 : 0;
    const updated = await withConnection(async (conn) => {
      const res = await conn.execute(
        `UPDATE menu_items SET is_available = :isAvail WHERE item_id = :id`,
        { isAvail: availFlag, id: Number(itemId) }
      );
      return (res.rowsAffected || 0) > 0;
    });
    if (!updated) return null;
    return this.getMenuItemById(itemId);
  },

  async deleteMenuItem (itemId) {
    return withConnection(async (conn) => {
      const res = await conn.execute('DELETE FROM menu_items WHERE item_id = :id', { id: Number(itemId) });
      return (res.rowsAffected || 0) > 0;
    });
  },

  async _attachFoodOrderItems (conn, orders) {
    if (!orders || orders.length === 0) return orders;
    const itemRes = await conn.execute(
      `SELECT order_item_id, order_id, item_id, item_name, unit_price, quantity, line_total
       FROM food_order_items
       ORDER BY order_item_id ASC`
    );
    const byOrder = new Map();
    for (const r of itemRes.rows) {
      const oid = Number(r.ORDER_ID);
      if (!byOrder.has(oid)) byOrder.set(oid, []);
      byOrder.get(oid).push({
        order_item_id: Number(r.ORDER_ITEM_ID),
        order_id: oid,
        item_id: r.ITEM_ID != null ? Number(r.ITEM_ID) : null,
        item_name: r.ITEM_NAME,
        unit_price: round2(Number(r.UNIT_PRICE || 0)),
        quantity: Number(r.QUANTITY || 0),
        line_total: round2(Number(r.LINE_TOTAL || 0))
      });
    }
    return orders.map((fo) => ({ ...fo, items: byOrder.get(fo.order_id) || [] }));
  },

  async getAllFoodOrders () {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT fo.order_id, fo.booking_id, fo.cid, fo.room_number, fo.service_type, fo.billing_mode,
                fo.payment_status, fo.posted_to_room, fo.status, fo.subtotal, fo.tax_amount, fo.total_amount,
                fo.notes, fo.created_at, fo.updated_at,
                c.fullname AS guest_name, c.email AS guest_email
         FROM food_orders fo
         LEFT JOIN customer c ON c.cid = fo.cid
         ORDER BY fo.order_id DESC`
      );
      const orders = res.rows.map((r) => ({
        order_id: Number(r.ORDER_ID),
        booking_id: r.BOOKING_ID != null ? Number(r.BOOKING_ID) : null,
        cid: r.CID != null ? Number(r.CID) : null,
        guest_name: r.GUEST_NAME || 'Guest',
        guest_email: r.GUEST_EMAIL || '',
        room_number: r.ROOM_NUMBER || '',
        service_type: String(r.SERVICE_TYPE || 'ROOM_SERVICE').toUpperCase(),
        billing_mode: String(r.BILLING_MODE || 'ROOM_BILL').toUpperCase(),
        payment_status: String(r.PAYMENT_STATUS || 'UNPAID').toUpperCase(),
        posted_to_room: Number(r.POSTED_TO_ROOM || 0) ? 1 : 0,
        status: String(r.STATUS || 'PENDING').toUpperCase(),
        subtotal: round2(Number(r.SUBTOTAL || 0)),
        tax_amount: round2(Number(r.TAX_AMOUNT || 0)),
        total_amount: round2(Number(r.TOTAL_AMOUNT || 0)),
        notes: r.NOTES || '',
        created_at: r.CREATED_AT instanceof Date ? r.CREATED_AT.toISOString() : String(r.CREATED_AT || ''),
        updated_at: r.UPDATED_AT instanceof Date ? r.UPDATED_AT.toISOString() : String(r.UPDATED_AT || '')
      }));
      return this._attachFoodOrderItems(conn, orders);
    });
  },

  async getFoodOrdersByCid (cid) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT fo.order_id, fo.booking_id, fo.cid, fo.room_number, fo.service_type, fo.billing_mode,
                fo.payment_status, fo.posted_to_room, fo.status, fo.subtotal, fo.tax_amount, fo.total_amount,
                fo.notes, fo.created_at, fo.updated_at
         FROM food_orders fo
         WHERE fo.cid = :cid
         ORDER BY fo.order_id DESC`,
        { cid: Number(cid) }
      );
      const orders = res.rows.map((r) => ({
        order_id: Number(r.ORDER_ID),
        booking_id: r.BOOKING_ID != null ? Number(r.BOOKING_ID) : null,
        cid: r.CID != null ? Number(r.CID) : null,
        room_number: r.ROOM_NUMBER || '',
        service_type: String(r.SERVICE_TYPE || 'ROOM_SERVICE').toUpperCase(),
        billing_mode: String(r.BILLING_MODE || 'ROOM_BILL').toUpperCase(),
        payment_status: String(r.PAYMENT_STATUS || 'UNPAID').toUpperCase(),
        posted_to_room: Number(r.POSTED_TO_ROOM || 0) ? 1 : 0,
        status: String(r.STATUS || 'PENDING').toUpperCase(),
        subtotal: round2(Number(r.SUBTOTAL || 0)),
        tax_amount: round2(Number(r.TAX_AMOUNT || 0)),
        total_amount: round2(Number(r.TOTAL_AMOUNT || 0)),
        notes: r.NOTES || '',
        created_at: r.CREATED_AT instanceof Date ? r.CREATED_AT.toISOString() : String(r.CREATED_AT || ''),
        updated_at: r.UPDATED_AT instanceof Date ? r.UPDATED_AT.toISOString() : String(r.UPDATED_AT || '')
      }));
      return this._attachFoodOrderItems(conn, orders);
    });
  },

  async getFoodOrderById (orderId) {
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `SELECT fo.order_id, fo.booking_id, fo.cid, fo.room_number, fo.service_type, fo.billing_mode,
                fo.payment_status, fo.posted_to_room, fo.status, fo.subtotal, fo.tax_amount, fo.total_amount,
                fo.notes, fo.created_at, fo.updated_at,
                c.fullname AS guest_name, c.email AS guest_email
         FROM food_orders fo
         LEFT JOIN customer c ON c.cid = fo.cid
         WHERE fo.order_id = :id`,
        { id: Number(orderId) }
      );
      const r = res.rows[0];
      if (!r) return null;
      const base = {
        order_id: Number(r.ORDER_ID),
        booking_id: r.BOOKING_ID != null ? Number(r.BOOKING_ID) : null,
        cid: r.CID != null ? Number(r.CID) : null,
        guest_name: r.GUEST_NAME || 'Guest',
        guest_email: r.GUEST_EMAIL || '',
        room_number: r.ROOM_NUMBER || '',
        service_type: String(r.SERVICE_TYPE || 'ROOM_SERVICE').toUpperCase(),
        billing_mode: String(r.BILLING_MODE || 'ROOM_BILL').toUpperCase(),
        payment_status: String(r.PAYMENT_STATUS || 'UNPAID').toUpperCase(),
        posted_to_room: Number(r.POSTED_TO_ROOM || 0) ? 1 : 0,
        status: String(r.STATUS || 'PENDING').toUpperCase(),
        subtotal: round2(Number(r.SUBTOTAL || 0)),
        tax_amount: round2(Number(r.TAX_AMOUNT || 0)),
        total_amount: round2(Number(r.TOTAL_AMOUNT || 0)),
        notes: r.NOTES || '',
        created_at: r.CREATED_AT instanceof Date ? r.CREATED_AT.toISOString() : String(r.CREATED_AT || ''),
        updated_at: r.UPDATED_AT instanceof Date ? r.UPDATED_AT.toISOString() : String(r.UPDATED_AT || '')
      };
      const withItems = await this._attachFoodOrderItems(conn, [base]);
      return withItems[0];
    });
  },

  async createFoodOrder ({ booking_id = null, cid = null, room_number = '', service_type = 'ROOM_SERVICE', billing_mode = 'ROOM_BILL', subtotal, tax_amount, total_amount, notes = '', items = [] }) {
    const safeService = service_type === 'DINE_IN' ? 'DINE_IN' : 'ROOM_SERVICE';
    const safeBilling = billing_mode === 'PAY_SEPARATELY' ? 'PAY_SEPARATELY' : 'ROOM_BILL';
    const safeNotes = truncateUtf8Bytes(String(notes || '').trim(), 300);
    const safeRoom = truncateUtf8Bytes(String(room_number || ''), 20);
    const orderId = await withConnection(async (conn) => {
      try {
        const res = await conn.execute(
          `INSERT INTO food_orders (booking_id, cid, room_number, service_type, billing_mode, payment_status, posted_to_room, status, subtotal, tax_amount, total_amount, notes)
           VALUES (:bookingId, :cid, :roomNumber, :serviceType, :billingMode, 'UNPAID', 0, 'PENDING', :subtotal, :taxAmount, :totalAmount, :notes)
           RETURNING order_id INTO :outId`,
          {
            bookingId: booking_id != null ? Number(booking_id) : null,
            cid: cid != null ? Number(cid) : null,
            roomNumber: safeRoom,
            serviceType: safeService,
            billingMode: safeBilling,
            subtotal: round2(Number(subtotal)),
            taxAmount: round2(Number(tax_amount)),
            totalAmount: round2(Number(total_amount)),
            notes: safeNotes,
            outId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
          },
          { autoCommit: false }
        );
        const newOrderId = Number(res.outBinds.outId[0]);
        for (const it of items) {
          await conn.execute(
            `INSERT INTO food_order_items (order_id, item_id, item_name, unit_price, quantity, line_total)
             VALUES (:orderId, :itemId, :itemName, :unitPrice, :qty, :lineTotal)`,
            {
              orderId: newOrderId,
              itemId: it.item_id != null ? Number(it.item_id) : null,
              itemName: truncateUtf8Bytes(String(it.item_name || ''), 100),
              unitPrice: round2(Number(it.unit_price)),
              qty: Number(it.quantity),
              lineTotal: round2(Number(it.line_total))
            },
            { autoCommit: false }
          );
        }
        await conn.commit();
        return newOrderId;
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    });
    return this.getFoodOrderById(orderId);
  },

  async updateFoodOrderStatus (orderId, { status = null, payment_status = null } = {}) {
    const oid = Number(orderId);
    const result = await withConnection(async (conn) => {
      try {
        const res = await conn.execute(
          `SELECT order_id, booking_id, billing_mode, payment_status, posted_to_room, status, total_amount
           FROM food_orders WHERE order_id = :oid FOR UPDATE`,
          { oid },
          { autoCommit: false }
        );
        const row = res.rows[0];
        if (!row) {
          await conn.rollback();
          return { ok: false, error: 'Food order not found.' };
        }
        let nextStatus = String(row.STATUS || 'PENDING').toUpperCase();
        let nextPay = String(row.PAYMENT_STATUS || 'UNPAID').toUpperCase();
        let posted = Number(row.POSTED_TO_ROOM || 0) ? 1 : 0;
        let postedAmount = 0;

        if (status) {
          const target = String(status).toUpperCase().trim();
          if (!['PENDING', 'PREPARING', 'SERVED', 'CANCELLED'].includes(target)) {
            await conn.rollback();
            return { ok: false, error: 'Invalid order status.' };
          }
          if (nextStatus === 'CANCELLED' && target !== 'CANCELLED') {
            await conn.rollback();
            return { ok: false, error: 'Cancelled orders cannot be reopened.' };
          }
          if (target === 'CANCELLED' && posted === 1) {
            await conn.rollback();
            return { ok: false, error: 'This order is already posted to the room bill and cannot be cancelled.' };
          }
          if (nextStatus === 'SERVED' && target !== 'SERVED') {
            await conn.rollback();
            return { ok: false, error: 'Served orders cannot be moved back.' };
          }
          nextStatus = target;

          if (nextStatus === 'SERVED' && String(row.BILLING_MODE).toUpperCase() === 'ROOM_BILL' && posted === 0 && row.BOOKING_ID != null) {
            const addAmt = round2(Number(row.TOTAL_AMOUNT || 0));
            const pRes = await conn.execute(
              `UPDATE pricing
               SET extra_charges = extra_charges + :addAmt,
                   total_price = total_price + :addAmt,
                   payment_status = CASE WHEN UPPER(payment_status) = 'PAID' THEN 'PARTIAL' ELSE payment_status END
               WHERE booking_id = :bid`,
              { addAmt, bid: Number(row.BOOKING_ID) },
              { autoCommit: false }
            );
            if ((pRes.rowsAffected || 0) > 0) {
              posted = 1;
              nextPay = 'POSTED_TO_ROOM';
              postedAmount = addAmt;
            }
          }
        }

        if (payment_status) {
          const targetPay = String(payment_status).toUpperCase().trim();
          if (!['UNPAID', 'PAID', 'REFUNDED'].includes(targetPay)) {
            await conn.rollback();
            return { ok: false, error: 'Invalid payment status.' };
          }
          if (posted === 1) {
            await conn.rollback();
            return { ok: false, error: 'Room-billed orders are settled through the room booking folio.' };
          }
          if (nextStatus === 'CANCELLED' && targetPay === 'PAID') {
            await conn.rollback();
            return { ok: false, error: 'Cancelled orders cannot be marked paid.' };
          }
          nextPay = targetPay;
        }

        await conn.execute(
          `UPDATE food_orders
           SET status = :nextStatus, payment_status = :nextPay, posted_to_room = :posted, updated_at = CURRENT_TIMESTAMP
           WHERE order_id = :oid`,
          { nextStatus, nextPay, posted, oid },
          { autoCommit: false }
        );
        await conn.commit();
        return { ok: true, postedAmount };
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    });
    if (!result.ok) return result;
    const updated = await this.getFoodOrderById(oid);
    return { ok: true, postedAmount: result.postedAmount, order: updated };
  },

  async cancelCustomerFoodOrder (orderId, cid) {
    const updated = await withConnection(async (conn) => {
      const res = await conn.execute(
        `UPDATE food_orders
         SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
         WHERE order_id = :oid AND cid = :cid AND UPPER(status) = 'PENDING'`,
        { oid: Number(orderId), cid: Number(cid) }
      );
      return (res.rowsAffected || 0) > 0;
    });
    if (!updated) {
      return { ok: false, error: 'Only your pending orders can be cancelled before preparation starts.' };
    }
    const order = await this.getFoodOrderById(orderId);
    return { ok: true, order };
  }
};

module.exports = {
  initOraclePool,
  closeOraclePool,
  oracleStore
};
