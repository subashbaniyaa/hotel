<?php
require_once dirname(__DIR__) . '/vendor/autoload.php';

abstract class TestDatabaseCase extends PHPUnit\Framework\TestCase
{
    protected PDO $db;
    protected int $customerId;
    protected string $email;

    protected function setUp(): void
    {
        $this->db = DB::getInstance();
        $this->db->beginTransaction();
        $this->email = 'test-' . bin2hex(random_bytes(6)) . '@example.test';
        $stmt = $this->db->prepare('INSERT INTO customer (fullname, email, password, phone) VALUES (?, ?, ?, ?)');
        $stmt->execute(['Test Customer', $this->email, password_hash('Test-only-password1', PASSWORD_BCRYPT), '']);
        $this->customerId = (int) $this->db->lastInsertId();
    }

    protected function tearDown(): void
    {
        if ($this->db->inTransaction()) {
            $this->db->rollBack();
        }
    }
}
