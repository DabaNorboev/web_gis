<?php

namespace App\Services\Weather;

use Closure;
use Illuminate\Support\Facades\Cache;

final class WeatherCache
{
    public static function remember(string $key, int $seconds, Closure $fetch): ?array
    {
        // Laravel treats null as a miss. Keep temporary failures distinct from valid partial data.
        $result = Cache::remember(
            $key,
            fn ($value) => $value === false ? 30 : $seconds,
            fn () => $fetch() ?? false,
        );

        return $result === false ? null : $result;
    }
}
