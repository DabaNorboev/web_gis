<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Requests\BuildingMapRequest;
use App\Services\Analysis\AnalysisFailure;
use App\Services\Analysis\BuildingMap;
use App\Services\Analysis\PlaceServiceArea;
use Illuminate\Http\JsonResponse;
use Throwable;

class BuildingMapController
{
    public function __invoke(BuildingMapRequest $request, BuildingMap $buildings, PlaceServiceArea $serviceArea): JsonResponse
    {
        $area = $request->validated();
        if ($area['scope'] === 'circle') {
            $serviceArea->requireCovered(['lon' => $area['lon'], 'lat' => $area['lat']]);
        }

        try {
            $result = $buildings->read($area);
        } catch (Throwable $error) {
            AnalysisFailure::record('buildings', $error);

            return $this->reply(['code' => 'BUILDINGS_TEMPORARILY_UNAVAILABLE'], 503);
        }

        return $result === null
            ? $this->reply(['code' => 'BUILDINGS_SNAPSHOT_UNAVAILABLE'], 503)
            : $this->reply($result + ['scope' => $area['scope']]);
    }

    private function reply(array $payload, int $status = 200): JsonResponse
    {
        return response()->json($payload, $status)->header('Cache-Control', 'no-store')
            ->header('Referrer-Policy', 'no-referrer');
    }
}
