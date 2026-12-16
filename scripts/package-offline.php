<?php
// From workspace root: php legacy/motel/scripts/package-offline.php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
$root = dirname(__DIR__);
$workspace = dirname($root, 2);
$outputDir = $workspace . '/generated-artifacts';
if (!is_dir($outputDir)) mkdir($outputDir, 0775, true);
$target = $outputDir . '/hotel-heritage-xampp.zip';
$temporary = $target . '.tmp';
$zip = new ZipArchive();
if ($zip->open($temporary, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
    throw new RuntimeException('Could not open output ZIP.');
}
$files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
foreach ($files as $file) {
    if (!$file->isFile()) continue;
    $relative = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
    if (preg_match('~^(?:\\.data|vendor|node_modules|\\.git|image/screenshot|documentation)/~', $relative)) continue;
    if (in_array($relative, ['hotel.sql', 'README.md'], true)) continue;
    if (str_starts_with($relative, 'db/') && !in_array($relative, ['db/bootstrap.sql', 'db/demo-accounts.sql'], true)) continue;
    if (str_starts_with($relative, 'lib/phpPasswordHashing/') && in_array(basename($relative), ['demo.php', 'readme.md'], true)) continue;
    if (str_ends_with($relative, '.log') || str_ends_with($relative, '.cache')) continue;
    // Snapshot bytes now; addFile defers reads until close and can fail if a file changes.
    $bytes = file_get_contents($file->getPathname());
    if ($bytes === false || !$zip->addFromString('motel/' . $relative, $bytes)) {
        throw new RuntimeException("Could not package $relative.");
    }
}
$zip->addFromString('motel/hotel.sql',
    file_get_contents($root . '/db/bootstrap.sql') . "\n" .
    file_get_contents($root . '/db/demo-accounts.sql'));
$zip->addFromString('motel/README.md', file_get_contents($root . '/README-XAMPP.md'));
if (!$zip->close() || !rename($temporary, $target)) {
    throw new RuntimeException('Could not finish the ZIP. The previous download was not replaced.');
}
echo "Created $target\n";
