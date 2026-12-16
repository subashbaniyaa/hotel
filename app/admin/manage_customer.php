<?php

ob_start();
require_once dirname(__DIR__) . '/security.php';
hotel_require_admin();

require_once '../DB.php';
require '../Util.php';
require '../models/Customer.php';
require '../dao/CustomerDAO.php';
require '../handlers/CustomerHandler.php';

if (hotel_is_admin()) {
    if (isset($_SESSION["isAdmin"]) && $_SESSION["isAdmin"][1] == "true") {

        if ($_SERVER["REQUEST_METHOD"] == "POST" && isset($_POST["action"])) {
            $action = $_POST["action"];

            // ---- DELETE CUSTOMER ----
            if ($action === "delete") {
                $cid = isset($_POST["cid"]) ? intval($_POST["cid"]) : 0;
                if ($cid <= 0) {
                    echo Util::displayAlertV1("Invalid customer ID.", "danger");
                    exit;
                }
                $sql = 'DELETE FROM `customer` WHERE `cid` = ? AND isadmin = 0';
                $stmt = DB::getInstance()->prepare($sql);
                if ($stmt->execute([$cid]) && $stmt->rowCount() > 0) {
                    echo Util::displayAlertV1("Customer has been <b>deleted</b> successfully. This page will reload to reflect changes.", "success");
                } else {
                    echo Util::displayAlertV1("Failed to delete customer. Please try again.", "danger");
                }
                exit;
            }

            // ---- UPDATE CUSTOMER ----
            if ($action === "update") {
                $cid      = isset($_POST["cid"])      ? intval($_POST["cid"])            : 0;
                $fullname = isset($_POST["fullname"]) ? trim($_POST["fullname"])          : '';
                $phone    = isset($_POST["phone"])    ? trim($_POST["phone"])             : '';

                if ($cid <= 0 || $fullname === '' || mb_strlen($fullname) > 100 || mb_strlen($phone) > 25) {
                    echo Util::displayAlertV1("Invalid data provided.", "danger");
                    exit;
                }

                $exists = DB::getInstance()->prepare('SELECT COUNT(*) FROM customer WHERE cid = ? AND isadmin = 0');
                $exists->execute([$cid]);
                if (!(int) $exists->fetchColumn()) {
                    exit(Util::displayAlertV1("Customer not found or account is an administrator.", "danger"));
                }
                $sql = 'UPDATE `customer` SET fullname = :fullname, phone = :phone WHERE cid = :cid AND isadmin = 0';
                $stmt = DB::getInstance()->prepare($sql);
                if ($stmt->execute(['fullname' => $fullname, 'phone' => $phone, 'cid' => $cid])) {
                    echo Util::displayAlertV1("Customer details <b>updated</b> successfully. This page will reload to reflect changes.", "success");
                } else {
                    echo Util::displayAlertV1("Failed to update customer. Please try again.", "danger");
                }
                exit;
            }

            echo Util::displayAlertV1("Unknown action.", "danger");
        }

    } else {
        echo Util::displayAlertV1("Unauthorized.", "danger");
    }
} else {
    echo Util::displayAlertV1("Not allowed.", "danger");
}
