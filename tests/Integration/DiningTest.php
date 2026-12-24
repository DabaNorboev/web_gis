<?php

namespace Tests\Integration;

use App\Services\Dining\DiningImporter;
use App\Services\Dining\DiningProvider;
use Illuminate\Support\Facades\DB;
use Tests\PostgisTestCase;

class DiningTest extends PostgisTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->artisan('migrate', ['--force' => true])->assertSuccessful();
        DB::beginTransaction();
        DB::table('dataset_imports')->where('dataset_key', 'dining')->update(['is_active' => false]);
    }

    protected function tearDown(): void
    {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        parent::tearDown();
    }

    public function test_read_budgets_are_local_to_the_dining_transaction(): void
    {
        DB::rollBack();
        $settings = "SELECT current_setting('statement_timeout') AS statement, current_setting('lock_timeout') AS lock";
        $before = DB::selectOne($settings);
        $during = null;
        DB::listen(function ($query) use ($settings, &$during) {
            if (str_contains($query->sql, 'dataset_imports')) {
                $during = DB::selectOne($settings);
            }
        });
        app(DiningProvider::class)->analyze(['lon' => 92.85, 'lat' => 56.01], 500);
        $this->assertSame('2s', $during->statement);
        $this->assertSame('500ms', $during->lock);
        $this->assertEquals($before, DB::selectOne($settings));
    }

    public function test_radius_and_unknown_coverage(): void
    {
        $provider = app(DiningProvider::class);
        $point = ['lon' => 92.85, 'lat' => 56.01];
        $this->assertSame('UNAVAILABLE', $provider->analyze($point, 500)['status']);
        $id = DB::table('dataset_imports')->insertGetId([
            'source' => 'Cafe_QGIS', 'dataset_key' => 'dining', 'source_version' => 'test',
            'status' => 'succeeded', 'finished_at' => DB::raw('clock_timestamp()'), 'is_active' => true,
            'checksum_sha256' => hash('sha256', 'test'), 'configuration_sha256' => hash('sha256', 'config'),
            'configuration' => '{}',
        ]);
        DB::insert("INSERT INTO dining_places SELECT ?,n,'Кафе','кафе','русская',300,
            ST_Project(ST_Point(92.85,56.01,4326)::geography,n,0.12)::geometry
            FROM generate_series(499,501) n", [$id]);
        $data = $provider->analyze($point, 500)['data'];
        $this->assertSame([499, 500], array_column($data['places'], 'id'));
        $this->assertSame('UNKNOWN', $data['coverage']);
        $this->assertSame([], $provider->analyze($point, 200)['data']['places']);
    }

    public function test_local_release(): void
    {
        $dir = base_path('data/raw/dining');
        if (! is_file($dir.'/cafe.shp')) {
            $this->markTestSkipped('Local Cafe_QGIS release unavailable.');
        }
        $importer = app(DiningImporter::class);
        $this->assertSame(838, $importer->import($dir, true)['valid']);
        $result = $importer->import($dir, false);
        $this->assertSame('imported', $result['status']);
        $this->assertSame('skipped', $importer->import($dir, false)['status']);
        $this->assertSame(838, DB::table('dining_places')->where('dataset_import_id', $result['import_id'])->count());
        $this->postJson('/api/v1/place-analysis', [
            'place' => ['kind' => 'point', 'lon' => 92.85, 'lat' => 56.01], 'radius_m' => 500, 'blocks' => ['poi'],
        ])->assertOk()->assertJsonPath('blocks.poi.dining.status', 'READY')
            ->assertJsonPath('blocks.poi.dining.data.coverage', 'COVERED')
            ->assertJsonStructure(['blocks' => ['poi' => ['dining' => ['data' => ['places' => [['price', 'distance_m']]]]]]]);
    }
}
