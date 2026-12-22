<?php

namespace App\Services\Dining;

use App\Services\Gis\DatasetCoverage;
use Illuminate\Support\Facades\DB;
use RuntimeException;

final class DiningImporter
{
    public function __construct(private DatasetCoverage $coverage, private CafeSnapshot $snapshot) {}

    public function import(string $directory, bool $dryRun): array
    {
        $data = $this->snapshot->read($directory);
        $coverage = $this->coverage->prepare(file_get_contents(resource_path('gis/krasnoyarsk-boundary.geojson')));
        $config = json_encode([
            'method' => 'cafe_qgis_28416_v1', 'files' => $data['files'],
            'coverage' => $this->coverage->metadata($coverage), 'source_completeness' => 'unknown',
            'attribution' => 'ИАР М. Золотухиной · © OpenStreetMap contributors · дополнено по 2ГИС',
        ], JSON_THROW_ON_ERROR);
        $rows = json_encode($data['rows'], JSON_THROW_ON_ERROR);
        $points = <<<'SQL'
            SELECT record, name, kind, cuisine, price, ST_Transform(ST_Point(x,y,28416),4326) geom
            FROM jsonb_to_recordset(?::jsonb) AS r(record int, name text, kind text, cuisine text,
                price numeric, x double precision, y double precision)
            SQL;
        $report = (array) DB::selectOne("WITH points AS ($points)
            SELECT count(*) AS total, count(DISTINCT geom) AS locations,
                count(*) FILTER (WHERE ST_Covers(ST_GeomFromGeoJSON(?),geom) AND price > 0
                    AND btrim(name) <> '' AND btrim(kind) <> '' AND btrim(cuisine) <> '') AS valid
            FROM points", [$rows, $coverage['data_geometry']]);
        if ($report['total'] !== 838 || $report['valid'] !== 838 || $report['locations'] !== 838) {
            throw new RuntimeException('Unexpected dining snapshot contents.');
        }
        if ($dryRun) {
            return ['status' => 'validated'] + $report;
        }

        return DB::transaction(function () use ($coverage, $config, $data, $points, $rows, $report) {
            DB::selectOne("SELECT pg_advisory_xact_lock(hashtextextended('web_gis:dining',0))");
            $source = ['source' => 'Cafe_QGIS', 'dataset_key' => 'dining'];
            $identity = $source + [
                'configuration_sha256' => hash('sha256', $config),
                'checksum_sha256' => hash('sha256', implode('', $data['files'])),
            ];
            $previous = DB::table('dataset_imports')->where($identity)->where('status', 'succeeded')->first();
            if ($previous) {
                return ['status' => 'skipped', 'import_id' => $previous->id] + $report;
            }
            $id = DB::table('dataset_imports')->insertGetId($identity + [
                'source_version' => 'Cafe_QGIS/shp/cafe@2025-07-01',
                'configuration' => $config,
            ]);
            DB::insert("INSERT INTO dining_places SELECT ?, p.* FROM ($points) p", [$id, $rows]);
            $this->coverage->store($id, $coverage);
            DB::table('dataset_imports')->where($source)->where('is_active', true)->update(['is_active' => false]);
            DB::table('dataset_imports')->where('id', $id)->update([
                'is_active' => true, 'status' => 'succeeded', 'finished_at' => DB::raw('clock_timestamp()'),
                'row_count' => $report['total'], 'result' => json_encode($report, JSON_THROW_ON_ERROR),
            ]);

            return ['status' => 'imported', 'import_id' => $id] + $report;
        });
    }
}
