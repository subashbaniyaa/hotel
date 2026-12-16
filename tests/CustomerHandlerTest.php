<?php
require_once __DIR__ . '/TestDatabaseCase.php';

class CustomerHandlerTest extends TestDatabaseCase
{
    public function testCustomerPersistenceRejectsPlaintextPasswords(): void
    {
        $customer = new Customer();
        $customer->setEmail('raw-' . $this->email);
        $customer->setFullName('Raw password test');
        $customer->setPhone('');
        $customer->setPassword('Unhashed-password-123');
        $this->expectException(InvalidArgumentException::class);
        (new CustomerHandler())->insertCustomer($customer);
    }

    public function testCustomerLookupAndPasswordVerification(): void
    {
        $handler = new CustomerHandler();
        $customer = $handler->getCustomerObj($this->email);
        self::assertSame($this->customerId, (int) $customer->getId());
        self::assertSame('Test Customer', $customer->getFullName());
        self::assertTrue($handler->isPasswordMatchWithEmail('Test-only-password1', $customer));
        self::assertFalse($handler->isPasswordMatchWithEmail('wrong', $customer));
    }

    public function testProfileUpdatePreservesExistingPassword(): void
    {
        $handler = new CustomerHandler();
        $customer = $handler->getCustomerObj($this->email);
        $hash = $customer->getPassword();
        $customer->setFullName('Updated Name');
        $customer->setPassword(null);
        $handler->updateCustomer($customer);
        $updated = $handler->getCustomerObj($this->email);
        self::assertSame('Updated Name', $updated->getFullName());
        self::assertSame($hash, $updated->getPassword());
    }

    public function testMissingCustomerReturnsEmptyResult(): void
    {
        self::assertSame([], (new CustomerHandler())->getSingleRow('missing-' . $this->email));
    }

    public function testOverlongPasswordCannotAuthenticateByTruncation(): void
    {
        $password = str_repeat('a', 72);
        $stmt = $this->db->prepare('UPDATE customer SET password = ? WHERE cid = ?');
        $stmt->execute([password_hash($password, PASSWORD_BCRYPT), $this->customerId]);
        $customer = (new CustomerHandler())->getCustomerObj($this->email);
        self::assertTrue((new CustomerHandler())->isPasswordMatchWithEmail($password, $customer));
        self::assertFalse((new CustomerHandler())->isPasswordMatchWithEmail($password . 'extra', $customer));
    }

    public function testOldBcryptCostIsUpgradedAfterSuccessfulLogin(): void
    {
        $old = password_hash('Test-only-password1', PASSWORD_BCRYPT, ['cost' => 4]);
        $stmt = $this->db->prepare('UPDATE customer SET password = ? WHERE cid = ?');
        $stmt->execute([$old, $this->customerId]);
        $handler = new CustomerHandler();
        self::assertTrue($handler->isPasswordMatchWithEmail('Test-only-password1', $handler->getCustomerObj($this->email)));
        $new = $handler->getCustomerObj($this->email)->getPassword();
        self::assertNotSame($old, $new);
        self::assertFalse(password_needs_rehash($new, PASSWORD_BCRYPT));
        self::assertTrue(password_verify('Test-only-password1', $new));
    }
}
