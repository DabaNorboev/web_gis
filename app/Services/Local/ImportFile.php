<?php

namespace App\Services\Local;

use RuntimeException;

final class ImportFile
{
    public static function read(string $path): string
    {
        if (! is_file($path) || ! is_readable($path)) {
            throw new RuntimeException('Not a readable local file: '.$path);
        }
        $contents = file_get_contents($path);
        if ($contents === false) {
            throw new RuntimeException('Cannot read file: '.$path);
        }

        return $contents;
    }
}
