<?php
// bcrypt only considers the first 72 bytes. Reject longer/NUL-containing input
// instead of accepting silently truncated passwords.
function hotel_password_error(string $password): ?string
{
    if (str_contains($password, "\0")) {
        return 'Passwords cannot contain a null character.';
    }
    if (mb_strlen($password, 'UTF-8') < 8 || strlen($password) > 72) {
        return 'Use at least 8 characters and no more than 72 UTF-8 bytes for your password.';
    }
    return null;
}

function hotel_hash_password(string $password): string
{
    $error = hotel_password_error($password);
    if ($error !== null) {
        throw new InvalidArgumentException($error);
    }
    return password_hash($password, PASSWORD_BCRYPT);
}

function hotel_password_for_storage(string $hash): string
{
    if (strlen($hash) !== 60 || password_get_info($hash)['algoName'] !== 'bcrypt') {
        throw new InvalidArgumentException('A valid bcrypt hash is required before saving a password.');
    }
    return $hash;
}
