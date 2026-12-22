<?php

namespace Tests\Integration;

use App\Services\Analysis\RetailPoiProvider;
use Illuminate\Support\Facades\DB;
use Tests\PostgisTestCase;

class InfrastructurePoiTest extends PostgisTestCase
{
    public function test_independent_activation_radius_membership_and_missing_coverage(): void
    {
        $this->artisan('migrate', ['--force' => true])->assertSuccessful();
        $dir = sys_get_temp_dir().'/poi-'.bin2hex(random_bytes(6));
        mkdir($dir);
        $boundary = $dir.'/boundary.json';
        $polygon = ['type' => 'Polygon', 'coordinates' => [[[92, 55], [94, 55], [94, 57], [92, 57], [92, 55]]]];
        file_put_contents($boundary, json_encode($polygon, JSON_THROW_ON_ERROR));
        config(['place_analysis.infrastructure_enabled' => true, 'placelens.inputs' => $dir]);
        $rules = config('placelens.infrastructure');
        DB::beginTransaction();
        try {
            DB::table('dataset_imports')->whereIn('dataset_key', array_keys($rules))->update(['is_active' => false]);
            foreach ($rules as $category => $tags) {
                $tag = array_key_first($tags);
                $attributes = match ($category) {
                    'food', 'sport' => ['amenity' => 'cafe', 'leisure' => 'sports_centre'],
                    'mfc' => ['office' => 'government', 'government' => 'public_service', 'brand' => 'Мои документы'],
                    'finance' => ['amenity' => 'bank', 'atm' => 'yes'],
                    'playground' => ['leisure' => 'playground', 'access' => 'private'],
                    'medical' => ['amenity' => 'doctors', 'healthcare' => 'laboratory'],
                    default => [$tag => $tags[$tag][0]],
                };
                $nodes = [];
                foreach ([199, 200, 201] as $metres) {
                    $point = DB::selectOne('SELECT ST_X(g::geometry) lon,ST_Y(g::geometry) lat FROM
                        (SELECT ST_Project(ST_SetSRID(ST_MakePoint(93,56),4326)::geography,?::float8,0.0::float8) g) p', [$metres]);
                    $nodes[] = ['type' => 'node', 'id' => $metres, 'tags' => $attributes] + (array) $point;
                }
                $counts = ['node' => 3, 'way' => 0, 'relation' => 0];
                if ($category === 'mfc') {
                    foreach ([['office' => 'insurance', 'name' => 'МФЦ'],
                        ['office' => 'government', 'government' => 'public_service', 'name' => 'Другая служба']] as $tags) {
                        $nodes[] = ['id' => 100 + count($nodes), 'tags' => $tags] + $nodes[0];
                        $counts['node']++;
                    }
                }
                $outcomes = [];
                if ($category === 'sport') {
                    // Same exterior, distinct inner service. The exterior intersects the circle.
                    $ring = array_map(fn ($p) => ['lon' => $p[0], 'lat' => $p[1]], [
                        [92.999, 55.999], [93.001, 55.999], [93.001, 56.003], [92.999, 56.003], [92.999, 55.999],
                    ]);
                    $tags = ['leisure' => 'stadium'];
                    $nodes[] = ['type' => 'way', 'id' => 21, 'tags' => $tags, 'geometry' => $ring];
                    $nodes[] = ['type' => 'relation', 'id' => 22, 'tags' => $tags + ['type' => 'multipolygon'],
                        'members' => [['type' => 'way', 'ref' => 21, 'role' => 'outer', 'geometry' => $ring]]];
                    $counts['way'] = $counts['relation'] = 1;
                    $outcomes[] = ['source_id' => 'osm:relation:22', 'status' => 'emitted'];
                }
                $input = ['elements' => $nodes, 'preparation' => [
                    'schema_version' => 2, 'dataset_key' => $category, 'categories' => [$category],
                    'method' => 'complete_source_members_bbox_v2', 'object_types' => ['node', 'way', 'relation'],
                    'rules' => [$category => $rules[$category]], 'pbf_sha256' => hash('sha256', 'fixture'),
                    'script_sha256' => hash('sha256', 'producer'), 'retail_script_sha256' => hash('sha256', 'shared'),
                    'common_script_sha256' => hash('sha256', 'common'), 'boundary_sha256' => hash_file('sha256', $boundary),
                    'bbox' => [92, 55, 94, 57], 'extraction_geometry' => $polygon,
                    'emitted_counts' => $counts,
                    'relation_audit' => ['selected_count' => count($outcomes), 'outcomes' => $outcomes],
                ]];
                file_put_contents($dir.'/'.$category.'.json', json_encode($input, JSON_THROW_ON_ERROR));
            }
            $params = ['--database' => 'web_gis_test', '--only' => array_keys($rules)];
            // Import the synthetic rectangle explicitly. Setup always uses the city boundary.
            foreach (array_keys($rules) as $category) {
                $this->artisan('osm:import-poi', [
                    'category' => $category, 'file' => $dir.'/'.$category.'.json', '--boundary' => $boundary,
                ])->assertSuccessful();
            }
            $provider = app(RetailPoiProvider::class);
            $read = fn ($lon) => $provider->analyze(['lon' => $lon, 'lat' => 56], 200);
            $block = $read(93);
            $this->assertSame('poi-v6-infrastructure', $block['method_version']);
            $this->artisan('placelens:setup', $params)->assertSuccessful();
            $this->assertSame($block['data']['dataset_by_category'], $read(93)['data']['dataset_by_category']);
            $empty = $read(93.5);
            $partial = $read(92.0001);
            foreach (array_keys($rules) as $key) {
                $this->assertSame($key === 'sport' ? 3 : 2, $block['data']['counts_by_category'][$key]);
                $this->assertSame(0, $empty['data']['counts_by_category'][$key]);
                $this->assertNull($partial['data']['counts_by_category'][$key]);
                $this->assertSame('PARTIAL', $partial['coverage']['by_category'][$key]['status']);
            }
            $items = collect($block['data']['items']);
            $this->assertSame('public_service', $items->firstWhere('category', 'mfc')['subtype']);
            $this->assertSame('bank', $items->firstWhere('category', 'finance')['subtype']);
            $this->assertSame('conflict', $items->firstWhere('category', 'medical')['subtype']);
            $this->assertSame('private', $items->firstWhere('category', 'playground')['access']);
            DB::table('dataset_imports')->where('dataset_key', 'food')->update(['is_active' => false]);
            $missing = $read(93);
            $this->assertNull($missing['data']['counts_by_category']['food']);
            $this->assertSame(3, $missing['data']['counts_by_category']['sport']);
            $sport = $items->where('category', 'sport');
            $this->assertFalse($sport->contains('id', 'osm:way:21'));
            $this->assertSame('osm:relation:22', $sport->firstWhere('id', 'osm:node:199')['container_id']);
        } finally {
            DB::rollBack();
            foreach (glob($dir.'/*.json') as $path) {
                unlink($path);
            }
            rmdir($dir);
        }
    }
}
