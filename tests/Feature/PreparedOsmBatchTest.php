<?php

namespace Tests\Feature;

use App\Services\Osm\Import\PreparedOsmBatch;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

class PreparedOsmBatchTest extends TestCase
{
    public static function variants(): array
    {
        return [
            'complete batch' => [null],
            'changed city boundary' => ['boundary'],
            'different regional input' => ['pbf'],
            'mixed dates' => ['date'],
            'changed contents' => ['checksum'],
        ];
    }

    #[DataProvider('variants')]
    public function test_batch_is_verified_before_activation(?string $fault): void
    {
        $disk = Storage::fake('osm-batch');
        $disk->put('city', 'boundary');
        $disk->put('region.osm.pbf', 'region');
        $digest = hash('sha256', 'region');
        foreach (['grocery', 'pharmacy', 'park'] as $name) {
            $error = $name === 'park' ? $fault : null;
            $directory = $name === 'park' ? 'region/parks' : "region/$name";
            $version = $error === 'date' ? '2026-12-20T00:00:00Z' : '2026-12-21T00:00:00Z';
            $input = [
                'boundary_sha256' => hash('sha256', $error === 'boundary' ? 'other' : 'boundary'),
                'pbf_sha256' => $error === 'pbf' ? hash('sha256', 'other') : $digest,
            ];
            $json = json_encode(['preparation' => $input, 'osm3s' => ['timestamp_osm_base' => $version]]);
            $disk->put("$directory/$name.json", $json.($error === 'checksum' ? ' ' : ''));
            $disk->put("$directory/manifest.json", json_encode([
                'source_url' => 'fixture', 'file' => "$name.json", 'sha256' => hash('sha256', $json),
                'preparation' => $input, 'osm_base_timestamp' => $version,
            ]));
        }
        if ($fault !== null) {
            $this->expectException(RuntimeException::class);
            $this->expectExceptionMessage('Invalid park input');
        }
        $files = (new PreparedOsmBatch)->verify($disk->path('region'), $digest, $disk->path('city'), 'fixture');
        $this->assertSame(['grocery', 'pharmacy', 'park'], array_keys($files));
    }
}
