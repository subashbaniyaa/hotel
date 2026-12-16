<?php
require_once dirname(__DIR__) . '/security.php';
hotel_require_admin();
require_once dirname(__DIR__) . '/Util.php';
try {
    $prices = [];
    foreach (['deluxe', 'double', 'single'] as $type) {
        $value = filter_var($_POST[$type] ?? null, FILTER_VALIDATE_INT);
        if ($value === false || $value < 1 || $value > 10000000) {
            exit(Util::displayAlertV1('Each room price must be between 1 and 10,000,000.', 'danger'));
        }
        $prices[$type] = $value;
    }
    $db = DB::getInstance();
    $db->beginTransaction();
    $stmt = $db->prepare('INSERT INTO room_prices (room_type, price) VALUES (?, ?) ON DUPLICATE KEY UPDATE price = VALUES(price)');
    foreach ($prices as $type => $price) {
        $stmt->execute([$type, $price]);
    }
    $db->commit();
    echo Util::displayAlertV1('Room prices updated successfully. This page will reload.', 'success');
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('Price update failed: ' . $e->getMessage());
    echo Util::displayAlertV1('Room prices could not be saved. Check the database setup.', 'danger');
}
