<?php

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

class DuplicateMethodsTest extends TestCase
{
    public function test_method_bodies_ignore_formatting_but_keep_literals_and_skip_short_methods(): void
    {
        require_once __DIR__.'/../../scripts/check-php-duplicates.php';

        $body = <<<'PHP'
        if ($value === null) {
            return ['status' => 'unknown', 'count' => null, 'scope' => 'all'];
        }
        if ($value < 0) {
            throw new InvalidArgumentException("Invalid count");
        }
        $count = max(0, $value);
        return ['status' => 'known', 'count' => $count, 'scope' => 'all'];
        PHP;
        $method = static fn ($name, $code) => "<?php class Test { function $name(\$value) { $code } }";
        $groups = repeatedMethodBodies([
            'first.php' => $method('first', $body),
            'second.php' => $method('second', str_replace('max(', 'max( /* comment */ ', $body)),
            'different.php' => $method('different', str_replace('unknown', 'missing', $body)),
            'short.php' => $method('small', 'return null;'),
            'tiny.php' => $method('tiny', 'return null;'),
        ]);
        $this->assertSame([['first.php:1 first', 'second.php:1 second']], $groups);
    }
}
