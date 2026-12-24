<?php

namespace App\Services\Dining;

use App\Services\Gis\DatasetCoverage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

final class DiningProvider
{
    public function __construct(private DatasetCoverage $coverage) {}

    public function analyze(array $point, int $radius): array
    {
        try {
            if (DB::getDriverName() !== 'pgsql') {
                return ['status' => 'UNAVAILABLE', 'data' => null];
            }
            return DB::transaction(function () use ($point, $radius): array {
                DB::statement("SET LOCAL statement_timeout = '2s'");
                DB::statement("SET LOCAL lock_timeout = '500ms'");
                $snapshot = DB::table('dataset_imports')->where([
                    'source' => 'Cafe_QGIS', 'dataset_key' => 'dining', 'is_active' => true,
                ])->first(['id', 'source_version']);
                if (! $snapshot) {
                    return ['status' => 'UNAVAILABLE', 'data' => null];
                }
                $rows = DB::select(<<<'SQL'
                    WITH center AS (SELECT ST_Point(?,?,4326)::geography AS location)
                    SELECT record AS id, name, kind, cuisine, price::float8 AS price,
                        ST_X(geom) AS lon, ST_Y(geom) AS lat,
                        ST_Distance(geom::geography,location) AS distance_m
                    FROM dining_places CROSS JOIN center
                    WHERE dataset_import_id=? AND ST_DWithin(geom::geography,location,? + 0.001)
                        AND ST_Distance(geom::geography,location) <= ?
                    ORDER BY distance_m,record
                    SQL, [$point['lon'], $point['lat'], $snapshot->id, $radius, $radius]);
                $coverage = $this->coverage->assess($snapshot->id, $point['lon'], $point['lat'], $radius);

                return ['status' => 'READY', 'data' => [
                    'snapshot' => $snapshot->id, 'version' => $snapshot->source_version,
                    'coverage' => $coverage['status'], 'completeness' => 'UNKNOWN',
                    'observed_at' => null, 'places' => $rows,
                ]];
            });
        } catch (Throwable $error) {
            Log::error('Dining snapshot read failed.', ['exception_type' => get_class($error)]);

            return ['status' => 'ERROR', 'data' => null];
        }
    }
}
