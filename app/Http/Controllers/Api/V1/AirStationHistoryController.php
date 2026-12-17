<?php

namespace App\Http\Controllers\Api\V1;

use App\Services\Air\AirDailyHistory;
use App\Services\Air\AirProvider;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AirStationHistoryController
{
    public function __invoke(string $snapshot, string $station, Request $request, AirProvider $air, AirDailyHistory $daily): JsonResponse
    {
        $result = match ($request->query('period')) {
            null => $air->history($snapshot, $station),
            '30d', '30d-hourly' => $air->archiveHistory($snapshot, $station, $daily, $request->query('period') === '30d-hourly'),
            default => ['code' => 'AIR_INVALID_PERIOD'],
        };
        $status = match ($result['code'] ?? null) {
            'AIR_SNAPSHOT_CHANGED' => 409,
            'AIR_STATION_NOT_FOUND' => 404,
            'AIR_SOURCE_UNAVAILABLE', 'AIR_ARCHIVE_UNAVAILABLE' => 503,
            'AIR_INVALID_PERIOD' => 422,
            default => 200,
        };

        return response()->json($result, $status)
            ->header('Cache-Control', 'no-store')->header('Referrer-Policy', 'no-referrer');
    }
}
