<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class WindStationTest extends TestCase
{
    private const ROUTE = '/api/v1/place-analysis/wind-station';

    public function test_direction_from_wraps_around_north_and_does_not_call_open_meteo(): void
    {
        Http::fake();
        $place = ['lon' => 93, 'lat' => 56];
        $station = ['lon' => 93, 'lat' => 56.01];
        foreach ([359 => 'from', 180 => 'towards', 90 => null] as $direction => $side) {
            $this->postJson(self::ROUTE, ['place' => $place, 'station' => $station, 'direction_from_deg' => $direction])
                ->assertOk()->assertExactJson(['side' => $side])->assertHeader('Referrer-Policy', 'no-referrer');
        }
        $this->postJson(self::ROUTE, ['place' => $place, 'station' => $place, 'direction_from_deg' => 0])
            ->assertOk()->assertExactJson(['side' => null]);
        Http::assertNothingSent();
    }

    public function test_query_and_invalid_body_are_rejected_without_echoing_coordinates(): void
    {
        $body = ['place' => ['lon' => 93.7654321, 'lat' => 56], 'station' => ['lon' => 93, 'lat' => 56.01]];
        $this->postJson(self::ROUTE, $body + ['direction_from_deg' => 360])
            ->assertUnprocessable()->assertJsonPath('code', 'INVALID_REQUEST')
            ->assertHeader('Cache-Control', 'no-store, private')->assertDontSee('93.7654321');
        $this->postJson(self::ROUTE.'?latitude=56.7654321', $body + ['direction_from_deg' => 0])
            ->assertUnprocessable()->assertDontSee('56.7654321');
    }
}
