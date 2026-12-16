<?php
require_once __DIR__ . '/TestDatabaseCase.php';

class AdminDAOTest extends TestDatabaseCase
{
    public function testLegacyAdministratorPersistenceRejectsPlaintextPasswords(): void
    {
        $admin = new Admin();
        $admin->setFullName('Raw password test');
        $admin->setEmail('raw-' . $this->email);
        $admin->setPhone('');
        $admin->setPassword('Unhashed-password-123');
        $this->expectException(InvalidArgumentException::class);
        (new AdminHandler())->createAdmin($admin);
    }

    public function testCustomerIsNotAdministratorByDefault(): void
    {
        self::assertSame(0, (new CustomerHandler())->handleIsAdmin($this->email));
    }

    public function testAdministratorRoleComesFromDatabase(): void
    {
        $stmt = $this->db->prepare('UPDATE customer SET isadmin = 1 WHERE cid = ?');
        $stmt->execute([$this->customerId]);
        self::assertSame(1, (new CustomerHandler())->handleIsAdmin($this->email));
        self::assertSame(0, (new CustomerHandler())->handleIsAdmin('missing-' . $this->email));
    }
}
