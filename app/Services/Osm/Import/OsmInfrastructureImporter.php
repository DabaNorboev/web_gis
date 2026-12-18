<?php

namespace App\Services\Osm\Import;

use Illuminate\Support\Facades\DB;

final class OsmInfrastructureImporter extends OsmGroceryImporter
{
    protected function structuralAliases(string $stage): array
    {
        // A component outline can duplicate a multipolygon with holes. Keep distinct services.
        return DB::select("WITH candidates AS (
            SELECT DISTINCT w.source_id alias, r.source_id canonical FROM {$stage} r
            CROSS JOIN LATERAL jsonb_array_elements(r.raw_data->'osm'->'members') m
            JOIN {$stage} w ON w.source_id='osm:way:'||(m->>'ref')
            CROSS JOIN LATERAL ST_Dump(r.geom) part
            WHERE r.source_id LIKE 'osm:relation:%' AND m->>'type'='way' AND m->>'role'='outer'
                AND r.raw_data->>'subtype'=w.raw_data->>'subtype'
                AND (r.name IS NULL OR w.name IS NULL OR r.name=w.name)
                AND ((w.raw_data->'tags')-'building') <@ (r.raw_data->'tags')
                AND ST_GeometryType(w.geom)='ST_Polygon'
                AND ST_Equals(ST_ExteriorRing(w.geom),ST_ExteriorRing(part.geom))
        ) SELECT alias,min(canonical) canonical FROM candidates GROUP BY alias HAVING count(*)=1 ORDER BY alias");
    }

    protected function annotate(string $stage): void
    {
        // Describe spatial nesting only. It is not proof of shared ownership or access.
        DB::statement("WITH nested AS (
            SELECT DISTINCT ON (child.source_id) child.source_id, parent.source_id container
            FROM {$stage} child JOIN {$stage} parent ON child.source_id <> parent.source_id
                AND ST_GeometryType(parent.geom) <> 'ST_Point'
                AND ST_Covers(parent.geom,child.geom) AND NOT ST_Equals(parent.geom,child.geom)
            ORDER BY child.source_id, ST_Area(ST_Transform(parent.geom,32646)), parent.source_id
        ) UPDATE {$stage} s SET raw_data=jsonb_set(s.raw_data,'{container}',to_jsonb(n.container))
            FROM nested n WHERE s.source_id=n.source_id");
    }
}
