<?php

namespace App\Services\Gis;

use Illuminate\Support\Facades\DB;

class AnalysisArea
{
    public function forPoint(float $lon, float $lat, int $radiusM): array
    {
        $area = DB::selectOne(<<<'SQL'
            SELECT ST_AsGeoJSON(geom) AS geometry,
                ST_XMin(Box3D(geom)) AS west, ST_YMin(Box3D(geom)) AS south,
                ST_XMax(Box3D(geom)) AS east, ST_YMax(Box3D(geom)) AS north
            FROM (SELECT ST_Buffer(ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, ?)::geometry AS geom) AS area
            SQL, [$lon, $lat, $radiusM]);

        return ['analysis_area' => json_decode($area->geometry, true),
            'analysis_bounds' => [(float) $area->west, (float) $area->south, (float) $area->east, (float) $area->north]];
    }

    public function compare(array $a, array $b): array
    {
        $result = DB::selectOne(<<<'SQL'
            WITH points AS (
                SELECT ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography AS a,
                    ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography AS b
            ), zones AS (
                SELECT ST_Distance(a, b) AS distance_m,
                    ST_Transform(ST_Buffer(a, ?)::geometry, 32646) AS zone_a,
                    ST_Transform(ST_Buffer(b, ?)::geometry, 32646) AS zone_b
                FROM points
            ), compared AS (
                SELECT distance_m, ST_Area(zone_a) + ST_Area(zone_b) AS total_m2,
                    ST_CollectionExtract(ST_Intersection(zone_a, zone_b), 3) AS overlap
                FROM zones
            )
            SELECT distance_m, ST_Area(overlap) / (total_m2 - ST_Area(overlap)) AS overlap_fraction,
                CASE WHEN NOT ST_IsEmpty(overlap) THEN ST_AsGeoJSON(ST_Transform(overlap, 4326)) END AS intersection
            FROM compared
            SQL, [$a['lon'], $a['lat'], $b['lon'], $b['lat'], $a['radius_m'], $b['radius_m']]);

        return [
            'distance_m' => (float) $result->distance_m,
            'overlap_fraction' => min(1.0, (float) $result->overlap_fraction),
            'intersection' => $result->intersection === null ? null : json_decode($result->intersection, true),
        ];
    }
}
