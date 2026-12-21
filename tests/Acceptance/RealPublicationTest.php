<?php

namespace Tests\Acceptance;

use App\Services\Air\AirDailyHistory;
use App\Services\Air\AirProvider;
use App\Services\Air\AirSnapshotFiles;
use Illuminate\Support\Facades\DB;
use Tests\PostgisTestCase;

/** Explicit two-date and sixteen-station acceptance, only on the disposable PR8 stand. */
final class RealPublicationTest extends PostgisTestCase
{
    public function test_real_sources_match_after_publication(): void
    {
        // The two HTTP passes run on either side of the offline publication.
        $this->freezeTime();
        DB::beginTransaction();
        try {
            DB::statement('CREATE SCHEMA real_publication');
            DB::statement('SET LOCAL search_path TO real_publication,public');
            (require database_path('migrations/2026_12_21_000001_create_source_publications.php'))->up();
            $hash = getenv('REAL_RUNTIME_SHA256');
            $pin = getenv('REAL_DELIVERY_SHA256');
            $air = getenv('REAL_AIR_SHA256');
            config([
                'satellite.runtime' => '/inputs/runtime', 'satellite.sha256' => $hash,
                'satellite.delivery' => '/inputs/delivery', 'satellite.delivery_sha256' => $pin,
                'satellite.releases' => '/releases', 'air.root' => '/inputs/air',
            ]);
            $snapshot = app(AirSnapshotFiles::class)->read(null, true);
            $this->assertSame($air, $snapshot['snapshot_version']);
            $ids = array_column($snapshot['stations'], 'station_id');
            $this->assertCount(16, array_unique($ids));
            $before = $this->responses($ids, $air);

            config(['placelens.postgres_publications' => true]);
            $this->artisan('satellite:publish', [
                '--from' => '/inputs', '--sha256' => $hash, '--delivery-sha256' => $pin,
            ])->assertSuccessful();
            $this->artisan('air:publish', ['--sha256' => $air])->assertSuccessful();
            $this->assertSame(16, DB::table('air_station_archives')->count());
            $tiles = json_decode(file_get_contents('/inputs/delivery/catalog.json'), true, flags: JSON_THROW_ON_ERROR)['tiles'];
            $this->assertSame(count($tiles), DB::table('satellite_tile_index')->count());
            config(['satellite.runtime' => null, 'satellite.delivery' => null, 'air.root' => null]);
            $this->assertEquals($before, $this->responses($ids, $air));
            $layers = collect($tiles)->groupBy(fn ($tile, $key) => dirname($key, 3), true);
            $this->assertCount(4, $layers);
            foreach ($layers as $group) {
                $key = $group->keys()->first();
                $png = $this->get("/api/v1/satellite/$pin/$key.png")->assertOk()->getContent();
                $this->assertSame($tiles[$key]['sha256'], hash('sha256', $png));
            }
        } finally {
            DB::rollBack();
        }
    }

    private function responses(array $ids, string $pin): array
    {
        $result = [];
        foreach (['2024-08-15', '2025-06-23'] as $date) {
            $blocks = $this->postJson('/api/v1/place-analysis', [
                'place' => ['kind' => 'point', 'lon' => 92.855136533542, 'lat' => 56.011162843471],
                'blocks' => ['satellite', 'air'], 'radius_m' => 500, 'date' => $date,
            ])->assertOk()->assertJsonPath('blocks.satellite.status', 'READY')
                ->assertJsonPath('blocks.air.status', 'READY')->json('blocks');
            $scene = $blocks['satellite']['data']['selected'];
            $this->assertGreaterThan(0, $scene['coverage']['usable_pixels']);
            $this->assertIsNumeric($scene['mean_ndvi']);
            $result[$date] = $blocks;
        }
        $provider = app(AirProvider::class);
        $archive = app(AirDailyHistory::class);
        foreach ($ids as $id) {
            $week = $provider->history($pin, (string) $id);
            $days = $provider->archiveHistory($pin, (string) $id, $archive, false);
            $hours = $provider->archiveHistory($pin, (string) $id, $archive, true);
            $this->assertCount(168, $week['rows']);
            $this->assertCount(30, $days['days']);
            $this->assertCount(720, $hours['rows']);
            $result[$id] = hash('sha256', json_encode([$week, $days, $hours], JSON_THROW_ON_ERROR));
        }

        return $result;
    }
}
