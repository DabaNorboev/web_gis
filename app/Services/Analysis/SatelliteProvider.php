<?php

namespace App\Services\Analysis;

use App\Services\Publication\SourceReleases;
use App\Services\Satellite\SatelliteCatalogReader;
use App\Services\Satellite\SatelliteDelivery;
use App\Services\Satellite\SceneCatalog;
use Carbon\CarbonImmutable;
use Throwable;

class SatelliteProvider implements BlockProvider
{
    public function isConnected(): bool
    {
        return config('placelens.postgres_publications')
            ? (bool) config('satellite.releases')
            : config('satellite.runtime') && config('satellite.sha256');
    }

    public function fetch(array $request, array $area): array
    {
        $point = $area['center'];
        if (isset($request['ndvi_pair'])) {
            $point['ndvi_pair'] = $request['ndvi_pair'] + ['date_a' => $request['date']];
        }

        return $this->analyze($point, $area['radius_m'], $request['date'] ?? null);
    }

    public function analyze(array $point, int $radius, ?string $date): array
    {
        $block = ['status' => 'UNAVAILABLE', 'code' => 'SATELLITE_NOT_CONFIGURED', 'message' => 'Спутниковый источник недоступен.',
            'coverage' => null, 'completeness' => null, 'data' => null, 'calculated_at' => CarbonImmutable::now('UTC')->toISOString()];
        if (! $this->isConnected()) {
            return $block;
        }
        try {
            $release = null;
            if (config('placelens.postgres_publications')) {
                $release = SourceReleases::active('satellite');
                if (! $release) {
                    return $block;
                }
                $root = SatelliteDelivery::releaseDirectory($release['version']);
                $reader = new SatelliteCatalogReader($root.'/runtime', $release['reader_sha256'], $release['runtime']);
                $result = $reader->forPoint($point['lon'], $point['lat'], $radius, $point['ndvi_pair'] ?? null);
            } else {
                $result = $this->read($point, $radius);
            }
            $catalog = new SceneCatalog($result);
            if ($catalog->status === 'SOURCE_UNAVAILABLE') {
                $block['code'] = $catalog->reason;

                return $block;
            }
            unset($result['metrics']); // Operational timings are not public place metadata.
            $selected = ['date' => $date, 'status' => 'UNAVAILABLE', 'reason' => $date === null ? 'DATE_NOT_SELECTED' : 'DATE_NOT_IN_CATALOG', 'coverage' => null, 'mean_ndvi' => null,
                'mean_ndvi_reason' => $date === null ? 'DATE_NOT_SELECTED' : 'DATE_NOT_IN_CATALOG', 'layers' => null];
            $area = array_column($result['releases'], null, 'date');
            $scene = $date === null ? null : $catalog->find($date, $area);
            $usable = $scene?->isUsableFor($area) ?? false;
            if ($scene) {
                $selected = $area[$scene->capturedOn] + ['layers' => null];
            }
            $delivery = new SatelliteDelivery($release);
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
                foreach ($catalog->availableScenes($area) as $available) {
                    $dateRef = $available->metadata;
                    $layers = $delivery->sources($c, $dateRef);
                    if ($dateRef['date'] === ($result['recommended']['date'] ?? null)) {
                        $result['recommended']['layers'] = $layers;
                    }
                    $raster = $layers['ndvi'] ?? null;
                    if ($raster !== null) {
                        $result['ndvi_rasters'][] = ['date' => $dateRef['date'], 'raster' => $raster];
                    }
                }
                if ($usable && $scene) {
                    $selected['layers'] = $delivery->sources($c, $scene->metadata);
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
