<?php

namespace App\Services\Air;

use JsonException;

/** Match optional PM10 readings to the same station and source hours as PM2.5. */
final class Pm10Readings
{
    public static function aligned(?string $body, string $station, array $primary): ?array
    {
        if ($body === null) {
            return null;
        }
        try {
            $payload = json_decode($body, true, 64, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }
        $rows = $payload['data'] ?? null;
        if (! is_array($rows) || ! array_is_list($rows) || ($payload['status']['code'] ?? null) !== 1) {
            return null;
        }
        $readings = self::forStation($rows, $station);
        if (! $readings) {
            return null;
        }
        $aligned = [];
        foreach ($primary as $row) {
            $time = $row['observed_at_raw'];
            if (array_key_exists($time, $readings) !== $row['row_present']) {
                return null;
            }
            $aligned[$time] = $readings[$time] ?? null;
            unset($readings[$time]);
        }

        return $readings === [] ? $aligned : null;
    }

    private static function forStation(array $rows, string $station): ?array
    {
        $values = [];
        $hasNumber = false;
        foreach ($rows as $row) {
            if (! is_array($row) || ! is_int($row['site'] ?? null) || (string) $row['site'] !== $station) {
                continue;
            }
            $time = $row['time'] ?? null;
            $value = $row['pm10'] ?? null;
            if (! is_string($time) || ($value !== null && ! self::valid($value))) {
                return null;
            }
            $value = $value === null ? null : (float) $value;
            if (array_key_exists($time, $values) && $values[$time] !== $value) {
                return null;
            }
            $values[$time] = $value;
            $hasNumber = $hasNumber || $value !== null;
        }

        return $hasNumber ? $values : null;
    }

    private static function valid(mixed $value): bool
    {
        return (is_float($value) || is_int($value)) && is_finite($value) && $value >= 0;
    }
}
