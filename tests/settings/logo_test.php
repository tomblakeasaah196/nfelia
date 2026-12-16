<?php
/**
 * A logo too big in pixels is refused with words that say so
 * (image_pixels_problem() in app/helpers/functions.php), not "pick a JPG,
 * PNG or WebP": a client's 2.4 MB PNG of 9467 x 11098 pixels was refused as
 * if it were the wrong kind of file. The settings page now shrinks such a
 * logo before sending it; this is what a browser that couldn't gets told.
 *
 * Only the picture's header is read, so the pictures here are headers alone.
 * No database and no server:
 *   php tests/settings/logo_test.php
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

$root  = dirname(__DIR__, 2);
$fails = 0;
require_once $root . '/app/helpers/functions.php';

function check(string $what, bool $ok): void {
    global $fails;
    echo ($ok ? 'ok   ' : 'FAIL ') . $what . "\n";
    if (!$ok) $fails++;
}

/** A PNG signature and header saying $w x $h, written to a temp file. */
function png_header(int $w, int $h): string {
    $ihdr = pack('NN', $w, $h) . "\x08\x06\x00\x00\x00";
    $png  = "\x89PNG\r\n\x1a\n" . pack('N', 13) . 'IHDR' . $ihdr . pack('N', crc32('IHDR' . $ihdr));
    $path = tempnam(sys_get_temp_dir(), 'nflogo');
    file_put_contents($path, $png);
    return $path;
}

$huge  = png_header(9467, 11098);
$edge  = png_header(7000, 7000);     // 49 million pixels: allowed
$wide  = png_header(20000, 2700);    // 54 million pixels: refused
$text  = tempnam(sys_get_temp_dir(), 'nflogo');
file_put_contents($text, 'not a picture');

$said = image_pixels_problem($huge);
check('the client\'s 9467 x 11098 logo is too big in pixels', $said !== null);
check('the words give its size', $said !== null && str_contains($said, '9,467 x 11,098 pixels'));
check('the words say what to pick instead', $said !== null && str_contains($said, 'at most 7,000 pixels on its longest side'));
check('7000 x 7000, the size the words suggest, is allowed', image_pixels_problem($edge) === null);
check('a wide banner over the limit is refused too', image_pixels_problem($wide) !== null);
check('a file that is not a picture is left to save_image()', image_pixels_problem($text) === null);
check('a missing file is left to save_image()', image_pixels_problem('') === null);
check('save_image() refuses what is over the same limit', save_image(['tmp_name' => $huge], $huge . '.out', 1024) === false);

foreach ([$huge, $edge, $wide, $text] as $f) @unlink($f);

echo $fails ? "\n{$fails} failed\n" : "\nAll passed\n";
exit($fails ? 1 : 0);
