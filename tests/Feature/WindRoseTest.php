<?php

namespace Tests\Feature;

use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class WindRoseTest extends TestCase
{
    private const ROUTE = '/api/v1/weather/wind-rose';

    private const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';

    public function test_delayed_archive_preserves_gaps_and_includes_calm_in_the_denominator(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 21:00:00 UTC'));
        config(['weather.enabled' => true]);
        Http::preventStrayRequests();
        Http::fake([self::ARCHIVE.'?*' => Http::response($this->archive(
            ['2026-10-28T00:00', '2026-10-30T02:00', '2026-11-28T06:00', '2026-11-28T07:00',
                '2026-11-28T08:00', '2026-11-28T09:00', '2026-11-29T00:00'],
            [1, 4, 5, 2, 0, 1, null],
            [90, 350, 360, 270, null, null, 45],
        ))]);

        $this->getJson(self::ROUTE)->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('start_date', '2026-10-30')->assertJsonPath('end_date', '2026-11-28')
            ->assertJsonPath('timezone', 'Asia/Krasnoyarsk')->assertJsonPath('model', 'ECMWF IFS')
            ->assertJsonPath('expected_hours', 720)->assertJsonPath('missing_hours', 716)
            ->assertJsonPath('calm_hours', 1)->assertJsonPath('calm_share', .25)
            ->assertJsonPath('sectors.0', ['direction_deg' => 0, 'hours' => 2, 'share' => .5])
            ->assertJsonPath('sectors.6', ['direction_deg' => 270, 'hours' => 1, 'share' => .25]);
        $this->getJson(self::ROUTE)->assertOk();
        Http::assertSentCount(1);
        Http::assertSent(function (Request $request) {
            parse_str(parse_url($request->url(), PHP_URL_QUERY), $query);

            return $query === [
                'latitude' => '56.01', 'longitude' => '92.85', 'start_date' => '2026-10-24',
                'end_date' => '2026-11-29', 'hourly' => 'wind_speed_10m,wind_direction_10m',
                'wind_speed_unit' => 'ms', 'timezone' => 'Asia/Krasnoyarsk', 'models' => 'ecmwf_ifs',
            ];
        });
    }

    public function test_disabled_invalid_empty_and_failed_archive_remain_distinct(): void
    {
        $this->travelTo(Carbon::parse('2026-11-30 09:00:00 Asia/Krasnoyarsk'));
        Http::preventStrayRequests();
        Http::fake([self::ARCHIVE.'?*' => Http::sequence()
            ->push(['message' => 'upstream details'], 502)
            ->push($this->archive(['2026-11-29T00:00'], [null], [0]))]);
        config(['weather.enabled' => false]);
        $this->getJson(self::ROUTE)->assertServiceUnavailable()->assertExactJson(['code' => 'WEATHER_DISABLED']);
        config(['weather.enabled' => true]);
        $this->getJson(self::ROUTE.'?station=1')->assertUnprocessable()->assertExactJson(['code' => 'WEATHER_INVALID_REQUEST']);
        Http::assertNothingSent();
        $this->getJson(self::ROUTE)->assertServiceUnavailable()->assertExactJson(['code' => 'WEATHER_UNAVAILABLE']);
        $this->travel(29)->seconds();
        $this->getJson(self::ROUTE)->assertServiceUnavailable()->assertExactJson(['code' => 'WEATHER_UNAVAILABLE']);
        Http::assertSentCount(1);
        $this->travel(2)->seconds();
        $this->getJson(self::ROUTE)->assertOk()
            ->assertJsonPath('start_date', '2026-10-31')->assertJsonPath('end_date', '2026-11-29')
            ->assertJsonPath('missing_hours', 720)->assertJsonPath('calm_share', null)->assertJsonPath('sectors.0.share', null);
        Http::assertSentCount(2);
    }

    private function archive(array $times, array $speeds, array $directions): array
    {
        return [
            'timezone' => 'Asia/Krasnoyarsk',
            'utc_offset_seconds' => 25200,
            'hourly_units' => ['time' => 'iso8601', 'wind_speed_10m' => 'm/s', 'wind_direction_10m' => '°'],
            'hourly' => ['time' => $times, 'wind_speed_10m' => $speeds, 'wind_direction_10m' => $directions],
        ];
    }
}
