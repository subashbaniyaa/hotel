<?php

ob_start();
require_once __DIR__ . '/security.php';
hotel_require_post();

require_once __DIR__ . '/passwords.php';
require_once 'DB.php';
require 'Util.php';
require 'dao/CustomerDAO.php';
require 'models/Customer.php';
require 'handlers/CustomerHandler.php';

if (isset($_SESSION["authenticated"]) && $_SESSION["authenticated"][1] == "false") {

    if ($_SERVER["REQUEST_METHOD"] == "POST" && isset($_POST["submitBtn"])) {
        $errors_ = null;

        $fullName = isset($_POST["fullName"]) ? trim($_POST["fullName"]) : '';
        $phone    = isset($_POST["phone"])    ? trim($_POST["phone"])    : '';
        $email    = $_SESSION['accountEmail'] ?? '';
        $cid      = hotel_customer_id();
        $newPwd   = isset($_POST["newPassword"]) ? $_POST["newPassword"] : '';

        if ($fullName === '' || mb_strlen($fullName) > 100 || mb_strlen($phone) > 25) {
            $errors_ .= Util::displayAlertV1("Enter a name of 1–100 characters and phone of at most 25 characters.", "warning");
        }

        if (empty($email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $errors_ .= Util::displayAlertV1("A valid email address is required.", "warning");
        }

        if ($cid <= 0) {
            $errors_ .= Util::displayAlertV1("Invalid session. Please log in again.", "danger");
        }

        $pwd = null;
        if ($newPwd !== '') {
            if (($passwordError = hotel_password_error($newPwd)) !== null) {
                $errors_ .= Util::displayAlertV1($passwordError, "warning");
            } elseif ($newPwd !== ($_POST['newPasswordConfirm'] ?? '')) {
                $errors_ .= Util::displayAlertV1("New passwords do not match.", "warning");
            } else {
                $owner = new Customer();
                $owner->setEmail($email);
                if (!(new CustomerHandler())->isPasswordMatchWithEmail($_POST['currentPassword'] ?? '', $owner)) {
                    $errors_ .= Util::displayAlertV1("Your current password is incorrect.", "warning");
                } else {
                    $pwd = hotel_hash_password($newPwd);
                }
            }
        }
        // If newPassword is empty, $pwd stays null — the DAO skips updating the password column

        if (!empty($errors_)) {
            echo json_encode(["success" => "false", "response" => $errors_]);
        } else {
            try {
                if (isset($_SESSION["authenticated"]) && $_SESSION["authenticated"][1] == "false") {

                    $c = new Customer();
                    $c->setId($cid);
                    $c->setFullName($fullName);
                    $c->setPhone($phone);
                    $c->setEmail($email);
                    $c->setPassword($pwd);

                    $cHandler = new CustomerHandler();
                    $updated = $cHandler->updateCustomer($c);
                    $feedback = $cHandler->getExecutionFeedback();
                    if (!$updated) {
                        throw new RuntimeException('Profile update did not complete.');
                    }

                    // Update session values to reflect changes
                    if (isset($_SESSION["username"])) {
                        $_SESSION["username"] = $cHandler->getUsername($email);
                    }
                    $_SESSION["phoneNumber"] = $phone;
                    if ($pwd !== null) session_regenerate_id(true);

                    echo json_encode(["success" => "true", "response" => Util::displayAlertV1($feedback, "success")]);
                } else {
                    echo json_encode(["success" => "false", "response" => Util::displayAlertV1("Unauthorized request.", "danger")]);
                }
            } catch (Throwable $e) {
                echo json_encode(["success" => "false", "response" => Util::displayAlertV1("A server error occurred. Please try again later.", "danger")]);
            }
        }
    }

} else {
    echo json_encode(["success" => "false", "response" => Util::displayAlertV1("Session expired. Please log in again.", "danger")]);
}
