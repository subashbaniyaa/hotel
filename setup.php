<?php
require_once __DIR__ . '/app/security.php';
require_once __DIR__ . '/app/DB.php';
require_once __DIR__ . '/app/passwords.php';

// Installation is intentionally restricted to a browser on the XAMPP computer.
$local = in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)
    && in_array(strtolower(explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]), ['localhost', '127.0.0.1'], true);
if (!$local) {
    http_response_code(403);
    exit('Open setup.php on localhost in XAMPP. Remote installation is disabled.');
}
$message = '';
$locked = false;
try {
    $db = DB::getInstance();
    $locked = (int) $db->query('SELECT COUNT(*) FROM customer WHERE isadmin = 1')->fetchColumn() > 0;
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        hotel_require_post();
        if ($locked) {
            throw new RuntimeException('An administrator already exists. Setup is locked.');
        }
        $name = trim($_POST['name'] ?? '');
        $email = trim($_POST['email'] ?? '');
        $password = $_POST['password'] ?? '';
        if ($name === '' || mb_strlen($name) > 100 || strlen($email) > 50
            || !filter_var($email, FILTER_VALIDATE_EMAIL) || hotel_password_error($password) !== null) {
            throw new RuntimeException('Enter a name, valid email, and password of at least 8 characters (maximum 72 UTF-8 bytes).');
        }
        // Serialize first-admin creation so parallel setup requests cannot both succeed.
        $lock = $db->query("SELECT GET_LOCK('hotel_first_admin', 5)")->fetchColumn();
        if ((int) $lock !== 1) {
            throw new RuntimeException('Setup is busy. Try again.');
        }
        try {
            if ((int) $db->query('SELECT COUNT(*) FROM customer WHERE isadmin = 1')->fetchColumn() !== 0) {
                throw new RuntimeException('An administrator already exists. Setup is locked.');
            }
            $stmt = $db->prepare('INSERT INTO customer (fullname, email, password, phone, isadmin) VALUES (?, ?, ?, ?, 1)');
            $stmt->execute([$name, $email, hotel_hash_password($password), '']);
            $locked = true;
            $message = 'Administrator created. Sign in with the email and password you just chose. Delete setup.php after installation.';
        } finally {
            $db->query("SELECT RELEASE_LOCK('hotel_first_admin')");
        }
    }
} catch (Throwable $e) {
    $message = $e instanceof PDOException
        ? 'Could not create the account. Check for a duplicate email and confirm db/bootstrap.sql was imported.'
        : $e->getMessage();
}
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <link rel="icon" type="image/png" href="image/favicon/favicon-32x32.png">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Hotel Heritage — first administrator</title>
    <link rel="stylesheet" href="assets/css/bootstrap.min.css">
</head>
<body class="bg-light">
<main class="container py-5" style="max-width:600px">
    <h1>First administrator</h1>
    <p>Import <code>db/bootstrap.sql</code> into the <code>hotel</code> database in phpMyAdmin before continuing.</p>
    <?php if ($message !== ''): ?><div role="alert" class="alert alert-info"><?php echo hotel_escape($message); ?></div><?php endif; ?>
    <?php if ($locked): ?>
        <p>Setup is locked because an administrator already exists.</p>
        <a class="btn btn-success" href="sign-in.php">Go to sign in</a>
    <?php else: ?>
        <form method="post">
            <input type="hidden" name="csrf_token" value="<?php echo hotel_escape($_SESSION['csrf_token']); ?>">
            <label for="name">Full name</label><input id="name" name="name" class="form-control mb-3" maxlength="100" required>
            <label for="email">Email</label><input id="email" name="email" type="email" class="form-control mb-3" maxlength="50" autocomplete="username" required>
            <label for="password">Password</label><input id="password" name="password" type="password" class="form-control mb-3" minlength="8" maxlength="72" autocomplete="new-password" required>
            <button class="btn btn-success">Create administrator</button>
        </form>
    <?php endif; ?>
</main>
</body>
</html>
