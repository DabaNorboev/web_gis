<?php

namespace Tests\Support;

trait SatellitePackageFixture
{
    private function prepareCells(): void
    {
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
    }

    private function writeRuntime(string $candidate): array
    {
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

        return $catalog;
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
}
