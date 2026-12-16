<?php
// Run against a DEVELOPMENT database only. Creates unique fixtures and removes only those fixtures.
// php tests/http-regression.php http://localhost/motel/
require_once dirname(__DIR__) . '/app/DB.php';
$base = rtrim($argv[1] ?? 'http://localhost/motel/', '/') . '/';
$db = DB::getInstance();
$suffix = bin2hex(random_bytes(6));
$password = bin2hex(random_bytes(16));
$customerEmail = "customer-$suffix@example.test";
$adminEmail = "admin-$suffix@example.test";
$jars = [tempnam(sys_get_temp_dir(), 'hotel-customer-'), tempnam(sys_get_temp_dir(), 'hotel-admin-')];
$ids = [];
$passed = 0;
$oldPrices = $db->query('SELECT room_type, price FROM room_prices')->fetchAll(PDO::FETCH_KEY_PAIR);

function check($condition, $description)
{
    global $passed;
    if (!$condition) {
        throw new RuntimeException("FAILED: $description");
    }
    $passed++;
    echo "PASS: $description\n";
}

function request($path, $jar, $data = null, $token = '')
{
    global $base;
    $ch = curl_init($base . $path);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_COOKIEFILE => $jar, CURLOPT_COOKIEJAR => $jar,
        CURLOPT_TIMEOUT => 15, CURLOPT_HTTPHEADER => ['X-CSRF-Token: ' . $token],
    ]);
    if ($data !== null) {
        curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => http_build_query($data)]);
    }
    $body = curl_exec($ch);
    if ($body === false) {
        throw new RuntimeException(curl_error($ch));
    }
    $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return [$code, $body];
}

function token($jar)
{
    [, $page] = request('sign-in.php', $jar);
    preg_match('/name="csrf-token" content="([^"]+)"/', $page, $match);
    if (empty($match[1])) {
        throw new RuntimeException('Login page did not supply a CSRF token.');
    }
    return $match[1];
}

function booking_token($jar)
{
    [, $page] = request('index.php', $jar);
    preg_match('/name="bookingToken" value="([^"]+)"/', $page, $match);
    if (empty($match[1])) throw new RuntimeException('Missing reservation submission token.');
    return $match[1];
}

try {
    $ct = token($jars[0]);
    [$status] = request('app/process_registration.php', $jars[0]);
    check($status === 405, 'registration requires POST');
    [$status] = request('app/process_registration.php', $jars[0], ['submitBtn' => '1']);
    check($status === 403, 'missing CSRF token rejected');
    [$status] = request('app/process_registration.php', $jars[0], ['fullName' => ['nested']], $ct);
    check($status === 400, 'malformed nested form field rejected without fatal error');
    $registration = ['fullName' => 'HTTP Test Customer', 'email' => $customerEmail, 'phoneNumber' => '', 'password' => $password, 'password2' => $password, 'submitBtn' => '1'];
    foreach ([
        ['fullName' => ''],
        ['fullName' => str_repeat('a', 101)],
        ['phoneNumber' => str_repeat('1', 26)],
        ['email' => 'invalid-email'],
        ['password' => 'short', 'password2' => 'short'],
        ['password2' => 'different'],
        ['password' => "validpassword\0suffix", 'password2' => "validpassword\0suffix"],
        ['password' => str_repeat('界', 25), 'password2' => str_repeat('界', 25)],
    ] as $index => $override) {
        [, $body] = request('app/process_registration.php', $jars[0], array_replace($registration, $override), $ct);
        check(!str_contains($body, 'successfully registered') && str_contains($body, 'alert'), 'registration invalid-field case ' . ($index + 1));
    }
    [, $body] = request('app/process_registration.php', $jars[0], $registration, $ct);
    $stmt = $db->prepare('SELECT cid FROM customer WHERE email = ?');
    $stmt->execute([$customerEmail]);
    $customerId = (int) $stmt->fetchColumn();
    if ($customerId) $ids[] = $customerId;
    check($customerId > 0 && str_contains($body, 'successfully registered'), 'customer registration persisted');
    $hash = $db->query("SELECT password FROM customer WHERE cid = $customerId")->fetchColumn();
    check($hash !== $password && password_get_info($hash)['algoName'] === 'bcrypt' && password_verify($password, $hash), 'registration stored a valid bcrypt hash, not plaintext');
    [, $body] = request('app/process_registration.php', $jars[0], $registration, $ct);
    check(str_contains($body, 'already registered'), 'duplicate email rejected');
    $stmt = $db->prepare('INSERT INTO customer (fullname, email, password, phone, isadmin) VALUES (?, ?, ?, ?, 1)');
    $stmt->execute(['HTTP Test Administrator', $adminEmail, password_hash($password, PASSWORD_BCRYPT), '']);
    $adminId = (int) $db->lastInsertId();
    $ids[] = $adminId;

    [, $body] = request('app/process_login.php', $jars[0], ['email' => $customerEmail, 'password' => 'wrong', 'submitBtn' => 1], $ct);
    check(str_contains($body, 'Invalid email or password'), 'wrong password rejected');
    [, $body] = request('app/process_login.php', $jars[0], ['email' => $customerEmail, 'password' => $password, 'submitBtn' => 1], $ct);
    check(json_decode($body, true) === [1, 'false'], 'customer login succeeded');
    [$status, $body] = request('index.php', $jars[0]);
    check($status === 200 && str_contains($body, 'multiStepRsvnForm'), 'signed-in customer homepage rendered');
    [$status] = request('admin.php', $jars[0]);
    check($status === 302, 'customer cannot view admin page');
    [$status] = request('app/admin/manage_customer.php', $jars[0], ['action' => 'delete', 'cid' => $adminId], $ct);
    check($status === 403, 'customer cannot mutate admin data');

    [, $body] = request('app/process_update_profile.php', $jars[0], ['submitBtn' => 1, 'cid' => $adminId, 'email' => $adminEmail, 'fullName' => 'Updated HTTP Customer', 'phone' => '1234567890'], $ct);
    check((json_decode($body, true)['success'] ?? '') === 'true', 'profile update accepted');
    check($db->query("SELECT fullname FROM customer WHERE cid = $adminId")->fetchColumn() === 'HTTP Test Administrator', 'forged profile ID did not edit another account');
    check($db->query("SELECT fullname FROM customer WHERE cid = $customerId")->fetchColumn() !== 'HTTP Test Customer', 'profile update scoped to signed-in customer');
    check($db->query("SELECT password FROM customer WHERE cid = $customerId")->fetchColumn() === $hash, 'blank new password preserved current hash');
    $change = ['submitBtn' => 1, 'fullName' => 'Updated HTTP Customer', 'phone' => '', 'newPassword' => $password . 'a', 'newPasswordConfirm' => $password . 'a', 'currentPassword' => 'wrong'];
    [, $body] = request('app/process_update_profile.php', $jars[0], $change, $ct);
    check((json_decode($body, true)['success'] ?? '') === 'false', 'wrong current password blocked password change');
    $change['currentPassword'] = $password;
    $change['newPasswordConfirm'] = 'different';
    [, $body] = request('app/process_update_profile.php', $jars[0], $change, $ct);
    check((json_decode($body, true)['success'] ?? '') === 'false', 'mismatched new password confirmation rejected');
    $change['newPasswordConfirm'] = $change['newPassword'];
    [, $body] = request('app/process_update_profile.php', $jars[0], $change, $ct);
    check((json_decode($body, true)['success'] ?? '') === 'true', 'customer password changed');
    $newHash = $db->query("SELECT password FROM customer WHERE cid = $customerId")->fetchColumn();
    check(password_verify($password . 'a', $newHash) && !password_verify($password, $newHash), 'changed password rehashed and old password revoked');

    $booking = ['cid' => $adminId, 'readySubmit' => 'true', 'start' => date('Y-m-d', strtotime('+2 days')), 'end' => date('Y-m-d', strtotime('+4 days')), 'type' => 'Deluxe', 'requirement' => 'no preference', 'adults' => 2, 'children' => 0, 'requests' => '<script>alert(1)</script>', 'totalPrice' => 1, 'numNights' => 999];
    $booking['bookingToken'] = booking_token($jars[0]);
    [, $body] = request('app/process_reservation.php', $jars[0], $booking, $ct);
    check((json_decode($body, true)['success'] ?? '') === 'true', 'reservation saved');
    $row = $db->query("SELECT b.id, b.cid, p.nights, p.total_price FROM booking b JOIN pricing p ON b.id = p.booking_id WHERE b.cid = $customerId ORDER BY b.id DESC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
    check($row && (int) $row['cid'] === $customerId && (int) $row['nights'] === 2 && (float) $row['total_price'] === 2 * (float) $oldPrices['deluxe'], 'forged booking identity, nights and total ignored');
    $bookingId = (int) $row['id'];
    [, $body] = request('app/process_reservation.php', $jars[0], $booking, $ct);
    check((json_decode($body, true)['success'] ?? '') === 'true' && (int) $db->query("SELECT COUNT(*) FROM booking WHERE cid = $customerId")->fetchColumn() === 1, 'booking retry returned existing receipt without duplicate');
    [, $body] = request('index.php', $jars[0]);
    check(!str_contains($body, '<script>alert(1)</script>') && str_contains($body, '&lt;script&gt;'), 'stored booking text is escaped');
    $booking['bookingToken'] = booking_token($jars[0]);
    $bad = $booking;
    $bad['start'] = '2030-02-30';
    [, $body] = request('app/process_reservation.php', $jars[0], $bad, $ct);
    check((json_decode($body, true)['success'] ?? '') === 'false', 'impossible calendar date rejected');
    $bad = $booking;
    $bad['adults'] = -2;
    [, $body] = request('app/process_reservation.php', $jars[0], $bad, $ct);
    check((json_decode($body, true)['success'] ?? '') === 'false', 'negative guest count rejected');
    $bad = $booking;
    $bad['end'] = $bad['start'];
    [, $body] = request('app/process_reservation.php', $jars[0], $bad, $ct);
    check((json_decode($body, true)['success'] ?? '') === 'false', 'zero-night stay rejected');
    foreach ([
        ['type' => 'Unknown'],
        ['requirement' => 'Unknown'],
        ['start' => date('Y-m-d', strtotime('-2 days'))],
        ['adults' => 0],
        ['adults' => 5],
        ['children' => -1],
        ['children' => 5],
        ['children' => 'abc'],
        ['requests' => str_repeat('a', 501)],
        ['end' => date('Y-m-d', strtotime('+400 days'))],
        ['bookingToken' => 'bad-token'],
    ] as $index => $override) {
        [, $body] = request('app/process_reservation.php', $jars[0], array_replace($booking, $override), $ct);
        check((json_decode($body, true)['success'] ?? '') === 'false', 'reservation invalid-field case ' . ($index + 1));
    }

    $at = token($jars[1]);
    [, $body] = request('app/process_login.php', $jars[1], ['email' => $adminEmail, 'password' => $password, 'submitBtn' => 1], $at);
    check(json_decode($body, true) === [1, 'true'], 'admin login succeeded');
    [$status, $body] = request('admin.php', $jars[1]);
    check($status === 200 && str_contains($body, 'reservationDataTable'), 'admin dashboard rendered without role cookie');
    [$status] = request('app/admin/manage_reservation.php', $jars[1], ['confirm' => 1, 'item' => ['-1']], $at);
    check($status === 400, 'invalid bulk selection IDs rejected');
    foreach (['confirm' => 'CONFIRMED', 'cancel' => 'CANCELLED'] as $action => $expected) {
        request('app/admin/manage_reservation.php', $jars[1], [$action => 1, 'item' => [$bookingId]], $at);
        check($db->query("SELECT status FROM booking WHERE id = $bookingId")->fetchColumn() === $expected, "admin $action persisted");
    }
    request('app/admin/manage_notes.php', $jars[1], ['booking_id' => $bookingId, 'notes' => 'HTTP test note'], $at);
    check($db->query("SELECT notes FROM booking WHERE id = $bookingId")->fetchColumn() === 'HTTP test note', 'admin note persisted');
    [, $body] = request('app/admin/manage_notes.php', $jars[1], ['booking_id' => 2147483647, 'notes' => 'Missing'], $at);
    check(str_contains($body, 'Failed to save'), 'note for nonexistent booking does not report success');
    request('app/admin/manage_notes.php', $jars[1], ['booking_id' => $bookingId, 'notes' => str_repeat('a', 501)], $at);
    check($db->query("SELECT notes FROM booking WHERE id = $bookingId")->fetchColumn() === 'HTTP test note', 'overlong admin note rejected without data changes');
    request('app/admin/manage_room_prices.php', $jars[1], ['deluxe' => 0, 'double' => 181, 'single' => 151], $at);
    check((float) $db->query("SELECT price FROM room_prices WHERE room_type = 'deluxe'")->fetchColumn() === (float) $oldPrices['deluxe'], 'invalid room price rejected');
    request('app/admin/manage_room_prices.php', $jars[1], ['deluxe' => 251, 'double' => 181, 'single' => 151], $at);
    [, $body] = request('app/get_room_prices.php', $jars[1]);
    check((json_decode($body, true)['deluxe'] ?? 0) === 251, 'price changes visible through database-backed endpoint');
    request('app/admin/manage_customer.php', $jars[1], ['action' => 'delete', 'cid' => $adminId], $at);
    check((bool) $db->query("SELECT cid FROM customer WHERE cid = $adminId")->fetchColumn(), 'admin accounts protected from customer delete');
    request('app/admin/manage_reservation.php', $jars[1], ['delete' => 1, 'item' => [$bookingId]], $at);
    check(!$db->query("SELECT id FROM booking WHERE id = $bookingId")->fetchColumn() && !$db->query("SELECT booking_id FROM pricing WHERE booking_id = $bookingId")->fetchColumn(), 'booking delete cascaded to pricing');
    request('app/admin/manage_customer.php', $jars[1], ['action' => 'update', 'cid' => $customerId, 'fullname' => 'Admin Updated Customer', 'phone' => '123'], $at);
    check($db->query("SELECT fullname FROM customer WHERE cid = $customerId")->fetchColumn() === 'Admin Updated Customer', 'admin customer edit persisted');
    [, $body] = request('app/admin/manage_customer.php', $jars[1], ['action' => 'update', 'cid' => 2147483647, 'fullname' => 'Missing', 'phone' => ''], $at);
    check(str_contains($body, 'not found'), 'nonexistent customer edit does not report success');
    request('logout.php', $jars[0], [], $ct);
    $ct = token($jars[0]);
    [, $body] = request('app/process_login.php', $jars[0], ['email' => $customerEmail, 'password' => $password . 'a', 'submitBtn' => 1], $ct);
    check(json_decode($body, true) === [1, 'false'], 'customer can sign in with changed password');
    request('app/admin/manage_customer.php', $jars[1], ['action' => 'delete', 'cid' => $customerId], $at);
    check(!$db->query("SELECT cid FROM customer WHERE cid = $customerId")->fetchColumn(), 'admin customer delete persisted');
    request('logout.php', $jars[1], [], $at);
    [$status] = request('admin.php', $jars[1]);
    check($status === 302, 'logout revoked admin session');
    foreach (['hotel.sql', 'db/bootstrap.sql', 'config.php'] as $file) {
        [$status] = request($file, $jars[0]);
        check($status === 403, "$file cannot be downloaded");
    }
    echo "$passed HTTP checks passed.\n";
} finally {
    $stmt = $db->prepare('DELETE FROM customer WHERE cid = ?');
    foreach ($ids as $id) $stmt->execute([$id]);
    $stmt = $db->prepare('UPDATE room_prices SET price = ? WHERE room_type = ?');
    foreach ($oldPrices as $type => $price) $stmt->execute([$price, $type]);
    foreach ($jars as $jar) @unlink($jar);
}
