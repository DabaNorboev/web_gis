<?php

namespace App\Services\Analysis;

use App\Services\Gis\DatasetCoverage;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Log;
use Throwable;

/** Independent snapshot transactions: a category failure preserves other local results. */
class RetailPoiProvider implements BlockProvider
{
    public function __construct(
        private GroceryPoiProvider $grocery,
        private PharmacyPoiProvider $pharmacy,
        private OfficialStopPoiProvider $officialStops,
        private ParkPoiProvider $parks,
        private SchoolPoiProvider $schools,
        private KindergartenPoiProvider $kindergartens,
        private DatasetCoverage $datasetCoverage,
    ) {}

    public function isConnected(): bool
    {
        return config('database.connections.'.config('database.default').'.driver') === 'pgsql';
    }

    public function fetch(array $request, array $area): array
    {
        return $this->analyze($area['center'], $area['radius_m'], coreOnly: true);
    }

    public function analyze(array $point, int $radius, bool $coreOnly = false): array
    {
        $coverage = $completeness = $availability = $items = [];
        $counts = $datasets = [];
        $providers = ['grocery' => $this->grocery, 'pharmacy' => $this->pharmacy, 'official_stop' => $this->officialStops, 'park' => $this->parks];
        $education = ! $coreOnly && config('place_analysis.education_enabled');
        $extended = ! $coreOnly && config('place_analysis.infrastructure_enabled');
        if ($education || $extended) {
            $providers += ['school' => $this->schools, 'kindergarten' => $this->kindergartens];
        }
        if ($extended) {
            foreach (array_keys(config('placelens.infrastructure')) as $category) {
                $providers[$category] = new InfrastructurePoiProvider($this->datasetCoverage, $category);
            }
        }
        $stopSummary = ['found_count' => null, 'source_without_coordinates' => null];
        $ready = $failed = false;
        foreach ($providers as $category => $provider) {
            try {
                $result = ! $education && in_array($category, ['school', 'kindergarten'], true)
                    ? PoiCategoryResult::unavailable('EDUCATION_DISABLED', 'Источник образования отключён.')
                    : $provider->analyze($point, $radius);
            } catch (Throwable $error) {
                Log::error('Place analysis category failed.', ['category' => $category, 'exception_type' => get_class($error)]);
                $result = PoiCategoryResult::failed('Не удалось рассчитать категорию '.$category.'.');
            }

            $coverage[$category] = $result->coverage;
            $completeness[$category] = $result->completeness;
            $availability[$category] = ['status' => $result->status, 'code' => $result->code, 'message' => $result->coverage['reason']];
            $counts[$category] = $result->count;
            $datasets[$category] = $result->datasetImportId;
            $stopSummary = $result->officialStopSummary ?? $stopSummary;
            $ready = $ready || $result->status === 'READY';
            $failed = $failed || $result->status === 'ERROR';
            array_push($items, ...$result->items);
        }
        // Legacy clients require a single category per ID. V5 keeps each source observation.
        $byId = [];
        foreach ($items as $item) {
            if (! isset($byId[$item['id']]) || $item['category'] === 'pharmacy') {
                $byId[$item['id']] = $item;
            }
        }
        if (! $extended) {
            $items = array_values($byId);
            foreach (array_keys($providers) as $category) {
                if ($category !== 'official_stop' && $counts[$category] !== null) {
                    $counts[$category] = count(array_filter($items, fn ($item) => $item['category'] === $category));
                }
            }
        }
        usort($items, fn ($a, $b) => ($a['distance_m'] <=> $b['distance_m']) ?: strcmp($a['id'], $b['id']) ?: strcmp($a['category'], $b['category']));
        $statuses = array_column($coverage, 'status');
        $summary = count(array_unique($statuses)) === 1 && $statuses[0] === 'OUTSIDE_SERVICE_AREA' ? 'OUTSIDE_SERVICE_AREA'
            : (in_array('PARTIAL', $statuses, true) || in_array('OUTSIDE_SERVICE_AREA', $statuses, true) ? 'PARTIAL'
                : (in_array('UNKNOWN', $statuses, true) ? 'UNKNOWN' : 'COVERED'));
        $total = ! in_array(null, $counts, true) ? count($byId) : null;

        return ['status' => $ready ? 'READY' : ($failed ? 'ERROR' : 'UNAVAILABLE'),
            'code' => $ready ? null : ($failed ? 'BLOCK_CALCULATION_FAILED' : 'POI_SNAPSHOTS_UNAVAILABLE'),
            'message' => $ready ? 'Категории рассчитаны независимо; доступность и покрытие указаны отдельно. Расстояния прямые, не пешая доступность.' : 'Нет доступных результатов POI.',
            'calculated_at' => CarbonImmutable::now('UTC')->toISOString(),
            'method_version' => match (true) {
                (bool) $extended => 'poi-v5-infrastructure',
                (bool) $education => 'poi-v4-geography-source-geometry-education',
                (bool) config('place_analysis.parks_enabled') => 'poi-v3-geography-source-geometry-park-outer-aliases',
                (bool) config('place_analysis.official_stops_enabled') => 'poi-v2-geography-source-geometry-independent-categories',
                default => 'osm-retail-v1-geography-source-geometry-independent-categories',
            },
            'availability_by_category' => $availability,
            'coverage' => ['status' => $summary, 'reason' => 'Покрытие определяется отдельно по категориям.', 'available_radius_m' => null, 'by_category' => $coverage],
            'completeness' => ['status' => in_array('PARTIAL', array_column($completeness, 'status'), true) ? 'PARTIAL' : 'UNKNOWN', 'reason' => 'Полнота источников относительно реального мира неизвестна.', 'by_category' => $completeness],
            'data' => $ready ? ['official_stop_summary' => $stopSummary, 'items' => $items, 'count' => $total, 'counts_by_category' => $counts,
                'dataset_by_category' => $datasets] : null];
    }
}
