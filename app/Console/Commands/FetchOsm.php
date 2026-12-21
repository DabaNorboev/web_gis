<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Throwable;

class FetchOsm extends Command
{
    public const URL = 'https://download.openstreetmap.fr/extracts/russia/siberian_federal_district/krasnoyarsk_krai.osm.pbf';

    protected $signature = 'osm:fetch';

    protected $description = 'Download and verify the Krasnoyarsk regional OSM extract, print its SHA-256';

    public function handle(): int
    {
        $root = base_path('data/osm');
        try {
            $http = Http::withoutRedirecting()->connectTimeout(20);
            $md5 = $http->timeout(30)->get(self::URL.'.md5');
            if (! $md5->ok() || ! preg_match('/^([a-f0-9]{32})\s+\*?krasnoyarsk_krai\.osm\.pbf\s*$/D', $md5->body(), $matches)) {
                throw new RuntimeException('Unexpected OSM checksum response.');
            }
            if (! is_dir($root) && ! mkdir($root, 0755, true) && ! is_dir($root)) {
                throw new RuntimeException('Cannot create data/osm.');
            }
            $temp = $root.'/'.bin2hex(random_bytes(12)).'.part';
            $response = $http->timeout(600)->withOptions([
                'sink' => $temp,
                'progress' => static function ($total, $received) {
                    if (max($total, $received) > 512 * 1024 * 1024) {
                        throw new RuntimeException('Regional extract exceeds 512 MiB.');
                    }
                },
            ])->get(self::URL);
            if (! $response->ok() || ! filesize($temp) || hash_file('md5', $temp) !== $matches[1]) {
                throw new RuntimeException('OSM transfer failed checksum verification.');
            }
            $digest = hash_file('sha256', $temp);
            $target = $root.'/'.$digest.'.osm.pbf';
            if (! is_file($target) && ! link($temp, $target)) {
                throw new RuntimeException('Cannot publish OSM extract.');
            }
            if (hash_file('sha256', $target) !== $digest) {
                throw new RuntimeException('Stored PBF checksum mismatch.');
            }
            $this->line($digest);

            return self::SUCCESS;
        } catch (Throwable $error) {
            $this->error($error->getMessage());

            return self::FAILURE;
        } finally {
            if (isset($temp) && is_file($temp)) {
                unlink($temp);
            }
        }
    }
}
