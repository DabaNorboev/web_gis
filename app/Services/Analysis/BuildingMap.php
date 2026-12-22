<?php

namespace App\Services\Analysis;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class BuildingMap
{
    private const MAP_LIMIT = 1500;

    private const METERS_PER_LEVEL = 3.0;

    public function read(array $scope): ?array
    {
        if (DB::getDriverName() !== 'pgsql' || ! Schema::hasTable('osm_buildings')) {
            return null;
        }

        return DB::transaction(function () use ($scope): ?array {
            DB::statement("SET LOCAL statement_timeout = '2s'");
            DB::statement("SET LOCAL lock_timeout = '500ms'");
            $snapshot = DB::table('dataset_imports')->where('source', 'OpenStreetMap')
                ->where('dataset_key', 'buildings')->where('status', 'succeeded')->where('is_active', true)
                ->first(['id', 'configuration']);
            if (! $snapshot) {
                return null;
            }

            $boundary = json_decode($snapshot->configuration, true, flags: JSON_THROW_ON_ERROR)['selection_boundary'] ?? null;
            if (isset($scope['radius_m'])) {
                $target = 'SELECT ST_SetSRID(ST_MakePoint(?, ?), 4326) AS geom, ?::float8 AS radius';
                $parameters = [$scope['lon'], $scope['lat'], $scope['radius_m']];
                // In Krasnoyarsk (55–57° N) both coordinate axes exceed 50 km per degree.
                // This expanded box only feeds the geometry GiST. Geography decides inclusion.
                $matches = 'b.geom && ST_Expand(target.geom, target.radius / 50000.0)
                    AND ST_DWithin(b.geom::geography, target.geom::geography, target.radius + 0.001)
                    AND ST_Distance(b.geom::geography, target.geom::geography) <= target.radius';
                $covered = 'ST_Covers(boundary, geom) AND ST_Distance(geom::geography, ST_Boundary(boundary)::geography) >= radius';
                $outside = 'NOT ST_DWithin(boundary::geography, geom::geography, radius)';
            } else {
                if (isset($scope['corners'])) {
                    $target = 'SELECT ST_ConvexHull(ST_GeomFromGeoJSON(?)) AS geom';
                    $parameters = [json_encode(['type' => 'MultiPoint', 'coordinates' => $scope['corners']], JSON_THROW_ON_ERROR)];
                } else {
                    $target = 'SELECT ST_MakeEnvelope(?, ?, ?, ?, 4326) AS geom';
                    $parameters = [$scope['west'], $scope['south'], $scope['east'], $scope['north']];
                }
                $matches = 'b.geom && target.geom AND ST_Intersects(b.geom, target.geom)';
                $covered = 'ST_Covers(boundary, geom)';
                $outside = 'ST_Disjoint(boundary, geom)';
            }
            $result = DB::selectOne(<<<SQL
                WITH target AS ($target), footprint AS (
                    SELECT ST_GeomFromGeoJSON(?::text) AS boundary
                ), matched AS MATERIALIZED (
                    SELECT osm_type, osm_id, b.geom,
                        b.raw_data #>> '{tags,building}' AS building,
                        b.raw_data #>> '{tags,amenity}' AS amenity,
                        b.raw_data #>> '{tags,office}' AS office,
                        b.raw_data #>> '{tags,leisure}' AS leisure,
                        b.raw_data #>> '{tags,shop}' AS shop,
                        b.raw_data #>> '{tags,tourism}' AS tourism,
                        b.raw_data #>> '{tags,healthcare}' AS healthcare,
                        b.raw_data #>> '{tags,height}' AS height,
                        b.raw_data #>> '{tags,building:levels}' AS levels,
                        b.raw_data #>> '{tags,min_height}' AS min_height,
                        b.raw_data #>> '{tags,building:min_level}' AS min_level
                    FROM osm_buildings b CROSS JOIN target
                    WHERE b.dataset_import_id = ? AND b.feature_kind = 'building' AND b.count_exclusion IS NULL
                        AND $matches
                ), classified AS MATERIALIZED (
                    SELECT osm_type, osm_id, geom, height, levels, min_height, min_level, CASE
                        WHEN building IN ('residential','apartments','house','detached','semidetached_house',
                            'terrace','dormitory','bungalow','static_caravan') THEN 'residential'
                        WHEN building IN ('garages','garage','parking') THEN 'parking'
                        WHEN building IN ('industrial','warehouse','manufacture','factory') THEN 'industrial'
                        WHEN building IN ('school','kindergarten','university','college')
                            OR amenity IN ('school','kindergarten','university','college') THEN 'education'
                        WHEN building IN ('hospital','clinic') OR amenity IN ('hospital','clinic','doctors','dentist')
                            OR healthcare IN ('hospital','clinic','doctor','dentist') THEN 'medical'
                        WHEN building IN ('theatre','cinema','museum','library') OR tourism = 'museum'
                            OR amenity IN ('cinema','theatre','arts_centre','library') THEN 'culture'
                        WHEN building IN ('sports_centre','sports_hall','stadium','grandstand')
                            OR leisure IN ('sports_centre','sports_hall','stadium','fitness_centre','swimming_pool') THEN 'leisure'
                        WHEN amenity IN ('restaurant','cafe','fast_food','food_court','bar','pub','ice_cream') THEN 'dining'
                        WHEN building IN ('retail','supermarket','kiosk') OR amenity = 'marketplace'
                            OR shop IN ('mall','supermarket','convenience','department_store','bakery','florist',
                                'greengrocer','kiosk','car','car_parts','alcohol','electronics','butcher','yes') THEN 'retail'
                        WHEN building IN ('government','police','fire_station','courthouse','civic','public')
                            OR amenity IN ('townhall','police','fire_station','courthouse') OR office = 'government' THEN 'civic'
                        WHEN building IN ('office','commercial') OR (office IS NOT NULL AND office NOT IN ('','no'))
                            THEN 'business'
                        ELSE 'unknown' END AS category
                    FROM matched
                )
                SELECT
                    (SELECT CASE WHEN boundary IS NULL THEN 'UNKNOWN'
                        WHEN $covered THEN 'COVERED'
                        WHEN $outside THEN 'OUTSIDE'
                        ELSE 'PARTIAL' END FROM target CROSS JOIN footprint) AS coverage,
                    (SELECT count(*) FROM classified) AS total,
                    (SELECT jsonb_object_agg(category, n) FROM (
                        SELECT category, count(*) AS n FROM classified GROUP BY category
                    ) AS counts) AS counts,
                    (SELECT jsonb_agg(jsonb_build_object('type','Feature','geometry',ST_AsGeoJSON(geom, 7)::jsonb,
                        'properties',jsonb_build_object('category',category,'height',height,'levels',levels,
                            'min_height',min_height,'min_level',min_level))) FROM (
                        SELECT geom, category, height, levels, min_height, min_level
                        FROM classified ORDER BY osm_type, osm_id LIMIT ?
                    ) AS displayed) AS features
                SQL, [...$parameters, $boundary ? json_encode($boundary, JSON_THROW_ON_ERROR) : null, $snapshot->id, self::MAP_LIMIT]);

            return [
                'snapshot_id' => (int) $snapshot->id,
                'coverage' => $result->coverage,
                'total' => $result->coverage === 'COVERED' ? (int) $result->total : null,
                'found' => (int) $result->total,
                'counts' => json_decode($result->counts ?? '{}', false, flags: JSON_THROW_ON_ERROR),
                'map_limited' => (int) $result->total > self::MAP_LIMIT,
                'geometry' => [
                    'type' => 'FeatureCollection',
                    'features' => array_map(function (array $feature): array {
                        $tags = $feature['properties'];
                        $feature['properties'] = ['category' => $tags['category']] + $this->dimensions($tags);

                        return $feature;
                    }, json_decode($result->features ?? '[]', true, flags: JSON_THROW_ON_ERROR)),
                ],
            ];
        });
    }

    private function dimensions(array $tags): array
    {
        $height = $this->number($tags['height'], meters: true);
        $source = 'height';
        if ($height === null || $height <= 0) {
            $height = $this->levelHeight($tags['levels']);
            $source = 'levels';
        }
        $base = $this->number($tags['min_height'], meters: true) ?? $this->levelHeight($tags['min_level']);
        if (trim($tags['min_height'] ?? '') === '' && trim($tags['min_level'] ?? '') === '') {
            $base = 0.0;
        }
        if ($height === null || $base === null || $height <= $base) {
            return ['height_m' => null, 'base_m' => null, 'height_source' => 'unavailable'];
        }

        return ['height_m' => $height, 'base_m' => $base, 'height_source' => $source];
    }

    private function levelHeight(?string $value): ?float
    {
        $levels = $this->number($value);
        $height = $levels === null ? null : $levels * self::METERS_PER_LEVEL;

        return $height !== null && is_finite($height) ? $height : null;
    }

    private function number(?string $value, bool $meters = false): ?float
    {
        $value = trim($value ?? '');
        if ($meters) {
            $value = preg_replace('/\s*m$/i', '', $value);
        }
        if (! is_numeric($value)) {
            return null;
        }
        $number = (float) $value;

        return is_finite($number) && $number >= 0 ? $number : null;
    }
}
