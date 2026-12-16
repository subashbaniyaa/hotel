<?php
// Destructive, explicit CLI-only reset. Never called automatically by the web app.
if (PHP_SAPI !== 'cli' || !in_array('--confirm-reset', $argv ?? [], true)) {
    if (PHP_SAPI !== 'cli') http_response_code(403);
    exit("This deletes ALL hotel records. CLI only: php scripts/reset-demo.php --confirm-reset\n");
}
require_once dirname(__DIR__) . '/app/DB.php';
$db = DB::getInstance();
$db->exec(file_get_contents(dirname(__DIR__) . '/db/bootstrap.sql'));
$stmt = $db->query("SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'reservation' AND index_name = 'reservation_hash_uindex'");
if (!(int) $stmt->fetchColumn()) {
    $db->exec('ALTER TABLE reservation ADD UNIQUE KEY reservation_hash_uindex (hash)');
}
try {
    $db->beginTransaction();
    foreach (['pricing', 'reservation', 'booking', 'administrator', 'customer', 'room_prices'] as $table) {
        $db->exec("DELETE FROM `$table`");
    }
    $db->exec(file_get_contents(dirname(__DIR__) . '/db/demo-accounts.sql'));
    $price = $db->prepare('INSERT INTO room_prices (room_type, price) VALUES (?, ?)');
    foreach (['deluxe' => 250, 'double' => 180, 'single' => 150] as $type => $value) {
        $price->execute([$type, $value]);
    }
    $db->commit();
    echo "Reset complete: 1 administrator, 2 customers, no bookings, and default room prices.\n";
} catch (Throwable $e) {
    if ($db->inTransaction()) $db->rollBack();
    throw $e;
}
