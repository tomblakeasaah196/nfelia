<?php
/**
 * The pages tests/docs/pdfview_test.js opens: a stand-in for an app page with
 * the links that open PDFs, and the files behind them. Run by the test with
 * `php -S 127.0.0.1:PORT tests/docs/pdfview_router.php` from the checkout.
 */
$root = dirname(__DIR__, 2);
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);

// The app's own scripts, as the site serves them.
if (str_starts_with($path, '/assets/')) {
    return false;
}

// A small two-page PDF, made here so the test needs no fixture file.
function tiny_pdf(): string {
    $objs = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>',
        null,
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 6 0 R >>',
        null,
    ];
    $draw = ["0.43 0 0.22 rg 40 700 515 100 re f 0 0 0 rg 40 600 300 20 re f", "0 0.4 0.3 rg 40 40 515 760 re f"];
    $objs[3] = '<< /Length ' . strlen($draw[0]) . " >>\nstream\n" . $draw[0] . "\nendstream";
    $objs[5] = '<< /Length ' . strlen($draw[1]) . " >>\nstream\n" . $draw[1] . "\nendstream";
    $out = "%PDF-1.4\n";
    $at = [];
    foreach ($objs as $i => $o) {
        $at[] = strlen($out);
        $out .= ($i + 1) . " 0 obj\n" . $o . "\nendobj\n";
    }
    $xref = strlen($out);
    $out .= "xref\n0 " . (count($objs) + 1) . "\n0000000000 65535 f \n";
    foreach ($at as $a) $out .= sprintf("%010d 00000 n \n", $a);
    return $out . "trailer\n<< /Size " . (count($objs) + 1) . " /Root 1 0 R >>\nstartxref\n" . $xref . "\n%%EOF\n";
}

if ($path === '/doc/tok1' && ($_GET['format'] ?? '') === 'pdf') {
    header('Content-Type: application/pdf');
    header('Content-Disposition: attachment; filename="Invoice_INV-001.pdf"');
    echo tiny_pdf();
    return true;
}
if ($path === '/doc/gone') {
    http_response_code(404);
    echo 'Not found';
    return true;
}
if ($path === '/orders/proof/1') {
    header('Content-Type: image/png');
    // A 40x30 red picture
    $chunk = fn($t, $d) => pack('N', strlen($d)) . $t . $d . pack('N', crc32($t . $d));
    $rows = str_repeat("\0" . str_repeat("\xC0\x20\x20", 40), 30);
    echo "\x89PNG\r\n\x1a\n" . $chunk('IHDR', pack('NNCCCCC', 40, 30, 8, 2, 0, 0, 0))
        . $chunk('IDAT', gzcompress($rows)) . $chunk('IEND', '');
    return true;
}
if ($path === '/page') {
    header('Content-Type: text/html; charset=utf-8');
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        . '<title>Invoice</title></head><body><h1>Invoice INV-001</h1>'
        . '<a id="pdf" href="/doc/tok1?format=pdf" download="INV-001.pdf"><span>Download PDF</span></a> '
        . '<a id="gone" href="/doc/gone?format=pdf">Download PDF</a> '
        . '<a id="proof" href="/orders/proof/1" target="_blank" rel="noopener" data-nf-view="Payment screenshot">Payment screenshot</a> '
        . '<a id="other" href="/page?x=1">Another page</a>'
        . '<script src="/assets/js/pdfview.js" defer></script></body></html>';
    return true;
}
http_response_code(404);
echo 'Not found';
return true;
