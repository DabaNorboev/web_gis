<?php

namespace App\Services\Weather;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

class WindRoseProvider
{
    private const TIMEZONE = 'Asia/Krasnoyarsk';

    private const WINDOW_DAYS = 30;

    private const ARCHIVE_LAG_DAYS = 7;

    public function windRose(): ?array
    {
        $end = now(self::TIMEZONE)->startOfDay()->subDay();

        return Cache::remember('weather:wind-rose:ifs:v1:'.$end->toDateString(), 3600, fn () => $this->fetch($end));
    }

    private function fetch(Carbon $end): ?array
    {
        // Include a week for archive delivery lag before choosing the displayed 30-day window.
        $lookback = self::WINDOW_DAYS + self::ARCHIVE_LAG_DAYS;
        $earliest = $end->copy()->subDays($lookback - 1);
        try {
            $response = Http::acceptJson()->withoutRedirecting()->connectTimeout(2)->timeout(4)
                ->get('https://archive-api.open-meteo.com/v1/archive', [
                    'latitude' => OpenMeteoWeatherProvider::LATITUDE,
                    'longitude' => OpenMeteoWeatherProvider::LONGITUDE,
                    'start_date' => $earliest->toDateString(),
                    'end_date' => $end->toDateString(),
                    'hourly' => 'wind_speed_10m,wind_direction_10m',
                    'wind_speed_unit' => 'ms',
                    'timezone' => self::TIMEZONE,
                    'models' => 'ecmwf_ifs',
                ]);
        } catch (ConnectionException) {
            return null;
        }
        if (! $response->ok() || strlen($response->body()) > 131_072) {
            return null;
        }

        $body = $response->json();
        $units = $body['hourly_units'] ?? [];
        $times = $body['hourly']['time'] ?? null;
        $speeds = $body['hourly']['wind_speed_10m'] ?? null;
        $directions = $body['hourly']['wind_direction_10m'] ?? null;
        if (($body['timezone'] ?? null) !== self::TIMEZONE || ($body['utc_offset_seconds'] ?? null) !== $end->getOffset()
            || ($units['time'] ?? null) !== 'iso8601' || ($units['wind_speed_10m'] ?? null) !== 'm/s'
            || ($units['wind_direction_10m'] ?? null) !== '°' || ! is_array($times) || ! array_is_list($times)
            || ! is_array($speeds) || ! array_is_list($speeds) || ! is_array($directions) || ! array_is_list($directions)
            || count($times) > $lookback * 24 || count($speeds) !== count($times) || count($directions) !== count($times)) {
            return null;
        }

        $expected = [];
        $endOfDay = $end->copy()->endOfDay();
        for ($hour = $earliest->copy(); $hour->lte($endOfDay); $hour->addHour()) {
            $expected[$hour->format('Y-m-d\TH:i')] = null;
        }
        $seen = [];
        foreach ($times as $index => $time) {
            if (! is_string($time) || ! array_key_exists($time, $expected) || isset($seen[$time])) {
                return null;
            }
            $seen[$time] = true;
            $speed = $speeds[$index];
            $direction = $directions[$index];
            if ((! is_int($speed) && ! is_float($speed)) || ! is_finite($speed) || $speed < 0) {
                continue;
            }
            if ((float) $speed === 0.0) {
                $expected[$time] = 'calm';
            } elseif ((is_int($direction) || is_float($direction)) && is_finite($direction) && $direction >= 0 && $direction <= 360) {
                $expected[$time] = (int) floor(($direction + 22.5) / 45) % 8;
            }
        }

        $usable = array_filter($expected, fn ($hour) => $hour !== null);
        if ($usable !== []) {
            $end = Carbon::parse(substr(array_key_last($usable), 0, 10), self::TIMEZONE)->startOfDay();
        }
        $start = $end->copy()->subDays(self::WINDOW_DAYS - 1);
        if ($start->lt($earliest)) {
            return null;
        }

        $counts = array_fill(0, 8, 0);
        $calm = 0;
        $startDate = $start->toDateString();
        $endDate = $end->toDateString();
        foreach ($usable as $time => $sector) {
            $day = substr($time, 0, 10);
            if ($day < $startDate || $day > $endDate) {
                continue;
            }
            if ($sector === 'calm') {
                $calm++;
            } else {
                $counts[$sector]++;
            }
        }
        $total = array_sum($counts) + $calm;
        $expectedHours = self::WINDOW_DAYS * 24;

        return [
            'start_date' => $startDate,
            'end_date' => $endDate,
            'timezone' => self::TIMEZONE,
            'model' => 'ECMWF IFS',
            'expected_hours' => $expectedHours,
            'missing_hours' => $expectedHours - $total,
            'calm_hours' => $calm,
            'calm_share' => $total > 0 ? $calm / $total : null,
            'sectors' => array_map(fn (int $sector, int $hours) => [
                'direction_deg' => $sector * 45,
                'hours' => $hours,
                'share' => $total > 0 ? $hours / $total : null,
            ], array_keys($counts), $counts),
        ];
    }
}
