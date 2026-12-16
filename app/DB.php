<?php

class DB
{
    private static $instance = null;

    private function __construct()
    {
    }

    public static function getInstance()
    {
        if (empty(self::$instance)) {
            $config = require dirname(__DIR__) . '/config.php';
            $db_info = [
                "host" => getenv('DB_HOST') ?: $config['host'],
                "port" => getenv('DB_PORT') ?: $config['port'],
                "user" => getenv('DB_USER') ?: $config['user'],
                "pass" => getenv('DB_PASSWORD') !== false ? getenv('DB_PASSWORD') : $config['password'],
                "name" => getenv('DB_NAME') ?: $config['name']
            ];

            try {
                self::$instance = new PDO(
                    "mysql:host=" . $db_info['host'] . ';port=' . $db_info['port'] . ';dbname=' . $db_info['name'] . ';charset=utf8mb4',
                    $db_info['user'],
                    $db_info['pass'],
                    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
                );
            } catch (PDOException $error) {
                error_log('Hotel database connection failed: ' . $error->getMessage());
                throw new RuntimeException('Database unavailable. Check config.php and import db/bootstrap.sql.');
            }
        }

        return self::$instance;
    }
}
