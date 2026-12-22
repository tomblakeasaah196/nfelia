<?php
/**
 * A database that is away for a moment is tried again (db_connect_retry() in
 * config/database.php): after 1 second, then after 2 more. On 15 Dec 2026, 32
 * pages failed with "[2002] Connection timed out" on their only try.
 *
 * No database and no server:
 *   php tests/db/connect_test.php
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

require_once dirname(__DIR__, 2) . '/config/database.php';

$fails = 0;
function check(string $what, bool $ok): void {
    global $fails;
    echo ($ok ? 'ok   ' : 'FAIL ') . $what . "\n";
    if (!$ok) $fails++;
}

/** What PDO throws when it cannot connect. */
function connect_error(int $code, string $text): PDOException {
    return new PDOException("SQLSTATE[HY000] [{$code}] {$text}", $code);
}

/** A PDO without a database behind it. */
function fake_pdo(): PDO {
    return (new ReflectionClass(PDO::class))->newInstanceWithoutConstructor();
}

/** Runs db_connect_retry() against these errors, then a connection. Returns [connected, tries, waits, error]. */
function attempt(PDOException ...$errors): array {
    $tries = 0;
    $waits = [];
    $error = null;
    try {
        $pdo = db_connect_retry(function () use (&$errors, &$tries): PDO {
            $tries++;
            if ($errors) throw array_shift($errors);
            return fake_pdo();
        }, function (int $seconds) use (&$waits): void { $waits[] = $seconds; });
    } catch (PDOException $e) {
        $error = $e;
    }
    return [isset($pdo), $tries, $waits, $error];
}

$timeout = connect_error(2002, 'Connection timed out');
$refused = connect_error(2002, 'Connection refused');
$lost    = connect_error(2013, 'Lost connection to server at \'reading initial communication packet\'');

check('a database that answers is asked once, with no wait', attempt() === [true, 1, [], null]);
check('one time-out: connected on the second try, 1 second later', attempt($timeout) === [true, 2, [1], null]);
check('refused, then lost: connected on the third try', attempt($refused, $lost) === [true, 3, [1, 2], null]);
check('still away after three tries: the last error is thrown', attempt($refused, $lost, $timeout) === [false, 3, [1, 2], $timeout]);

$password = connect_error(1045, 'Access denied for user');
check('a wrong password fails at once', attempt($password) === [false, 1, [], $password]);
$missing = connect_error(1049, 'Unknown database');
check('a missing database fails at once, on a second try too', attempt($timeout, $missing) === [false, 2, [1], $missing]);

check('one try waits 5 seconds at most, so three take 18 at most', DB_CONNECT_TIMEOUT === 5);

echo $fails ? "\n{$fails} failed\n" : "\nAll passed\n";
exit($fails ? 1 : 0);
