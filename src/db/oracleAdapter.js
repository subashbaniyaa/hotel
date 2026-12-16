'use strict';

const oracledb = require('oracledb');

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
    return withConnection(async (conn) => {
      const res = await conn.execute(
        `INSERT INTO customer (fullname, email, password, phone, isadmin)
         VALUES (:fullname, :email, :password, :phone, :isadmin)
         RETURNING cid INTO :outCid`,
        {
          fullname,
          email,
          password: passwordHash,
          phone: phone || '',
          isadmin: isadmin ? 1 : 0,
          outCid: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER }
        }
      );
      return {
        cid: Number(res.outBinds.outCid[0]),
        fullname,
        email,
        password: passwordHash,
        phone: phone || '',
        isadmin: isadmin ? 1 : 0
      };
    });
  },

  async updateCustomer (cid, { fullname, phone, passwordHash = null }) {
    return withConnection(async (conn) => {
      const res = passwordHash
        ? await conn.execute(
          'UPDATE customer SET fullname = :fullname, phone = :phone, password = :password WHERE cid = :cid',
          { fullname, phone: phone || '', password: passwordHash, cid: Number(cid) }
        )
        : await conn.execute(
          'UPDATE customer SET fullname = :fullname, phone = :phone WHERE cid = :cid',
          { fullname, phone: phone || '', cid: Number(cid) }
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
            requests: requests || '',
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
    return withConnection(async (conn) => {
      const res = await conn.execute(
        'UPDATE booking SET notes = :notes WHERE id = :id',
        { id: Number(id), notes }
      );
      return (res.rowsAffected || 0) > 0;
    });
  },

  async deleteBooking (id) {
    return withConnection(async (conn) => {
      const res = await conn.execute('DELETE FROM booking WHERE id = :id', { id: Number(id) });
      return (res.rowsAffected || 0) > 0;
    });
  }
};

module.exports = {
  initOraclePool,
  oracleStore
};
