<?php

namespace App\Services\Dining;

use RuntimeException;

/** Only the verified Cafe_QGIS release. Offsets and record order are bound to all three hashes. */
final class CafeSnapshot
{
    private const FILES = [
        'prj' => 'a4f800e70b5705042d329bbd602baec8fc91fc47ea9c79e9374c12fdda87bd7b',
        'dbf' => '64baeac87855a87d919bb48ae0a22eb17e69bc81925aa886a27da9c841295c7b',
        'shp' => '058c025392de12d6e1faebdc6931e6b32efbb19c14ea1deca79d859e80f10926',
    ];

    public function read(string $directory): array
    {
        $files = [];
        foreach (self::FILES as $ext => $hash) {
            $file = "$directory/cafe.$ext";
            if (! is_file($file) || ! is_readable($file) || hash('sha256', $files[$ext] = file_get_contents($file)) !== $hash) {
                throw new RuntimeException("Missing or unexpected cafe.$ext release.");
            }
        }

        $rows = [];
        for ($i = 0; $i < 838; $i++) {
            // SHP: 100-byte header, 8-byte record header, 4-byte Point type, little-endian doubles.
            $point = unpack('ex/ey', $files['shp'], 112 + 28 * $i);
            // DBF: header, deletion flag, 15 character fields of width 254, type and mid_check.
            $start = 609 + 3892 * $i + 1;
            $rows[] = $point + [
                'record' => $i + 1,
                'name' => trim(substr($files['dbf'], $start + 14 * 254, 254)),
                'kind' => trim(substr($files['dbf'], $start + 15 * 254, 50)),
                'cuisine' => trim(substr($files['dbf'], $start + 6 * 254, 254)),
                'price' => trim(substr($files['dbf'], $start + 15 * 254 + 50, 11)),
            ];
        }

        return ['files' => self::FILES, 'rows' => $rows];
    }
}
