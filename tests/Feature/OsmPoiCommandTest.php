<?php

namespace Tests\Feature;

use App\Services\Osm\Import\OsmGroceryImporter;
use App\Services\Osm\Import\OsmParkImporter;
use App\Services\Osm\Import\OsmPharmacyImporter;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

class OsmPoiCommandTest extends TestCase
{
    public static function commands(): array
    {
        return [
            ['osm:import-grocery', OsmGroceryImporter::class],
            ['osm:import-pharmacy', OsmPharmacyImporter::class],
            ['osm:import-parks', OsmParkImporter::class],
        ];
    }

    #[DataProvider('commands')]
    public function test_command_uses_its_own_importer_and_requires_a_boundary(string $command, string $class): void
    {
        $importer = $this->mock($class);
        $this->artisan($command, ['file' => 'input.json'])
            ->expectsOutput('Provide --boundary for the explicitly selected target environment.')
            ->assertFailed();

        $checksum = str_repeat('a', 64);
        $importer->shouldReceive('import')->once()->with('input.json', 'area.json', [
            'buffer_m' => '50', 'allow_large_drop' => true, 'expected_sha256' => $checksum,
        ])->andReturn(['name' => 'Тест']);
        $this->artisan($command, [
            'file' => 'input.json', '--boundary' => 'area.json', '--buffer-m' => '50',
            '--expected-sha256' => $checksum, '--allow-large-drop' => true,
        ])->expectsOutput('{"name":"Тест"}')->assertSuccessful();
    }

    public function test_default_options_and_import_failure(): void
    {
        $this->mock(OsmGroceryImporter::class)->shouldReceive('import')->once()
            ->with('input.json', 'area.json', ['buffer_m' => '0', 'allow_large_drop' => false])
            ->andThrow(new RuntimeException('Invalid snapshot'));
        $this->artisan('osm:import-grocery', ['file' => 'input.json', '--boundary' => 'area.json'])
            ->expectsOutput('Invalid snapshot')->assertFailed();
    }
}
