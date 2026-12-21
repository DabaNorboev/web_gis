<?php

namespace Tests\Feature;

use App\Console\Commands\FetchOsm;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class FetchOsmTest extends TestCase
{
    public function test_unexpected_checksum_filename_stops_before_downloading(): void
    {
        Http::preventStrayRequests();
        Http::fake([FetchOsm::URL.'.md5' => Http::response(str_repeat('a', 32).'  other.osm.pbf')]);

        $this->artisan('osm:fetch')->expectsOutputToContain('Unexpected OSM checksum')->assertFailed();
        Http::assertSentCount(1);
    }

    public function test_invalid_transfer_is_not_published(): void
    {
        Http::preventStrayRequests();
        Http::fake([
            FetchOsm::URL.'.md5' => Http::response(md5('complete').'  krasnoyarsk_krai.osm.pbf'),
            FetchOsm::URL => Http::response('incomplete'),
        ]);

        $this->artisan('osm:fetch')->expectsOutputToContain('failed checksum verification')->assertFailed();
        Http::assertSentCount(2);
        $this->assertFileDoesNotExist(base_path('data/osm/'.hash('sha256', 'incomplete').'.osm.pbf'));
    }
}
