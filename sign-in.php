<?php
ob_start();
require_once __DIR__ . '/app/security.php';

if (isset($_SESSION["authenticated"]) || hotel_is_admin()) {
    header("Location: index.php");
    exit;
}
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <link rel="icon" type="image/png" href="image/favicon/favicon-32x32.png">
    <meta name="csrf-token" content="<?php echo hotel_escape($_SESSION['csrf_token']); ?>">
    <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no">

    <link rel="stylesheet" href="assets/css/bootstrap.min.css">
    <link rel="stylesheet" href="assets/css/fontawesome.min.css">
    <link rel="stylesheet" href="css/main.css">

    <title>Sign in</title>
</head>
<body class="bg-secondary">

<div class="container py-5">
    <div class="row">
        <div class="col-md-12">
            <h2 class="text-center mb-5">Welcome back! Let's get you in.</h2>
            <div class="row">
                <div class="col-md-6 mx-auto">
                    <div class="card border-secondary">
                        <div class="card-header bg-dark text-white">
                            <h3 class="mb-0 my-2"><i class="fas fa-sign-in-alt mr-2"></i>Login</h3>
                        </div>
                        <div class="card-body">
                            <form class="form" role="form" autocomplete="off" id="login-form" method="post">
                                <div class="form-group">
                                    <label for="loginEmail">Email</label>
                                    <span class="red-asterisk"> *</span>
                                    <input type="email" class="form-control"
                                           id="loginEmail"
                                           maxlength="50" autocomplete="username"
                                           name="loginEmail"
                                           placeholder="email address"
                                           required>
                                </div>
                                <div class="form-group">
                                    <label for="loginPassword">Password</label>
                                    <span class="red-asterisk"> *</span>
                                    <div class="position-relative">
                                        <input type="password" class="form-control"
                                               id="loginPassword"
                                               maxlength="72" autocomplete="current-password"
                                               name="loginPassword"
                                               placeholder="password"
                                               required
                                               style="padding-right:2.5rem;">
                                        <button type="button" id="toggleLoginPassword" tabindex="-1"
                                                style="position:absolute;right:0.6rem;top:50%;transform:translateY(-50%);background:none;border:none;padding:0;color:#6c757d;line-height:1;">
                                            <i class="fas fa-eye" id="toggleLoginPasswordIcon"></i>
                                        </button>
                                    </div>
                                </div>
                                <div class="form-group">
                                    <p>Not registered? <a href="register.php">Register here.</a></p>
                                </div>
                                <BR>
                                <div class="form-group">
                                    <a  href="index.php" class="btn btn-dark">Home</a>
                                    <input type="submit" class="btn btn-primary btn-md float-right"
                                           value="Sign in" name="loginSubmitBtn">
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>

<script src="js/utilityFunctions.js"></script>

<script src="assets/js/jquery.min.js"></script>
<script src="js/security.js"></script>
<script src="assets/js/bootstrap.bundle.min.js"></script>

<script src="js/form-submission.js"></script>

<script>
    document.getElementById('toggleLoginPassword').addEventListener('click', function () {
        var passwordField = document.getElementById('loginPassword');
        var icon = document.getElementById('toggleLoginPasswordIcon');
        if (passwordField.type === 'password') {
            passwordField.type = 'text';
            icon.classList.remove('fa-eye');
            icon.classList.add('fa-eye-slash');
        } else {
            passwordField.type = 'password';
            icon.classList.remove('fa-eye-slash');
            icon.classList.add('fa-eye');
        }
    });
</script>
</body>
</html>
