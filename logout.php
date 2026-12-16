<?php
require_once __DIR__ . '/app/security.php';
hotel_require_post();
$_SESSION = array();
if (ini_get("session.use_cookies")) {
    $params = session_get_cookie_params();
    setcookie(session_name(), '', time() - 42000, $params["path"], $params["domain"], $params["secure"], $params["httponly"]);
}
session_destroy();
setcookie('is_admin', '', time() - 3600, '/');
echo 'Signed out.';
exit;
