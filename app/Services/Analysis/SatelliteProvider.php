<?php

namespace App\Services\Analysis;

use App\Services\Satellite\SatelliteCatalogReader;
use App\Services\Satellite\SatelliteDelivery;
use Carbon\CarbonImmutable;
use Throwable;

class SatelliteProvider
{
    public function analyze(array $point, int $radius, ?string $date): array
    {
        $block = ['status' => 'UNAVAILABLE', 'code' => 'SATELLITE_NOT_CONFIGURED', 'message' => 'Спутниковый источник недоступен.',
            'coverage' => null, 'completeness' => null, 'data' => null, 'calculated_at' => CarbonImmutable::now('UTC')->toISOString()];
        if (! config('satellite.runtime') || ! config('satellite.sha256')) {
            return $block;
        }
        try {
            $result = $this->read($point, $radius);
            if ($result['status'] !== 'READY') {
                $block['code'] = $result['reason'];

                return $block;
            }
            unset($result['metrics']); // Operational timings are not public place metadata.
            $selected = ['date' => $date, 'status' => 'UNAVAILABLE', 'reason' => $date === null ? 'DATE_NOT_SELECTED' : 'DATE_NOT_IN_CATALOG', 'coverage' => null, 'mean_ndvi' => null,
                'mean_ndvi_reason' => $date === null ? 'DATE_NOT_SELECTED' : 'DATE_NOT_IN_CATALOG', 'layers' => null];
            foreach ($result['releases'] as $row) {
                if ($row['date'] === $date) {
                    $selected = $row + ['layers' => null];
                }
            }
            $delivery = new SatelliteDelivery;
            $result['delivery_status'] = 'UNAVAILABLE';
            $result['ndvi_rasters'] = [];
            // Keep selected and the request echo unchanged for catalog clients.
            if ($date === null && $result['available_dates']) {
                $result['recommended'] = ['date' => max(array_column($result['available_dates'], 'date')), 'layers' => null];
            }
            $result['legend'] = config('satellite.legend');
            try {
                $c = $delivery->catalog();
                $result['delivery_status'] = 'READY';
                foreach ($result['available_dates'] as $dateRef) {
                    $layers = $delivery->sources($c, $dateRef);
                    if ($dateRef['date'] === ($result['recommended']['date'] ?? null)) {
                        $result['recommended']['layers'] = $layers;
                    }
                    $raster = $layers['ndvi'] ?? null;
                    if ($raster !== null) {
                        $result['ndvi_rasters'][] = ['date' => $dateRef['date'], 'raster' => $raster];
                    }
                }
                if (isset($selected['manifest_sha256']) && ($selected['coverage']['prepared_pixels'] ?? 0) > 0) {
                    $selected['layers'] = $delivery->sources($c, $selected);
                }
            } catch (Throwable) {
                // Image delivery has its own availability; local circle results survive.
            }
            $result['selected'] = $selected;
            if (strlen(json_encode($result, JSON_THROW_ON_ERROR)) > 256 * 1024) {
                throw new \RuntimeException('RESPONSE_BUDGET_EXCEEDED');
            }
            $block['data'] = $result;
            $block['status'] = 'READY';
            $block['code'] = null;
            $block['message'] = null;
        } catch (Throwable) {
            $block['status'] = 'ERROR';
            $block['code'] = 'SATELLITE_READ_FAILED';
            $block['message'] = 'Не удалось прочитать спутниковые данные.';
        }

        return $block;
    }

    protected function read(array $point, int $radius): array
    {
        return (new SatelliteCatalogReader(config('satellite.runtime'), config('satellite.sha256')))->forPoint($point['lon'], $point['lat'], $radius, $point['ndvi_pair'] ?? null);
    }
}
