<?php
// Shared session and request protection for the existing PHP application.
if (session_status() !== PHP_SESSION_ACTIVE) {
    session_start([
        'use_strict_mode' => 1,
        'cookie_httponly' => true,
        'cookie_samesite' => 'Lax',
        'cookie_secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    ]);
}
if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}
if (empty($_SESSION['booking_token'])) {
    $_SESSION['booking_token'] = bin2hex(random_bytes(32));
}
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function hotel_is_admin()
{
    if (!isset($_SESSION['isAdmin'][1], $_SESSION['accountEmail']) || $_SESSION['isAdmin'][1] !== 'true') {
        return false;
    }
    require_once __DIR__ . '/DB.php';
    $stmt = DB::getInstance()->prepare('SELECT COUNT(*) FROM customer WHERE email = ? AND isadmin = 1');
    $stmt->execute([$_SESSION['accountEmail']]);
    return (int) $stmt->fetchColumn() === 1;
}

function hotel_customer_id()
{
    require_once __DIR__ . '/DB.php';
    if (empty($_SESSION['accountEmail'])) {
        return 0;
    }
    $stmt = DB::getInstance()->prepare('SELECT cid FROM customer WHERE email = ?');
    $stmt->execute([$_SESSION['accountEmail']]);
    return (int) $stmt->fetchColumn();
}

function hotel_require_post()
{
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $_POST['csrf_token'] ?? '';
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        http_response_code(405);
        header('Allow: POST');
        exit('POST required.');
    }
    if (!is_string($token) || !hash_equals($_SESSION['csrf_token'], $token)) {
        http_response_code(403);
        exit('Your session expired. Reload the page and try again.');
    }
    foreach ($_POST as $key => $value) {
        if (is_array($value)) {
            if (!in_array($key, ['item', 'booking_id'], true) || count($value) > 1000) {
                http_response_code(400);
                exit('Invalid request fields.');
            }
            foreach ($value as $id) {
                if (!is_string($id) || !ctype_digit($id) || (int) $id < 1) {
                    http_response_code(400);
                    exit('Invalid reservation selection.');
                }
            }
        }
    }
}

function hotel_require_admin()
{
    hotel_require_post();
    if (!hotel_is_admin()) {
        http_response_code(403);
        exit('Administrator access required.');
    }
}

function hotel_escape($value)
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
