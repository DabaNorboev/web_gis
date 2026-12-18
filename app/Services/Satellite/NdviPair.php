<?php

namespace App\Services\Satellite;

final class NdviPair
{
    /** Both sparse arrays use the same row-major offsets. Code 0 always means transparent. */
    public static function classify(array $a, array $b, int $width, int $height, float $epsilon, float $threshold): array
    {
        $changes = $zones = str_repeat('0', $width * $height);
        $common = 0;
        foreach ($a as $offset => $value) {
            if (! isset($b[$offset])) {
                continue;
            }
            $common++;
            $delta = $b[$offset] - $value;
            $changes[$offset] = $delta > $epsilon ? '2' : ($delta < -$epsilon ? '3' : '1');
            $zones[$offset] = (string) (1 + (int) ($value >= $threshold) + 2 * (int) ($b[$offset] >= $threshold));
        }

        return [
            'width' => $width, 'height' => $height, 'common_pixels' => $common,
            'changes' => self::summary($changes, 3, $common),
            'zones' => self::summary($zones, 4, $common),
        ];
    }

    private static function summary(string $cells, int $size, int $common): array
    {
        $groups = [];
        for ($code = 1; $code <= $size; $code++) {
            $count = substr_count($cells, (string) $code);
            $groups[] = ['area_m2' => $common ? $count * 100 : null, 'fraction' => $common ? $count / $common : null];
        }

        return ['cells' => $cells, 'groups' => $groups];
    }
}
