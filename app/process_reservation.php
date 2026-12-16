<?php
require_once __DIR__ . '/security.php';
hotel_require_post();
require_once __DIR__ . '/Util.php';
header('Content-Type: application/json; charset=utf-8');

function booking_response($success, $message)
{
    echo json_encode([
        'success' => $success ? 'true' : 'false',
        'response' => Util::displayAlertV1(hotel_escape($message), $success ? 'success' : 'danger'),
    ]);
    exit;
}

try {
    if (hotel_is_admin() || empty($_SESSION['authenticated']) || !($cid = hotel_customer_id())) {
        booking_response(false, 'Sign in with a customer account to reserve a room.');
    }
    $db = DB::getInstance();
    $bookingToken = $_POST['bookingToken'] ?? '';
    if (!preg_match('/^[a-f0-9]{64}$/D', $bookingToken)) {
        booking_response(false, 'Reload the reservation form before submitting.');
    }
    // A retry after a lost response returns the original receipt, not a second booking.
    $retry = $db->prepare('SELECT b.id, p.nights, p.total_price FROM booking b JOIN reservation r ON r.id = b.id JOIN pricing p ON p.booking_id = b.id WHERE b.cid = ? AND r.hash = ?');
    $retry->execute([$cid, $bookingToken]);
    if ($saved = $retry->fetch(PDO::FETCH_ASSOC)) {
        booking_response(true, "Reservation #{$saved['id']} is already saved for {$saved['nights']} night(s). Total: Rs. " . number_format((float) $saved['total_price'], 2) . '. View My Reservations for its current status.');
    }
    if (!hash_equals($_SESSION['booking_token'], $bookingToken)) {
        booking_response(false, 'This reservation form expired. Reload the page and try again.');
    }
    $startRaw = is_string($_POST['start'] ?? null) ? $_POST['start'] : '';
    $endRaw = is_string($_POST['end'] ?? null) ? $_POST['end'] : '';
    $start = DateTimeImmutable::createFromFormat('!Y-m-d', $startRaw);
    $end = DateTimeImmutable::createFromFormat('!Y-m-d', $endRaw);
    if (!$start || !$end || $start->format('Y-m-d') !== $startRaw || $end->format('Y-m-d') !== $endRaw) {
        booking_response(false, 'Enter valid check-in and check-out dates.');
    }
    if ($start < new DateTimeImmutable('today') || $end <= $start) {
        booking_response(false, 'Check-in cannot be in the past and check-out must be after check-in.');
    }
    $nights = (int) $start->diff($end)->days;
    if ($nights > 365) {
        booking_response(false, 'A reservation cannot exceed 365 nights.');
    }
    $type = $_POST['type'] ?? '';
    $requirement = $_POST['requirement'] ?? 'no preference';
    $adults = filter_var($_POST['adults'] ?? null, FILTER_VALIDATE_INT);
    $children = filter_var($_POST['children'] ?? 0, FILTER_VALIDATE_INT);
    $requests = is_string($_POST['requests'] ?? null) ? trim($_POST['requests']) : '';
    if (!in_array($type, ['Single', 'Double', 'Deluxe'], true)
        || !in_array($requirement, ['no preference', 'non smoking', 'smoking'], true)
        || $adults === false || $adults < 1 || $adults > 4
        || $children === false || $children < 0 || $children > 4
        || mb_strlen($requests) > 500) {
        booking_response(false, 'Check the room type, guests and special requests (maximum 500 characters).');
    }
    $price = $db->prepare('SELECT price FROM room_prices WHERE room_type = ?');
    $price->execute([strtolower($type)]);
    $rate = $price->fetchColumn();
    if ($rate === false || (float) $rate <= 0) {
        booking_response(false, 'The room price is unavailable. Please contact the hotel.');
    }
    $total = round((float) $rate * $nights, 2);
    $db->beginTransaction();
    $stmt = $db->prepare('INSERT INTO booking (cid, status) VALUES (?, ?)');
    $stmt->execute([$cid, 'PENDING']);
    $id = $db->lastInsertId();
    $stmt = $db->prepare('INSERT INTO reservation (id, start, end, type, requirement, adults, children, requests, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$id, $startRaw, $endRaw, $type, $requirement, $adults, $children, $requests, $bookingToken]);
    $stmt = $db->prepare('INSERT INTO pricing (booking_id, nights, total_price, booked_date) VALUES (?, ?, ?, ?)');
    $stmt->execute([$id, $nights, $total, date('Y-m-d')]);
    $db->commit();
    $_SESSION['booking_token'] = bin2hex(random_bytes(32));
    booking_response(true, "Reservation #$id saved for $nights night(s). Total: Rs. " . number_format($total, 2) . '. Awaiting hotel confirmation. Reload the page to view it in My Reservations.');
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('Reservation failed: ' . $e->getMessage());
    booking_response(false, 'Could not save your reservation. Check the database setup and try again.');
}
