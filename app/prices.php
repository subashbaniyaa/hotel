<?php
require_once __DIR__ . '/DB.php';
function hotel_room_prices()
{
    $prices = [];
    foreach (DB::getInstance()->query('SELECT room_type, price FROM room_prices')->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $prices[$row['room_type']] = (float) $row['price'];
    }
    foreach (['deluxe', 'double', 'single'] as $type) {
        if (!isset($prices[$type]) || $prices[$type] <= 0) {
            throw new RuntimeException('Room prices are missing. Import db/bootstrap.sql.');
        }
    }
    return $prices;
}
