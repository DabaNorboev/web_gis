<?php

namespace App\Services\Weather;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

class OpenMeteoWeatherProvider
{
    private const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

    public const LATITUDE = 56.01;

    public const LONGITUDE = 92.85;

    public function current(): ?array
    {
        return Cache::remember('weather:open-meteo:krasnoyarsk:v1', 600, fn () => $this->fetchCurrent());
    }

    private function fetchCurrent(): ?array
    {
        try {
            $response = Http::acceptJson()->withoutRedirecting()->connectTimeout(2)->timeout(4)
                ->get(self::ENDPOINT, [
                    'latitude' => self::LATITUDE,
                    'longitude' => self::LONGITUDE,
                    'current' => 'temperature_2m,wind_speed_10m,wind_direction_10m',
                    'temperature_unit' => 'celsius',
                    'wind_speed_unit' => 'ms',
                    'timezone' => 'GMT',
                    'timeformat' => 'unixtime',
                ]);
        } catch (ConnectionException) {
            return null;
        }
        if (! $response->ok() || strlen($response->body()) > 16_384) {
            return null;
        }
        $body = $response->json();
        $current = $body['current'] ?? null;
        $units = $body['current_units'] ?? null;
        if (! is_array($current) || ! is_array($units) || ($body['utc_offset_seconds'] ?? null) !== 0
            || ($units['time'] ?? null) !== 'unixtime') {
            return null;
        }

        $validAt = $current['time'] ?? null;
        $now = now()->getTimestamp();
        if (! is_int($validAt) || $validAt < $now - 7200 || $validAt > $now + 900) {
            return null;
        }
        $temperature = $this->value($current, $units, 'temperature_2m', '°C');
        $speed = $this->value($current, $units, 'wind_speed_10m', 'm/s');
        $speed = $speed !== null && $speed >= 0 ? $speed : null;
        $direction = $this->value($current, $units, 'wind_direction_10m', '°');
        $direction = $speed > 0 && $direction !== null && $direction >= 0 && $direction <= 360
            ? ($direction === 360.0 ? 0.0 : $direction) : null;
        if ($temperature === null && $speed === null) {
            return null;
        }

        return [
            'method' => 'MODEL_ESTIMATE',
            'scope' => 'CITY_REFERENCE',
            'reference' => ['city' => 'Красноярск', 'lat' => self::LATITUDE, 'lon' => self::LONGITUDE],
            'source' => ['name' => 'Open-Meteo', 'url' => 'https://open-meteo.com/', 'licence' => 'CC-BY-4.0'],
            'valid_at' => gmdate('Y-m-d\TH:i:s\Z', $validAt),
            'temperature_c' => $temperature,
            'wind_speed_m_s' => $speed,
            'wind_direction_deg' => $direction,
            'wind_direction_reason' => match (true) {
                $speed === null => 'WIND_SPEED_UNAVAILABLE',
                $speed === 0.0 => 'CALM',
                $direction === null => 'WIND_DIRECTION_UNAVAILABLE',
                default => null,
            },
        ];
    }

    private function value(array $current, array $units, string $name, string $unit): ?float
    {
        $value = $current[$name] ?? null;

        return ($units[$name] ?? null) === $unit && (is_int($value) || is_float($value)) && is_finite($value)
            ? (float) $value : null;
    }
}
