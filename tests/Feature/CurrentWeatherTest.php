<?php

namespace Tests\Feature;

use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CurrentWeatherTest extends TestCase
{
    private const ROUTE = '/api/v1/weather/current';

    private const UPSTREAM = 'https://api.open-meteo.com/v1/forecast';

    public function test_disabled_and_invalid_requests_never_contact_the_provider(): void
    {
        Http::preventStrayRequests();
        config(['weather.enabled' => false]);

        $this->getJson(self::ROUTE)->assertServiceUnavailable()->assertExactJson(['code' => 'WEATHER_DISABLED']);
        config(['weather.enabled' => true]);
        $this->getJson(self::ROUTE.'?longitude=1&latitude=2')->assertUnprocessable()
            ->assertExactJson(['code' => 'WEATHER_INVALID_REQUEST']);
        Http::assertNothingSent();
    }

    public function test_city_reference_returns_model_time_and_caches_the_normalized_result(): void
    {
        $this->freezeTime();
        config(['weather.enabled' => true]);
        Http::preventStrayRequests();
        Http::fake([self::UPSTREAM.'?*' => Http::response($this->forecast(['wind_direction_10m' => 360]))]);

        $this->getJson(self::ROUTE)->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertJsonPath('method', 'MODEL_ESTIMATE')->assertJsonPath('scope', 'CITY_REFERENCE')
            ->assertJsonPath('reference.city', 'Красноярск')
            ->assertJsonPath('source.name', 'Open-Meteo')->assertJsonPath('source.licence', 'CC-BY-4.0')
            ->assertJsonPath('valid_at', now()->utc()->toIso8601ZuluString())
            ->assertJsonPath('temperature_c', -7.2)->assertJsonPath('wind_speed_m_s', 4.25)
            ->assertJsonPath('wind_direction_deg', 0)->assertJsonPath('wind_direction_reason', null);
        $this->getJson(self::ROUTE)->assertOk();

        Http::assertSentCount(1);
        Http::assertSent(fn (Request $request) => $request->url() === self::UPSTREAM.'?'.http_build_query([
            'latitude' => 56.01, 'longitude' => 92.85, 'current' => 'temperature_2m,wind_speed_10m,wind_direction_10m',
            'temperature_unit' => 'celsius', 'wind_speed_unit' => 'ms', 'timezone' => 'GMT', 'timeformat' => 'unixtime',
        ]));
    }

    public function test_calm_missing_fields_and_provider_failure_remain_distinct(): void
    {
        $this->freezeTime();
        config(['weather.enabled' => true]);
        Http::preventStrayRequests();
        Http::fake([self::UPSTREAM.'?*' => Http::sequence()
            ->push($this->forecast(['time' => now()->subHours(3)->getTimestamp()]))
            ->push(['private' => 'upstream body'], 502)
            ->push($this->forecast(['wind_speed_10m' => null]))
            ->push($this->forecast(['wind_speed_10m' => 0, 'temperature_2m' => null]))]);

        $this->getJson(self::ROUTE)->assertServiceUnavailable()->assertExactJson(['code' => 'WEATHER_UNAVAILABLE']);
        $this->travel(31)->seconds();
        $this->getJson(self::ROUTE)->assertServiceUnavailable()->assertExactJson(['code' => 'WEATHER_UNAVAILABLE']);
        $this->travel(29)->seconds();
        $this->getJson(self::ROUTE)->assertServiceUnavailable()->assertExactJson(['code' => 'WEATHER_UNAVAILABLE']);
        Http::assertSentCount(2);
        $this->travel(2)->seconds();
        $this->getJson(self::ROUTE)->assertOk()->assertJsonPath('temperature_c', -7.2)
            ->assertJsonPath('wind_speed_m_s', null)->assertJsonPath('wind_direction_deg', null)
            ->assertJsonPath('wind_direction_reason', 'WIND_SPEED_UNAVAILABLE');
        $this->travel(11)->minutes();
        $this->getJson(self::ROUTE)->assertOk()->assertJsonPath('temperature_c', null)
            ->assertJsonPath('wind_speed_m_s', 0)->assertJsonPath('wind_direction_deg', null)
            ->assertJsonPath('wind_direction_reason', 'CALM');
        Http::assertSentCount(4);
    }

    private function forecast(array $current): array
    {
        return [
            'utc_offset_seconds' => 0,
            'current_units' => ['time' => 'unixtime', 'temperature_2m' => '°C', 'wind_speed_10m' => 'm/s', 'wind_direction_10m' => '°'],
            'current' => $current + ['time' => now()->getTimestamp(), 'temperature_2m' => -7.2,
                'wind_speed_10m' => 4.25, 'wind_direction_10m' => 246],
        ];
    }
}
