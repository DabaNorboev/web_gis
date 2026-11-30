<?php

namespace App\Http\Controllers\Api\V1;

use App\Services\Weather\OpenMeteoWeatherProvider;
use App\Services\Weather\WindRoseProvider;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CurrentWeatherController
{
    public function __invoke(Request $request, OpenMeteoWeatherProvider $weather): JsonResponse
    {
        return $this->weather($request, $weather->current(...));
    }

    public function windRose(Request $request, WindRoseProvider $weather): JsonResponse
    {
        return $this->weather($request, $weather->windRose(...));
    }

    private function weather(Request $request, callable $load): JsonResponse
    {
        if ($request->query->count() !== 0) {
            return $this->respond(['code' => 'WEATHER_INVALID_REQUEST'], 422);
        }
        if (! config('weather.enabled')) {
            return $this->respond(['code' => 'WEATHER_DISABLED'], 503);
        }
        $data = $load();

        return $data === null
            ? $this->respond(['code' => 'WEATHER_UNAVAILABLE'], 503)
            : $this->respond($data, 200);
    }

    private function respond(array $body, int $status): JsonResponse
    {
        return response()->json($body, $status)
            ->header('Cache-Control', 'no-store')
            ->header('Referrer-Policy', 'no-referrer');
    }
}
