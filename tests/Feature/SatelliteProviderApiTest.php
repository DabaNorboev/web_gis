<?php

namespace Tests\Feature;

use App\Services\Analysis\PlaceServiceArea;
use App\Services\Analysis\RetailPoiProvider;
use App\Services\Analysis\SatelliteProvider;
use App\Services\Gis\AnalysisArea;
use App\Services\Satellite\SatelliteCatalogReader;
use App\Services\Satellite\SceneCatalog;
use Tests\TestCase;

class SatelliteProviderApiTest extends TestCase
{
    private string $root;

    private array $catalog;

    protected function setUp(): void
    {
        parent::setUp();
        // These provider tests use their own synthetic coverage, independent of the city gate.
        $this->mock(PlaceServiceArea::class, fn ($m) => $m->shouldReceive('requireCovered'));
        $this->root = sys_get_temp_dir().'/a10-api-'.bin2hex(random_bytes(6));
        mkdir($this->root);
        $this->catalog = ['schema_version' => 1, 'format' => 'placelens-satellite-cells-v1', 'status' => 'verified_offline_runtime',
            'method_version' => 'placelens-s2-date-v1', 'mask_version' => 'scl456-dn-city-v1', 'legend_version' => 'ndvi-fixed-v2',
            'source_index' => ['sha256' => str_repeat('a', 64)], 'grid' => ['crs' => 'EPSG:32646', 'transform' => [10, 0, 494000, 0, -10, 6214000], 'width' => 128, 'height' => 128],
            'tile_side' => 256, 'record_bytes' => 8,
            'reason_codes' => ['valid', 'nodata', 'ambiguous_COG_DN1', 'saturated', 'cloud_shadow', 'cloud_or_cirrus', 'unclassified', 'SCL2_dark_or_shadow', 'snow', 'defective', 'numerical', 'unsupported_SCL', 'outside_target', 'outside_source_footprints'], 'releases' => []];
        foreach (['2024-05-07', '2026-06-06'] as $date) {
            mkdir($this->root.'/cells/'.$date, 0777, true);
            $raw = str_repeat(pack('gCCCC', 0, 0, 1, 1, 1), 128 * 128);
            file_put_contents($this->root.'/cells/'.$date.'/0-0.bin', $raw);
            $scene = ['product_uri' => 'synthetic.SAFE', 'tile' => '46VDH', 'platform' => 'sentinel-2a', 'baseline' => '05.10',
                'datatake' => 'synthetic', 'acquired_at_catalog' => $date.'T00:00:00Z', 'acquired_at_granule' => $date.'T00:00:00Z'];
            $this->catalog['releases'][] = ['date' => $date, 'release_id' => 'fixture-'.$date, 'manifest_sha256' => str_repeat('b', 64),
                'scenes' => [['scene_id' => 'synthetic-left'] + $scene, ['scene_id' => 'synthetic-right'] + $scene],
                'source_footprints' => array_fill(0, 2, ['type' => 'Polygon', 'coordinates' => [[[493000, 6212000], [496000, 6212000], [496000, 6215000], [493000, 6212000]]]]),
                'warnings' => $date === '2024-05-07' ? [['code' => 'EARLY_SPRING_SNOW', 'message' => 'Synthetic snow warning']] : [], 'limitations' => ['Synthetic'],
                'tiles' => ['0-0' => ['path' => 'cells/'.$date.'/0-0.bin', 'bytes' => strlen($raw), 'sha256' => hash('sha256', $raw)]]];
        }
        $this->pin();
        $this->mock(AnalysisArea::class, fn ($m) => $m->shouldReceive('forPoint')->andReturn([
            'analysis_area' => ['type' => 'Polygon', 'coordinates' => [[[92.89, 55.99], [92.91, 55.99], [92.91, 56.01], [92.89, 56.01], [92.89, 55.99]]]],
            'analysis_bounds' => [92.89, 55.99, 92.91, 56.01],
        ]));
        $this->app->instance(SatelliteProvider::class, new class extends SatelliteProvider
        {
            protected function read(array $point, int $radius): array
            {
                $reader = new SatelliteCatalogReader(config('satellite.runtime'), config('satellite.sha256'));
                $result = $reader->forProjectedPoint(494640, 6213360, $radius, $point['ndvi_pair'] ?? null);
                if (isset($result['ndvi_pair'])) {
                    unset($result['ndvi_pair']['extent']);
                    $result['ndvi_pair']['coordinates'] = [[92.89, 56.01], [92.91, 56.01], [92.91, 55.99], [92.89, 55.99]];
                }

                return $result;
            }
        });
    }

    public function test_rejected_candidate_preserves_active_catalog_circle_and_tiles(): void
    {
        $date = '2024-05-07';
        $candidate = $this->root.'/candidate';
        $index = ['grid' => $this->catalog['grid'], 'releases' => []];
        $annotations = [];
        foreach ($this->catalog['releases'] as $release) {
            $index['releases'][] = ['date' => $release['date'], 'manifest_sha256' => $release['manifest_sha256'],
                'scene_ids' => array_column($release['scenes'], 'scene_id')];
            $annotations['releases'][$release['release_id']] = ['manifest_sha256' => $release['manifest_sha256'], 'warnings' => $release['warnings']];
            $file = $release['tiles']['0-0']['path'];
            mkdir(dirname($candidate.'/'.$file), 0777, true);
            copy($this->root.'/'.$file, $candidate.'/'.$file);
        }
        $catalog = $this->catalog;
        foreach (['source-index' => $index, 'annotations' => $annotations] as $name => $data) {
            $path = $candidate.'/'.$name.'.json';
            file_put_contents($path, json_encode($data, JSON_THROW_ON_ERROR));
            $catalog[str_replace('-', '_', $name)] = ['sha256' => hash_file('sha256', $path)];
        }
        file_put_contents($candidate.'/catalog.json', json_encode($catalog, JSON_THROW_ON_ERROR));
        $hash = hash_file('sha256', $candidate.'/catalog.json');
        $this->assertNotSame(config('satellite.sha256'), $hash);
        $active = $this->root.'/active-images';
        $activePin = $this->writeDelivery($active, config('satellite.sha256'));
        config(['satellite.delivery' => $active, 'satellite.delivery_sha256' => $activePin]);
        $before = $this->requestDate($date)->assertOk()->assertJsonPath('blocks.satellite.data.delivery_status', 'READY')
            ->json('blocks.satellite.data.selected');
        $key = $date.'/ndvi/13/6209/2550.png';
        $url = '/api/v1/satellite/'.$activePin.'/'.$key;
        $png = $this->get($url)->assertOk()->getContent();

        $images = $candidate.'/images';
        $pin = $this->writeDelivery($images, $hash);
        $args = ['--runtime' => $candidate, '--sha256' => $hash, '--delivery' => $images, '--delivery-sha256' => $pin];
        $this->artisan('satellite:verify', $args)->assertSuccessful();
        $catalog['releases'][0]['scenes'][0]['acquired_at_catalog'] = '2024-02-31T12:00:00Z';
        file_put_contents($candidate.'/catalog.json', json_encode($catalog, JSON_THROW_ON_ERROR));
        $this->artisan('satellite:verify', ['--sha256' => hash_file('sha256', $candidate.'/catalog.json')] + $args)
            ->expectsOutput('Invalid scene time')->assertFailed();
        $catalog['releases'][0]['scenes'][0]['acquired_at_catalog'] = $date.'T00:00:00Z';
        file_put_contents($candidate.'/catalog.json', json_encode($catalog, JSON_THROW_ON_ERROR));
        file_put_contents($images.'/'.$key, str_repeat('X', strlen($png)));
        $this->artisan('satellite:verify', $args)->expectsOutput('DELIVERY_UNTRUSTED')->assertFailed();

        // A producer can also pin an already truncated PNG. Hash matching alone cannot detect that.
        $delivery = json_decode(file_get_contents($images.'/catalog.json'), true, flags: JSON_THROW_ON_ERROR);
        $truncated = substr($png, 0, -12);
        file_put_contents($images.'/'.$key, $truncated);
        $delivery['tiles'][substr($key, 0, -4)] = ['bytes' => strlen($truncated), 'sha256' => hash('sha256', $truncated)];
        file_put_contents($images.'/catalog.json', json_encode($delivery, JSON_THROW_ON_ERROR));
        $this->artisan('satellite:verify', ['--delivery-sha256' => hash_file('sha256', $images.'/catalog.json')] + $args)
            ->expectsOutput('DELIVERY_PNG')->assertFailed();

        $this->assertSame($before, $this->requestDate($date)->assertOk()->json('blocks.satellite.data.selected'));
        $this->assertSame($png, $this->get($url)->assertOk()->getContent());
        $this->get('/api/v1/satellite/'.$pin.'/'.$key)->assertNotFound();
    }

    private function writeDelivery(string $root, string $readerPin): string
    {
        $chunk = static fn (string $type, string $data) => pack('N', strlen($data)).$type.$data.pack('N', crc32($type.$data));
        $png = "\x89PNG\r\n\x1a\n".$chunk('IHDR', pack('NNCCCCC', 256, 256, 8, 6, 0, 0, 0))
            .$chunk('IDAT', gzcompress(str_repeat("\0", 256 * 1025))).$chunk('IEND', '');
        $catalog = ['schema_version' => 1, 'reader_sha256' => $readerPin, 'legend_version' => 'ndvi-fixed-v2',
            'legend' => config('satellite.legend'), 'bounds' => [92.89999, 55.99999, 92.90001, 56.00001]];
        foreach ($this->catalog['releases'] as $release) {
            $date = $release['date'];
            $catalog['releases'][$date] = ['manifest_sha256' => $release['manifest_sha256']];
            foreach (['true-color', 'ndvi'] as $layer) {
                foreach (['10/776/318', '11/1552/637', '12/3104/1275', '13/6209/2550'] as $xyz) {
                    $key = "$date/$layer/$xyz";
                    mkdir(dirname($root.'/'.$key), 0777, true);
                    file_put_contents($root.'/'.$key.'.png', $png);
                    $catalog['tiles'][$key] = ['bytes' => strlen($png), 'sha256' => hash('sha256', $png)];
                }
            }
        }
        file_put_contents($root.'/catalog.json', json_encode($catalog, JSON_THROW_ON_ERROR));

        return hash_file('sha256', $root.'/catalog.json');
    }

    private function pin(): void
    {
        file_put_contents($this->root.'/catalog.json', json_encode($this->catalog));
        config(['satellite.runtime' => $this->root, 'satellite.sha256' => hash_file('sha256', $this->root.'/catalog.json'), 'satellite.delivery' => null]);
    }

    protected function tearDown(): void
    {
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($this->root, \FilesystemIterator::SKIP_DOTS), \RecursiveIteratorIterator::CHILD_FIRST);
        foreach ($it as $p) {
            $p->isDir() ? rmdir($p->getPathname()) : unlink($p->getPathname());
        }
        rmdir($this->root);
        parent::tearDown();
    }

    private function requestDate(?string $date = null)
    {
        return $this->postJson('/api/v1/place-analysis', ['place' => ['kind' => 'point', 'lon' => 92.9, 'lat' => 56], 'radius_m' => 1000] + ($date === null ? [] : ['date' => $date]));
    }

    public function test_pair_requires_distinct_dates_numbers_and_an_isolated_satellite_request(): void
    {
        $body = ['place' => ['kind' => 'point', 'lon' => 92.9, 'lat' => 56], 'date' => '2024-05-07',
            'blocks' => ['satellite'], 'ndvi_pair' => ['date_b' => '2026-06-06', 'epsilon' => 0.1,
                'threshold' => 0.4, 'catalog_sha256' => config('satellite.sha256')]];
        foreach ([['date_b' => $body['date']], ['epsilon' => -1], ['threshold' => '0.4'], ['threshold' => 2], ['extra' => 1]] as $invalid) {
            $this->postJson('/api/v1/place-analysis', ['ndvi_pair' => $invalid + $body['ndvi_pair']] + $body)->assertStatus(422);
        }
        $this->postJson('/api/v1/place-analysis', ['blocks' => ['satellite', 'air']] + $body)->assertStatus(422);
        $this->postJson('/api/v1/place-analysis', $body)->assertOk()->assertJsonPath('blocks.satellite.status', 'READY')
            ->assertJsonPath('blocks.satellite.data.ndvi_pair.date_a', $body['date'])
            ->assertJsonPath('blocks.satellite.data.ndvi_pair.changes.groups.0.fraction', 1)
            ->assertJsonPath('blocks.satellite.data.ndvi_pair.zones.groups.1.area_m2', 0);
    }

    public function test_scene_checks_the_current_circle_and_manifest_without_reusing_old_coverage(): void
    {
        $reader = new SatelliteCatalogReader(config('satellite.runtime'), config('satellite.sha256'));
        $result = $reader->forProjectedPoint(494640, 6213360, 500);
        $area = array_column($result['releases'], null, 'date');
        $catalog = new SceneCatalog($result);
        $this->assertSame('AVAILABLE', $catalog->status);
        $this->assertSame($result['available_dates'], array_column($catalog->availableScenes($area), 'metadata'));
        $date = '2024-05-07';
        $scene = $catalog->find($date, $area);
        $this->assertNotNull($scene);
        $this->assertTrue($scene->isUsableFor($area));
        $this->assertArrayNotHasKey('coverage', $scene->metadata);
        $this->assertNull($catalog->find('2020-01-01', $area));

        $outside = $area;
        $outside[$date]['coverage']['prepared_pixels'] = 0;
        $this->assertFalse($scene->isUsableFor($outside));
        $this->assertCount(1, $catalog->availableScenes($outside));
        $different = $area;
        $different[$date]['manifest_sha256'] = hash('sha256', 'other release');
        $this->assertNull($catalog->find($date, $different));
        $this->assertFalse($scene->isUsableFor($different));
        $this->assertTrue($scene->isUsableFor($area));

        $empty = new SceneCatalog(['status' => 'READY', 'available_dates' => [], 'releases' => []]);
        $offline = new SceneCatalog(['status' => 'UNAVAILABLE', 'reason' => 'SATELLITE_CATALOG_UNTRUSTED']);
        $this->assertSame('NO_SCENES', $empty->status);
        $this->assertSame('SOURCE_UNAVAILABLE', $offline->status);
        $this->assertSame('SATELLITE_CATALOG_UNTRUSTED', $offline->reason);
        $this->assertSame([], $offline->availableScenes($area));
    }

    public function test_catalog_selection_warning_null_and_independent_blocks(): void
    {
        $r = $this->requestDate('2024-05-07')->assertOk()->assertJsonPath('blocks.satellite.status', 'READY')
            ->assertJsonCount(2, 'blocks.satellite.data.available_dates')->assertJsonCount(2, 'blocks.satellite.data.selected.scenes')
            ->assertJsonPath('blocks.satellite.data.selected.warnings.0.code', 'EARLY_SPRING_SNOW')
            ->assertJsonPath('blocks.satellite.data.selected.mean_ndvi', 0)->assertJsonPath('blocks.satellite.data.selected.layers', null)
            ->assertJsonPath('blocks.satellite.data.delivery_status', 'UNAVAILABLE')->assertJsonPath('blocks.satellite.coverage', null)
            ->assertJsonPath('blocks.poi.status', 'UNAVAILABLE')->assertJsonPath('blocks.air.status', 'UNAVAILABLE')
            ->assertDontSee($this->root)->assertDontSee('cells/')->assertDontSee('read_bytes');
        $coverage = $r->json('blocks.satellite.data.selected.coverage');
        $this->assertCount(5, $coverage['ndvi_band_pixels']);
        $this->assertSame($coverage['usable_pixels'], array_sum($coverage['ndvi_band_pixels']));
        $this->assertLessThan(256 * 1024, strlen($r->getContent()));
        $this->requestDate()->assertJsonPath('blocks.satellite.data.selected.reason', 'DATE_NOT_SELECTED')
            ->assertJsonPath('blocks.satellite.data.recommended.date', '2026-06-06')
            ->assertJsonPath('blocks.satellite.data.recommended.layers', null);
        $this->requestDate('2020-01-01')->assertJsonPath('blocks.satellite.data.selected.reason', 'DATE_NOT_IN_CATALOG');
        $this->requestDate('2026-02-30')->assertUnprocessable()->assertDontSee('2026-02-30');
    }

    public function test_corrupt_release_unknown_date_and_runtime_refusal(): void
    {
        file_put_contents($this->root.'/cells/2024-05-07/0-0.bin', 'corrupt');
        $this->requestDate('2024-05-07')->assertOk()->assertJsonPath('blocks.satellite.status', 'READY')
            ->assertJsonCount(1, 'blocks.satellite.data.available_dates')->assertJsonPath('blocks.satellite.data.selected.reason', 'SATELLITE_RELEASE_UNTRUSTED')
            ->assertJsonPath('blocks.satellite.data.selected.coverage', null)->assertJsonPath('blocks.satellite.data.selected.mean_ndvi', null)
            ->assertJsonPath('blocks.poi.status', 'UNAVAILABLE')->assertJsonPath('blocks.air.status', 'UNAVAILABLE');
        file_put_contents($this->root.'/catalog.json', 'corrupt');
        $this->requestDate()->assertJsonPath('blocks.satellite.code', 'SATELLITE_CATALOG_UNTRUSTED')->assertJsonPath('blocks.satellite.data', null);
        config(['satellite.runtime' => null]);
        $this->requestDate()->assertJsonPath('blocks.satellite.code', 'SATELLITE_NOT_CONFIGURED');
        config(['satellite.runtime' => $this->root.'/missing']);
        $this->requestDate()->assertJsonPath('blocks.satellite.status', 'ERROR')->assertDontSee($this->root);
    }

    public function test_satellite_failure_preserves_ready_poi_and_safe_air(): void
    {
        config(['app.debug' => true]);
        $this->mock(RetailPoiProvider::class, fn ($m) => $m->shouldReceive('fetch')->once()->andReturn(['status' => 'READY', 'data' => ['synthetic' => true]]));
        config(['satellite.runtime' => $this->root.'/missing']);
        $this->requestDate('2024-05-07')->assertOk()->assertJsonPath('blocks.poi.status', 'READY')
            ->assertJsonPath('blocks.satellite.status', 'ERROR')->assertJsonPath('blocks.satellite.code', 'SATELLITE_READ_FAILED')
            ->assertJsonPath('blocks.satellite.data', null)->assertJsonPath('blocks.air.status', 'UNAVAILABLE')->assertDontSee($this->root);
    }

    public function test_catalog_and_public_response_have_finite_size_limits(): void
    {
        $this->catalog['releases'][0]['limitations'] = [str_repeat('x', 270000)];
        $this->pin();
        $r = $this->requestDate('2024-05-07')->assertOk()->assertJsonPath('blocks.satellite.status', 'ERROR')
            ->assertJsonPath('blocks.satellite.data', null);
        $this->assertLessThan(4096, strlen(json_encode($r->json('blocks.satellite'))));
        file_put_contents($this->root.'/catalog.json', str_repeat('x', 2 * 1024 * 1024 + 1));
        config(['satellite.sha256' => hash_file('sha256', $this->root.'/catalog.json')]);
        $this->requestDate()->assertJsonPath('blocks.satellite.code', 'SATELLITE_CATALOG_UNTRUSTED')
            ->assertJsonPath('blocks.satellite.data', null);
    }

    public function test_native_ndvi_band_counts_include_lower_edges_and_the_maximum(): void
    {
        $raw = '';
        foreach ([-1, -0.01, 0, 0.2, 0.4, 0.6, 0.8, 1] as $value) {
            $raw .= str_repeat(pack('gCCCC', $value, 0, 1, 1, 1), 2048);
        }
        file_put_contents($this->root.'/cells/2024-05-07/0-0.bin', $raw);
        $this->catalog['releases'][0]['tiles']['0-0']['sha256'] = hash('sha256', $raw);
        $this->pin();
        $this->requestDate('2024-05-07')->assertOk()
            ->assertJsonPath('blocks.satellite.data.selected.coverage.ndvi_band_pixels', [4096, 2048, 2048, 2048, 6144]);
    }

    public function test_unusable_date_is_not_a_zero_or_a_catalog_failure(): void
    {
        $raw = str_repeat(pack('gCCCC', -9999, 5, 1, 1, 1), 128 * 128);
        file_put_contents($this->root.'/cells/2024-05-07/0-0.bin', $raw);
        $this->catalog['releases'][0]['tiles']['0-0']['sha256'] = hash('sha256', $raw);
        $this->pin();
        $date = '2024-05-07';
        $withoutDelivery = $this->requestDate($date)->assertOk()->assertJsonPath('blocks.satellite.status', 'READY')
            ->assertJsonPath('blocks.satellite.data.selected.status', 'UNAVAILABLE')->assertJsonPath('blocks.satellite.data.selected.reason', 'NO_USABLE_NDVI')
            ->assertJsonPath('blocks.satellite.data.selected.mean_ndvi', null)->assertJsonPath('blocks.satellite.data.selected.mean_ndvi_reason', 'NO_USABLE_NDVI')
            ->assertJsonPath('blocks.satellite.data.selected.coverage.usable_pixels', 0)
            ->assertJsonPath('blocks.satellite.data.selected.coverage.ndvi_band_pixels', [0, 0, 0, 0, 0])
            ->assertJsonPath('blocks.satellite.data.delivery_status', 'UNAVAILABLE')->assertJsonPath('blocks.satellite.data.selected.layers', null);

        $delivery = ['schema_version' => 1, 'reader_sha256' => config('satellite.sha256'), 'legend_version' => 'ndvi-fixed-v2',
            'legend' => config('satellite.legend'), 'bounds' => [92.8, 55.9, 93.0, 56.1],
            'releases' => array_column($this->catalog['releases'], null, 'date')];
        $path = $this->root.'/delivery';
        mkdir($path);
        file_put_contents($path.'/catalog.json', json_encode($delivery));
        $pin = hash_file('sha256', $path.'/catalog.json');
        config(['satellite.delivery' => $path, 'satellite.delivery_sha256' => $pin]);
        $catalog = $this->requestDate()->assertOk()->assertJsonPath('date', null)
            ->assertJsonPath('blocks.satellite.data.selected.reason', 'DATE_NOT_SELECTED')
            ->assertJsonPath('blocks.satellite.data.recommended.date', '2026-06-06');
        $withDelivery = $this->requestDate($date)->assertOk()->assertJsonPath('blocks.satellite.data.delivery_status', 'READY')
            ->assertJsonPath('blocks.satellite.data.selected.reason', 'NO_USABLE_NDVI')
            ->assertJsonPath('blocks.satellite.data.selected.mean_ndvi', null);
        foreach (['true-color', 'ndvi'] as $layer) {
            $withDelivery->assertJsonPath("blocks.satellite.data.selected.layers.$layer.tiles.0", "/api/v1/satellite/$pin/$date/$layer/{z}/{x}/{y}.png");
        }
        $ready = $this->requestDate('2026-06-06')->assertOk()
            ->assertJsonMissingPath('blocks.satellite.data.recommended')
            ->assertJsonPath('blocks.satellite.data.selected.status', 'READY')
            ->assertJsonPath('blocks.satellite.data.selected.mean_ndvi', 0);
        $catalog->assertJsonPath('blocks.satellite.data.recommended.layers', $ready->json('blocks.satellite.data.selected.layers'));
        config(['satellite.runtime' => $this->root.'/missing']);
        $error = $this->requestDate($date)->assertOk()->assertJsonPath('blocks.satellite.code', 'SATELLITE_READ_FAILED');

        if ($file = getenv('SATELLITE_API_FIXTURES_FILE')) {
            $stream = fopen($file, 'x');
            fwrite($stream, json_encode([
                'unusable' => $withDelivery->getContent(), 'withoutDelivery' => $withoutDelivery->getContent(),
                'catalog' => $catalog->getContent(), 'ready' => $ready->getContent(), 'readError' => $error->getContent(),
            ], JSON_THROW_ON_ERROR));
            fclose($stream);
        }
    }
}
