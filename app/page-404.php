<?php
http_response_code(404);
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no">
    <link rel="stylesheet" href="../assets/css/bootstrap.min.css">
    <link rel="stylesheet" href="../assets/css/fontawesome.min.css">
    <link rel="stylesheet" href="../css/main.css">
    <link rel="icon" type="image/png" href="../image/hotel.png">
    <title>404 – Page Not Found | Hotel Heritage</title>
</head>
<body class="bg-light">

    <nav class="navbar navbar-dark bg-dark">
        <a class="navbar-brand" href="../index.php">
            <img src="../image/hotel.png" width="30" height="30" class="d-inline-block align-top mr-2"
                 ondragstart="return false;" oncontextmenu="return false;" alt="Hotel Heritage">
            Hotel Heritage
        </a>
    </nav>

    <div class="container d-flex flex-column align-items-center justify-content-center" style="min-height: calc(100vh - 56px);">
        <div class="text-center py-5">
            <i class="fas fa-exclamation-triangle fa-4x text-warning mb-4"></i>
            <h1 class="display-1 font-weight-bold text-dark">404</h1>
            <h4 class="text-muted mb-3">Page Not Found</h4>
            <p class="text-secondary mb-4">The page you're looking for doesn't exist or has been moved.</p>
            <a href="../index.php" class="btn btn-dark btn-lg">
                <i class="fas fa-home mr-2"></i>Back to Home
            </a>
        </div>
    </div>

    <script src="../assets/js/jquery.min.js"></script>
    <script src="../assets/js/bootstrap.bundle.min.js"></script>
</body>
</html>
