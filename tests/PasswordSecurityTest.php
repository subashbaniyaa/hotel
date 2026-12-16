<?php
require_once dirname(__DIR__) . '/vendor/autoload.php';
require_once dirname(__DIR__) . '/app/passwords.php';

class PasswordSecurityTest extends PHPUnit\Framework\TestCase
{
    public function testBcryptIsSaltedAndVerifiable(): void
    {
        $password = 'Strong test password 123!';
        $hash = hotel_hash_password($password);
        self::assertSame('bcrypt', password_get_info($hash)['algoName']);
        self::assertTrue(password_verify($password, $hash));
        self::assertFalse(password_verify('wrong', $hash));
        self::assertNotSame($hash, hotel_hash_password($password));
    }

    public function testBcryptByteLimitIsEnforced(): void
    {
        self::assertNull(hotel_password_error(str_repeat('a', 72)));
        self::assertNotNull(hotel_password_error(str_repeat('a', 73)));
        self::assertNotNull(hotel_password_error(str_repeat('界', 25)));
        self::assertNull(hotel_password_error(str_repeat('界', 8)));
        self::assertNotNull(hotel_password_error(str_repeat('界', 3)));
    }

    public function testNullBytesAreRejected(): void
    {
        $this->expectException(InvalidArgumentException::class);
        hotel_hash_password("validpass\0suffix");
    }

    public function testShortPasswordsAreNotAllowedForNewRegistrations(): void
    {
        $this->expectException(InvalidArgumentException::class);
        hotel_hash_password('short');
    }
}
