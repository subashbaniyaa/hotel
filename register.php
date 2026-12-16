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

    <title>Register</title>
</head>
<body class="bg-secondary">

<div class="container py-5">
    <div class="row">
        <div class="col-md-12">
            <h2 class="text-center mb-5">Welcome! Let's get you started.</h2>
            <div class="row">
                <div class="col-md-6 mx-auto card-holder">
                    <div class="card border-secondary">
                        <div class="card-header bg-dark text-white">
                            <h3 class="mb-0 my-2"><i class="fas fa-user-plus mr-2"></i>Sign Up</h3>
                        </div>
                        <div class="card-body">
                            <form class="form" role="form" autocomplete="off" id="registration-form" method="post">
                                <div class="form-group">
                                    <label for="registrationFullName">Name <span class="red-asterisk">*</span></label>
                                    <input type="text" class="form-control"
                                           id="registrationFullName"
                                           maxlength="100" autocomplete="name"
                                           name="registrationFullName"
                                           placeholder="full name" required>
                                </div>
                                <div class="form-group">
                                    <label for="registrationPhoneNumber">Phone Number</label>
                                    <input type="text" class="form-control"
                                           id="registrationPhoneNumber"
                                           maxlength="25" autocomplete="tel"
                                           name="registrationPhoneNumber"
                                           placeholder="98XXXXXXXX">
                                </div>
                                <div class="form-group">
                                    <label for="registrationEmail">Email</label>
                                    <span class="red-asterisk"> *</span>
                                    <input type="email" class="form-control"
                                           id="registrationEmail"
                                           maxlength="50" autocomplete="username"
                                           name="registrationEmail"
                                           placeholder="email@domain.com" required="">
                                </div>
                                <div class="form-group">
                                    <label for="registrationPassword">Password</label>
                                    <span class="red-asterisk"> *</span>
                                    <div class="position-relative">
                                        <input type="password" class="form-control"
                                               id="registrationPassword"
                                               autocomplete="new-password"
                                               name="registrationPassword"
                                               placeholder="password"
                                               title="8–72 characters" minlength="8" maxlength="72"
                                               required=""
                                               style="padding-right:2.5rem;">
                                        <button type="button" id="toggleRegPassword" tabindex="-1"
                                                style="position:absolute;right:0.6rem;top:50%;transform:translateY(-50%);background:none;border:none;padding:0;color:#6c757d;line-height:1;">
                                            <i class="fas fa-eye" id="toggleRegPasswordIcon"></i>
                                        </button>
                                    </div>
                                </div>
                                <div class="form-group">
                                    <label for="registrationPassword2">Confirm Password</label>
                                    <span class="red-asterisk"> *</span>
                                    <div class="position-relative">
                                        <input type="password" class="form-control"
                                               id="registrationPassword2"
                                               minlength="8" maxlength="72" autocomplete="new-password"
                                               name="registrationPassword2"
                                               placeholder="retype Password" required=""
                                               style="padding-right:2.5rem;">
                                        <button type="button" id="toggleRegPassword2" tabindex="-1"
                                                style="position:absolute;right:0.6rem;top:50%;transform:translateY(-50%);background:none;border:none;padding:0;color:#6c757d;line-height:1;">
                                            <i class="fas fa-eye" id="toggleRegPassword2Icon"></i>
                                        </button>
                                    </div>
                                    <small class="form-text text-muted">At least 8 characters; maximum 72 UTF-8 bytes. Non-English characters may use several bytes.</small>
                                </div>
                                <div class="form-group">
                                    <p>Already registered? <a href="sign-in.php">Sign in here.</a></p>
                                </div>
                                <BR>
                                <div class="form-group">
                                    <a  href="index.php" class="btn btn-dark">Home</a>
                                    <input type="submit" class="btn btn-primary btn-md float-right"
                                            name="registerSubmitBtn" value="Create Account">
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
    document.getElementById('toggleRegPassword').addEventListener('click', function () {
        var passwordField = document.getElementById('registrationPassword');
        var icon = document.getElementById('toggleRegPasswordIcon');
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

    document.getElementById('toggleRegPassword2').addEventListener('click', function () {
        var passwordField = document.getElementById('registrationPassword2');
        var icon = document.getElementById('toggleRegPassword2Icon');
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
