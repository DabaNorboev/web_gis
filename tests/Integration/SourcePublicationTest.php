<?php

namespace Tests\Integration;

use App\Services\Analysis\PlaceServiceArea;
use App\Services\Publication\SourceReleases;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process as ArtisanProcess;
use Symfony\Component\Process\Process;
use Tests\PostgisTestCase;
use Tests\Support\SatellitePackageFixture;

final class SourcePublicationTest extends PostgisTestCase
{
    use SatellitePackageFixture;

    private string $root;

    private array $catalog;

    protected function setUp(): void
    {
        parent::setUp();
        DB::beginTransaction();
        $schema = 'publication_'.bin2hex(random_bytes(6));
        DB::statement('CREATE SCHEMA '.$schema);
        DB::statement('SET LOCAL search_path TO '.$schema.',public');
        (require database_path('migrations/2026_12_21_000001_create_source_publications.php'))->up();
        $this->root = sys_get_temp_dir().'/'.$schema;
        mkdir($this->root);
        config(['placelens.postgres_publications' => true, 'satellite.releases' => $this->root, 'air.root' => $this->root.'/air']);
        $this->mock(PlaceServiceArea::class, fn ($mock) => $mock->shouldReceive('requireCovered'));
    }

    protected function tearDown(): void
    {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        if (isset($this->root)) {
            File::deleteDirectory($this->root);
        }
        parent::tearDown();
    }

    private function satellite(string $label): array
    {
        $staging = $this->root.'/staging';
        $this->catalog['releases'][0]['limitations'] = [$label];
        $catalog = $this->writeRuntime($staging.'/runtime');
        $file = $staging.'/runtime/catalog.json';
        file_put_contents($file, json_encode($catalog, JSON_THROW_ON_ERROR));
        $hash = hash_file('sha256', $file);
        $pin = $this->writeDelivery($staging.'/delivery', $hash);
        $from = $this->root.'/input-'.$label;
        rename($staging, $from);

        return ['--sha256' => $hash, '--delivery-sha256' => $pin, '--from' => $from];
    }

    private function scene(string $pin): array
    {
        $point = DB::selectOne('SELECT ST_X(p) AS lon, ST_Y(p) AS lat FROM
            (SELECT ST_Transform(ST_SetSRID(ST_MakePoint(494640,6213360),32646),4326) AS p) t');
        $scene = $this->postJson('/api/v1/place-analysis', [
            'place' => ['kind' => 'point', 'lon' => (float) $point->lon, 'lat' => (float) $point->lat],
            'blocks' => ['satellite'], 'radius_m' => 200, 'date' => '2024-05-07',
        ])->assertOk()->assertJsonPath('blocks.satellite.status', 'READY')->json('blocks.satellite.data.selected');
        $this->assertGreaterThan(0, $scene['coverage']['usable_pixels']);
        $this->assertStringContainsString('/'.$pin.'/', $scene['layers']['ndvi']['tiles'][0]);

        return $scene;
    }

    public function test_satellite_publish_is_atomic_and_previous_tiles_remain_pinned(): void
    {
        config(['satellite.releases' => $this->root.'/new/releases']);
        $this->prepareCells();
        $first = $this->satellite('first');
        $pin = $first['--delivery-sha256'];
        $this->artisan('satellite:publish', $first)->assertSuccessful();
        $this->artisan('satellite:publish', $first)->expectsOutputToContain('SATELLITE_EXISTS')->assertFailed();
        unset($first['--from']);
        $scene = $this->scene($pin);
        $key = '/2024-05-07/ndvi/13/6209/2550.png';
        $old = '/api/v1/satellite/'.$pin.$key;
        $png = $this->get($old)->assertOk()->getContent();

        $broken = $this->satellite('broken');
        $bad = $broken['--delivery-sha256'];
        file_put_contents($broken['--from'].'/delivery'.$key, 'truncated');
        $this->artisan('satellite:publish', $broken)->expectsOutputToContain('SATELLITE_DELIVERY')->assertFailed();
        $this->get('/api/v1/satellite/'.$bad.$key)->assertNotFound();
        $this->assertSame($scene, $this->scene($pin));

        $second = $this->satellite('second');
        $next = $second['--delivery-sha256'];
        DB::statement("ALTER TABLE source_publications ADD CONSTRAINT refuse_switch CHECK (version <> '$next')");
        $this->artisan('satellite:publish', $second)->assertFailed();
        $this->assertDatabaseMissing('source_releases', ['version' => $next]);
        $this->assertDatabaseMissing('satellite_tile_index', ['version' => $next]);
        $this->get('/api/v1/satellite/'.$next.$key)->assertNotFound();
        $this->assertSame($pin, SourceReleases::version('satellite'));
        DB::statement('ALTER TABLE source_publications DROP CONSTRAINT refuse_switch');
        unset($second['--from']);
        $this->artisan('satellite:publish', $second)->assertSuccessful();
        // Catalogs must now be served from PostgreSQL, not the staging files.
        foreach (['delivery', 'runtime'] as $name) {
            $folder = config('satellite.releases').'/'.$next.'/'.$name;
            rename($folder.'/catalog.json', $folder.'/original.json');
        }
        $this->scene($next);
        $this->get('/api/v1/satellite/'.$next.$key)->assertOk();
        $this->assertSame($png, $this->get($old)->assertOk()->getContent());
        try {
            SourceReleases::publish('satellite', $pin, $bad, [], fn () => $this->fail('Stale writer was admitted'));
            $this->fail('Stale writer switched publication');
        } catch (\RuntimeException $error) {
            $this->assertSame('Concurrent publication.', $error->getMessage());
        }
        $this->assertSame($next, SourceReleases::version('satellite'));
        $this->artisan('satellite:publish', $first)->assertSuccessful();
        $this->assertSame($scene, $this->scene($pin));
    }

    public function test_air_publication_keeps_summary_history_and_gaps_without_local_inputs(): void
    {
        $root = config('air.root');
        (new Process(['python3', '-B', 'tests/air/test_refresh.py', 'publish-fixture', $root], base_path()))->mustRun();
        $pin = json_decode(file_get_contents($root.'/active.json'), true)['snapshot_version'];
        $args = ['--sha256' => $pin];
        $this->artisan('air:publish', ['--sha256' => str_repeat('0', 64)])->assertFailed();
        $this->assertNull(SourceReleases::version('air'));
        $this->getJson('/api/v1/air/snapshots/'.$pin.'/stations/1001/history')->assertServiceUnavailable();
        $this->artisan('air:publish', $args)->assertSuccessful();
        $this->artisan('air:publish', $args)->assertSuccessful();
        $this->assertSame(1, DB::table('source_releases')->count());
        $this->getJson('/api/v1/air/snapshots/'.$pin.'/hour?observed_at_raw=2026-08-09%2000%3A00%3A00')
            ->assertOk()->assertJsonPath('rows.0.value', 0);
        file_put_contents($root.'/releases/'.$pin.'/coverage.json', '[]');
        $this->artisan('air:publish', $args)->assertFailed();
        config(['air.root' => null]);
        $this->postJson('/api/v1/place-analysis', [
            'place' => ['kind' => 'point', 'lon' => 92.9, 'lat' => 56], 'blocks' => ['air'],
        ])->assertOk()->assertJsonPath('blocks.air.data.snapshot_version', $pin)
            ->assertJsonPath('blocks.air.data.stations.0.history.missing_hour_bins', 1);
        $url = '/api/v1/air/snapshots/'.$pin.'/stations/1001/history';
        $this->getJson($url)->assertOk()->assertJsonPath('rows.0.value', 0)->assertJsonPath('pm10_rows.0.value', 0)
            ->assertJsonPath('rows.1.value', null)->assertJsonPath('rows.2.row_present', false);
        $this->getJson($url.'?period=30d')->assertOk()->assertJsonCount(30, 'days');
        $this->getJson($url.'?period=30d-hourly')->assertOk()->assertJsonCount(720, 'rows');
        $this->getJson(str_replace($pin, str_repeat('a', 64), $url))->assertConflict();
    }

    public function test_scheduled_refresh_only_publishes_a_ready_candidate(): void
    {
        $root = config('air.root');
        (new Process(['python3', '-B', 'tests/air/test_refresh.py', 'publish-fixture', $root], base_path()))->mustRun();
        $pin = json_decode(file_get_contents($root.'/active.json'), true)['snapshot_version'];
        config(['air.stations' => '1001,1002', 'air.window_hours' => 4, 'air.retention_days' => 7]);
        // Stub external acquisition only. The offline preflight still executes.
        ArtisanProcess::fake(['*scripts/air/refresh.py*' => ArtisanProcess::sequence()->push('busy')->push('ready')]);
        $args = ['--end' => '2026-08-09 04:00:00'];
        $this->artisan('air:refresh', $args)->assertSuccessful();
        $this->assertNull(SourceReleases::version('air'));
        $this->artisan('air:refresh', $args)->assertSuccessful();
        $this->assertSame($pin, SourceReleases::version('air'));
    }

    public function test_air_switch_rejects_mismatched_history_and_preserves_the_satellite_pointer(): void
    {
        $this->prepareCells();
        $satellite = $this->satellite('separate');
        $this->artisan('satellite:publish', $satellite)->assertSuccessful();
        $root = config('air.root');
        $prepare = function (string $operation) use ($root) {
            (new Process(['python3', '-B', 'tests/air/test_refresh.py', $operation, $root], base_path()))->mustRun();

            return json_decode(file_get_contents($root.'/active.json'), true)['snapshot_version'];
        };
        $first = $prepare('publish-fixture');
        $this->artisan('air:publish', ['--sha256' => $first])->assertSuccessful();
        $next = $prepare('update-fixture');
        $this->assertNotSame($first, $next);
        $archive = new \PDO('sqlite:'.$root.'/hourly-history.sqlite3');
        $update = $archive->prepare('UPDATE archive_state SET snapshot_version = ?');
        $update->execute([$first]);
        $this->artisan('air:publish', ['--sha256' => $next])->expectsOutputToContain('AIR_ARCHIVE')->assertFailed();
        $this->assertSame($first, SourceReleases::version('air'));
        $update->execute([$next]);
        $this->artisan('air:publish', ['--sha256' => $next])->assertSuccessful();
        $this->getJson('/api/v1/air/snapshots/'.$first.'/stations/1001/history')->assertConflict();
        $this->getJson('/api/v1/air/snapshots/'.$next.'/stations/1001/history')->assertOk()->assertJsonPath('rows.0.value', 17);
        $args = ['--current' => $next, '--to' => $first];
        $this->artisan('air:rollback', ['--list' => true])->expectsOutputToContain('* '.$next)->expectsOutputToContain($first)->assertSuccessful();
        $this->artisan('air:rollback', ['--to' => $first])->assertExitCode(2);
        $this->artisan('air:rollback', ['--to' => str_repeat('0', 64)] + $args)->expectsOutputToContain('AIR_TARGET')->assertFailed();
        $this->artisan('air:rollback', ['--current' => $first] + $args)->expectsOutputToContain('VERSION_CHANGED')->assertFailed();
        $archiveRows = DB::table('air_station_archives')->where(['version' => $first, 'station_id' => '1001']);
        $days = $archiveRows->value('days');
        $archiveRows->update(['days' => '[]']);
        $this->artisan('air:rollback', $args)->expectsOutputToContain('AIR_ARCHIVE')->assertFailed();
        $this->assertSame($next, SourceReleases::version('air'));
        $invalid = json_decode($days, true);
        $invalid[0]['pm10']['hours'] = 25;
        $archiveRows->update(['days' => json_encode($invalid)]);
        $this->artisan('air:rollback', $args)->expectsOutputToContain('AIR_ARCHIVE')->assertFailed();
        $this->assertSame($next, SourceReleases::version('air'));
        $archiveRows->update(['days' => $days]);
        config(['air.root' => null]);
        $this->artisan('air:rollback', $args)->assertSuccessful();
        $this->assertSame($first, SourceReleases::version('air'));
        $this->getJson('/api/v1/air/snapshots/'.$next.'/stations/1001/history')->assertConflict();
        $this->getJson('/api/v1/air/snapshots/'.$first.'/stations/1001/history')->assertOk()->assertJsonPath('rows.0.value', 0);
        $this->scene($satellite['--delivery-sha256']);
    }
}
