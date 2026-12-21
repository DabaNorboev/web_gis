<?php

namespace App\Services\Analysis;

use App\Services\Geocoding\GeocodingScope;
use App\Services\Gis\AnalysisArea;
use Throwable;

class PlaceServiceArea
{
    public function __construct(private GeocodingScope $scope, private AnalysisArea $area) {}

    public function selection(array $point, ?int $radius): array
    {
        $this->requireCovered($point);
        $result = ['status' => 'INSIDE'];
        if ($radius === null) {
            return $result;
        }

        try {
            return $result + ['point' => $point, 'radius_m' => $radius]
                + $this->area->forPoint($point['lon'], $point['lat'], $radius);
        } catch (Throwable $error) {
            AnalysisFailure::record('SELECTION_PREVIEW_UNAVAILABLE', $error);
            throw new PlaceAreaException('SELECTION_PREVIEW_UNAVAILABLE');
        }
    }

    public function requireCovered(array $point): void
    {
        try {
            $covered = $this->scope->covers($point);
        } catch (Throwable $error) {
            AnalysisFailure::record('SERVICE_AREA_UNAVAILABLE', $error);
            throw new PlaceAreaException('SERVICE_AREA_UNAVAILABLE');
        }

        if (! $covered) {
            throw new PlaceAreaException('OUTSIDE_SERVICE_AREA');
        }
    }
}
