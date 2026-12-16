# Hotel Heritage — Node.js + Oracle Database

Hotel Heritage is a room reservation and hotel administration web app built with Express, EJS, Bootstrap 4, and DataTables, supporting **Oracle Database** (`oracledb` Thin mode) with an automatic in-memory fallback when Oracle is not configured.

## Features

- **Customer & Admin Accounts**: Registration, sign-in (`bcryptjs` password hashing), profile updates, and role-based admin dashboard access.
- **Live Room Availability & Inventory**: Configurable room counts per category (Deluxe, Double, Single), date-overlap checks to prevent overbooking, and a quick availability checker on the home page.
- **Pricing with Discount & Tax**: Automatic 10% Deluxe Room offer and configurable tax/VAT calculation shown in the booking summary and stored on each reservation.
- **Guest Self-Service**: View bookings, print formatted booking receipts, and cancel pending reservations.
- **Admin Dashboard**: Summary cards (rooms, customers, reservations by status, confirmed revenue, today's check-ins/check-outs), reservation confirm/cancel/remark/delete actions, customer management, room price/inventory/tax settings, and CSV export.

## Running Locally with Oracle Database

1. **Install dependencies** (Node.js 20+):
   ```sh
   npm install
   ```

2. **Initialize Oracle schema & seed data** (in SQL*Plus, SQLcl, or Oracle SQL Developer against your local Oracle XE / Free PDB):
   ```sql
   @db/oracle.sql
   ```

3. **Configure environment variables**:
   Copy `.env.example` to `.env` and fill in your Oracle credentials:
   ```env
   PORT=3000
   ORACLE_USER=hotel_user
   ORACLE_PASSWORD=your_password
   ORACLE_CONNECT_STRING=localhost:1521/FREEPDB1
   ```
   *(If Oracle variables are left blank, the app automatically runs using the in-memory store seeded with the demonstration accounts and default room prices.)*

4. **Start the server**:
   ```sh
   npm run dev
   ```
   Open `http://localhost:3000`.
