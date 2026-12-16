<?php
header('Content-Type: application/json; charset=utf-8');
require_once __DIR__ . '/prices.php';
try {
    echo json_encode(hotel_room_prices());
} catch (Throwable $e) {
    http_response_code(503);
    echo json_encode(['error' => 'Room prices unavailable. Check the database setup.']);
}
