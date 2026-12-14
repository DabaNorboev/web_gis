<?php

declare(strict_types=1);

use PhpParser\Node\Stmt\ClassMethod;
use PhpParser\NodeFinder;
use PhpParser\ParserFactory;

require_once __DIR__.'/../vendor/autoload.php';

/** @param iterable<string, string> $sources */
function repeatedMethodBodies(iterable $sources): array
{
    $parser = (new ParserFactory)->createForNewestSupportedVersion();
    $finder = new NodeFinder;
    $groups = [];
    foreach ($sources as $path => $source) {
        $tree = $parser->parse($source);
        $tokens = $parser->getTokens();
        foreach ($finder->findInstanceOf($tree, ClassMethod::class) as $method) {
            if (! $method->stmts) {
                continue;
            }
            $last = $method->stmts[array_key_last($method->stmts)]->getEndTokenPos();
            $body = [];
            for ($i = $method->stmts[0]->getStartTokenPos(); $i <= $last; $i++) {
                if (! $tokens[$i]->is([T_WHITESPACE, T_COMMENT, T_DOC_COMMENT])) {
                    $body[] = $tokens[$i]->text;
                }
            }
            if (count($body) >= 50) {
                $groups[hash('sha256', serialize($body))][] = $path.':'.$method->getStartLine().' '.$method->name;
            }
        }
    }

    return array_values(array_filter($groups, static fn ($locations) => count($locations) > 1));
}

if (realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    $paths = [];
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator(__DIR__.'/../app')) as $file) {
        if ($file->getExtension() === 'php') {
            $paths[] = $file->getPathname();
        }
    }
    sort($paths);
    $sources = (static function () use ($paths) {
        foreach ($paths as $path) {
            yield substr($path, strlen(__DIR__.'/../')) => file_get_contents($path);
        }
    })();
    $duplicates = repeatedMethodBodies($sources);
    foreach ($duplicates as $locations) {
        echo '::warning::Repeated PHP method body: '.implode(' / ', $locations).PHP_EOL;
    }
    echo count($paths).' PHP files, '.count($duplicates).' repeated method groups'.PHP_EOL;
}
