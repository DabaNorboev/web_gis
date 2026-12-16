<?php

namespace Tests\Integration;

use Illuminate\Support\Facades\DB;
use Tests\PostgisTestCase;

class LocalSetupTest extends PostgisTestCase
{
    public function test_install_is_guarded_repeatable_and_keeps_independent_sources(): void
    {
        $this->artisan('migrate', ['--force' => true])->assertSuccessful();
        $directory = sys_get_temp_dir().'/placelens-'.bin2hex(random_bytes(6));
        mkdir($directory, 0700);
        $file = $directory.'/addresses.json';
        file_put_contents($file, json_encode(['elements' => [
            ['type' => 'node', 'id' => 1, 'lon' => 92.85, 'lat' => 56.01,
                'tags' => ['addr:housenumber' => '1', 'addr:street' => 'Fixture']],
        ]], JSON_THROW_ON_ERROR));
        config(['placelens.inputs' => $directory]);
        DB::beginTransaction();
        try {
            DB::table('dataset_imports')->update(['is_active' => false]);
            $this->artisan('placelens:setup', ['--database' => 'wrong'])->assertFailed();
            $this->artisan('placelens:setup', ['--database' => 'web_gis_test', '--only' => ['addresses', 'unknown']])->assertFailed();
            $active = DB::table('dataset_imports')->where('is_active', true);
            $this->assertSame(0, $active->count());
            $options = ['--database' => 'web_gis_test', '--only' => ['buildings', 'addresses']];
            $this->artisan('placelens:setup', $options)->assertFailed();
            $this->assertSame('addresses', $active->value('dataset_key'));
            $id = $active->value('id');
            $this->artisan('placelens:setup', ['--database' => 'web_gis_test', '--only' => ['addresses']])->assertSuccessful();
            $this->assertSame([$id], $active->pluck('id')->all());
            $this->artisan('placelens:status')->assertFailed();
        } finally {
            DB::rollBack();
            unlink($file);
            rmdir($directory);
        }
    }
}
