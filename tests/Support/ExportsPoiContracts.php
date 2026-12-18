<?php

namespace Tests\Support;

trait ExportsPoiContracts
{
    private function exportPoiContract(string $category): void
    {
        foreach ([200, 1000] as $radius) {
            $request = ['place' => ['kind' => 'point', 'lon' => 93, 'lat' => 56], 'radius_m' => $radius, 'blocks' => ['poi']];
            $response = $this->postJson('/api/v1/place-analysis', $request)->assertOk()
                ->assertJsonPath('blocks.poi.status', 'READY')
                ->assertJsonPath("blocks.poi.availability_by_category.$category.status", 'READY')->json();
            if ($root = getenv('POI_CONTRACT_DIR')) {
                $directory = $category === 'official_stop' ? 'stops' : $category;
                $file = fopen("$root/$directory/test-api-$radius.json", 'xb');
                try {
                    $json = json_encode(['environment' => 'web_gis_test_rolled_back', 'synthetic' => true,
                        'request' => $request, 'response' => $response], JSON_THROW_ON_ERROR);
                    $this->assertSame(strlen($json), fwrite($file, $json));
                } finally {
                    fclose($file);
                }
            }
        }
    }
}
