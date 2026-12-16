# Hotel Heritage — offline XAMPP project

This is the original PHP/MySQL college project with repaired account, booking and admin flows. Browser libraries, icon fonts and images are included locally: no internet, Node.js or Composer is required to run the site.

## Requirements

- XAMPP with **PHP 8.2 or later**, Apache and MySQL/MariaDB.
- PHP extensions `pdo_mysql`, `mbstring` and `json` enabled (included with normal XAMPP installations).
- Use a browser to open the site through Apache, not by double-clicking PHP files.

## Install on Windows

1. Extract the download. Copy the entire **motel** folder into **C:\xampp\htdocs\\**.
2. Open XAMPP Control Panel and start **Apache** and **MySQL**.
3. Open **http://localhost/phpmyadmin/**.
4. Create a database named **hotel**, using `utf8mb4_unicode_ci`.
5. Select **hotel**, open **Import**, choose **motel\hotel.sql**, and click **Go**.
   - The download's `hotel.sql` contains the clean schema, default room prices and the three requested demonstration accounts. It contains no old account records or bookings.
   - Do not import the old `schema.sql` or alternate room-price migrations on top of this setup.
   - Import into a fresh database. `CREATE TABLE IF NOT EXISTS` does not upgrade an older incompatible schema.
6. If your database connection differs from XAMPP defaults, edit **motel\config.php**:
   - host: `127.0.0.1`
   - port: `3306`
   - database: `hotel`
   - user: `root`
   - password: empty unless you configured one.
7. The imported administrator is **subash@gmail.com**; ordinary customers are **alsan@gmail.com** and **sushil@gmail.com**. Use the demonstration passwords specified in the project conversation.
8. These deliberately short demo passwords are bcrypt-hashed in SQL. Keep this version offline; change passwords to strong ones before sharing it publicly.
9. `setup.php` is already locked because the seeded admin exists; you can delete it. For a separate empty installation only, import `db/bootstrap.sql` instead and use `setup.php` on localhost to choose a new first admin.
10. Open **http://localhost/motel/** and use **Sign in**. Expand the top navigation and choose **Manage customer reservation(s)** after signing in as admin.
11. For a customer account, sign out and use **Register**. Registration always creates an ordinary customer, never an administrator.

On macOS, use your XAMPP `htdocs` folder instead; the browser URLs and SQL import steps are the same.

## Demonstration checklist

1. Register a customer and sign in.
2. Reserve a room with valid future check-in/check-out dates.
3. Advance through the booking summary and submit once.
4. Use **View my reservations** to see the stored booking.
5. Edit your profile; leave the new-password field blank to keep your password. To change it, supply your current password and enter/confirm a new password of at least 8 characters (maximum 72 UTF-8 bytes).
6. Sign out. Sign in as admin and choose **Manage customer reservation(s)**.
7. Select a reservation row to confirm, cancel, add a note or delete it.
8. Change room prices; reload the home page to see the same prices.
9. Sign out and disconnect your internet connection. The pages, fonts, tables, modals and forms still work while Apache/MySQL are running.

## What was repaired

- Session-based role checks; a browser cookie no longer controls access.
- Session renewal on sign-in and request-token protection on mutations/sign-out.
- Profile edits and bookings derive customer identity from the session.
- Valid dates, guest limits, room types, request lengths and password lengths.
- Booking nights, date and total are calculated on the server using database room prices.
- Database transactions for bookings and price updates.
- Bcrypt verification/rehashing and rejection of null bytes/overlong passwords to prevent silent truncation.
- Current-password verification and confirmation when changing a password.
- Repeated submissions with the same reservation token return the original booking instead of creating duplicates.
- Consistent database-backed room prices throughout the site.
- Escaping of stored reservation details and profile attributes.
- Admin accounts cannot be removed by the customer-delete action.
- Missing booking-form JavaScript no longer crashes guest pages.
- Bootstrap, jQuery, DataTables, its selection plugin and Font Awesome are bundled locally.
- Apache access rules block SQL/config files, database data and development-only directories.
- Tests use temporary fixtures instead of depending on hardcoded personal accounts.

## Troubleshooting

**Database unavailable:** Confirm MySQL is running, check its port in XAMPP, edit `config.php`, and verify the `hotel` database was created and imported.

**Table/room prices missing:** Select `hotel` in phpMyAdmin and import the supplied `hotel.sql` into a fresh database.

**Apache uses another port:** If Apache runs on 8080, use `http://localhost:8080/motel/` and `http://localhost:8080/phpmyadmin/`.

**Session expired / 403 on a form:** Reload the page and submit again. Cookies must be enabled.

**Setup is locked:** This is expected after importing the three demo accounts. Sign in as the seeded admin; registration cannot create another admin. Do not reset or delete your database just to bypass this.

**Blank page:** Check XAMPP Apache/PHP error logs. Ensure PHP is 8.2+ and `pdo_mysql` is enabled.

**No styles/icons offline:** Copy the complete folder including `assets`, `css`, `js` and `image`; do not copy only PHP files.

## Optional developer checks

These need Composer/PHP CLI and are not required for the offline demonstration:

```sh
composer install
vendor/bin/phpunit tests
php tests/http-regression.php http://localhost/motel/
```

If Node.js is installed for development, `node tests/date-summary.test.cjs` checks summary dates in multiple time zones. Node is not needed to run the website.

The HTTP regression check creates uniquely named test accounts, changes prices temporarily, and removes its own accounts/restores prices in cleanup. Use it on a development database while no one else is editing data, never on live hotel data.

The optional CLI command `php scripts/reset-demo.php --confirm-reset` **permanently deletes every hotel account and booking**, restores the three demo accounts and default room prices, and is not part of normal startup. Do not run it when you want to keep any hotel records.

## Scope

This remains a college project, not a production-certified hotel system. Reservation confirmation is manual; there is no room inventory calendar, payment processing or password-reset email service. The old uploaded account hashes cannot reveal the old passwords and are not part of the clean download.

Third-party browser libraries retain their licenses; see `assets/THIRD-PARTY.md`. The original project license is in `LICENSE`.
