<?php

namespace Tests\Unit;

use PhpToken;
use PHPUnit\Framework\TestCase;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

class AnalysisBoundariesTest extends TestCase
{
    public function test_analysis_services_do_not_build_http_responses_or_resolve_dependencies_via_helpers(): void
    {
        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(__DIR__.'/../../app/Services/Analysis'));
        foreach ($files as $file) {
            if ($file->getExtension() !== 'php') {
                continue;
            }
            $tokens = array_values(array_filter(PhpToken::tokenize(file_get_contents($file->getPathname())),
                fn (PhpToken $token) => ! $token->isIgnorable()));
            foreach ($tokens as $index => $token) {
                if (! $token->is([T_STRING, T_NAME_QUALIFIED, T_NAME_FULLY_QUALIFIED])) {
                    continue;
                }
                $name = strtolower(ltrim($token->text, '\\'));
                $location = $file->getFilename().':'.$token->line;
                if (str_starts_with($name, 'illuminate\\http\\') || str_starts_with($name, 'app\\http\\')) {
                    $this->fail("HTTP dependency in $location");
                }
                if (($tokens[$index + 1]->text ?? '') === '('
                    && ! $tokens[$index - 1]->is([T_OBJECT_OPERATOR, T_NULLSAFE_OBJECT_OPERATOR, T_DOUBLE_COLON, T_FUNCTION])) {
                    $this->assertNotContains($name, ['app', 'resolve', 'request', 'response', 'abort'], $location);
                }
            }
        }
    }
}
