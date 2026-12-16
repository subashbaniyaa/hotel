<?php
// The PHP development server does not read Apache .htaccess files.
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?? '/');
if (preg_match('~(?:^|/)(?:\\.data|\\.git|db|tests|scripts|vendor|documentation)(?:/|$)|(?:^|/)config\\.php$|\\.(?:sql|log)$~i', $path)
    || preg_match('~(?:^|/)(?:composer\\.(?:json|lock)|package(?:-lock)?\\.json)$~i', $path)) {
    http_response_code(403);
    exit('Access denied.');
}
return false;
