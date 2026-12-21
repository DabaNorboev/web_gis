<?php

namespace App\Services\Satellite;

use Illuminate\Support\Facades\DB;
use RuntimeException;

final class SatelliteDelivery
{
    public function __construct(private readonly ?array $published = null) {}

    public static function releaseDirectory(string $version): string
    {
        $root = config('satellite.releases');
        if (! is_string($root) || ! str_starts_with($root, '/') || ! preg_match('/^[a-f0-9]{64}$/D', $version)) {
            throw new RuntimeException('DELIVERY_UNAVAILABLE');
        }

        return rtrim($root, '/').'/'.$version;
    }

    public function catalog(?string $root = null, ?string $pin = null, ?string $readerPin = null): array
    {
        if ($this->published !== null) {
            $raw = $this->published['delivery'];
            if (! hash_equals($this->published['version'], hash('sha256', $raw))) {
                throw new RuntimeException('DELIVERY_UNTRUSTED');
            }

            return $this->validateCatalog($raw, $this->published['reader_sha256']);
        }
        $root ??= config('satellite.delivery');
        $pin ??= config('satellite.delivery_sha256');
        $readerPin ??= config('satellite.sha256');
        if (! is_string($root) || ! is_string($pin) || ! preg_match('/^[a-f0-9]{64}$/D', $pin)) {
            throw new RuntimeException('DELIVERY_UNAVAILABLE');
        }
        $raw = $this->read($root, 'catalog.json', 2 * 1024 * 1024, $pin);

        return $this->validateCatalog($raw, $readerPin);
    }

    private function validateCatalog(string $raw, ?string $readerPin): array
    {
        $c = json_decode($raw, true);
        if (! is_array($c) || ($c['schema_version'] ?? null) !== 1 || ($c['reader_sha256'] ?? null) !== $readerPin || ($c['legend_version'] ?? null) !== 'ndvi-fixed-v2' || ($c['legend'] ?? null) !== config('satellite.legend')) {
            throw new RuntimeException('DELIVERY_UNTRUSTED');
        }

        return $c;
    }

    public function sources(array $c, array $release): ?array
    {
        if (($c['releases'][$release['date']]['manifest_sha256'] ?? null) !== $release['manifest_sha256']) {
            return null;
        }
        $sources = [];
        foreach (['true-color', 'ndvi'] as $layer) {
            $sources[$layer] = ['type' => 'raster', 'tiles' => ['/api/v1/satellite/'.($this->published['version'] ?? config('satellite.delivery_sha256')).'/'.$release['date'].'/'.$layer.'/{z}/{x}/{y}.png'],
                'bounds' => $c['bounds'], 'tileSize' => 256, 'minzoom' => 10, 'maxzoom' => 13, 'scheme' => 'xyz', 'attribution' => 'Copernicus Sentinel-2 L2A'];
        }

        return $sources;
    }

    public function tile(string $pin, string $date, string $layer, string $z, string $x, string $y): string
    {
        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/D', $date) || ! in_array($layer, ['true-color', 'ndvi'], true)) {
            throw new RuntimeException('TILE_UNAVAILABLE');
        }
        foreach ([$z, $x, $y] as $part) {
            if (! preg_match('/^(0|[1-9][0-9]{0,4})$/D', $part)) {
                throw new RuntimeException('TILE_UNAVAILABLE');
            }
        }
        if ((int) $z < 10 || (int) $z > 13 || (int) $x >= 2 ** (int) $z || (int) $y >= 2 ** (int) $z) {
            throw new RuntimeException('TILE_UNAVAILABLE');
        }
        $key = "$date/$layer/$z/$x/$y";
        if (config('placelens.postgres_publications')) {
            $root = self::releaseDirectory($pin).'/delivery';
            $tile = DB::table('satellite_tile_index')->where(['version' => $pin, 'tile' => $key])->first(['bytes', 'sha256']);

            return $this->readTile($root, (array) $tile, $key);
        }
        if ($pin !== config('satellite.delivery_sha256')) {
            throw new RuntimeException('TILE_UNAVAILABLE');
        }

        return $this->readTile(config('satellite.delivery'), $this->catalog()['tiles'][$key] ?? [], $key);
    }

    public function verifyPackage(string $root, string $pin, string $readerPin, array $runtime): int
    {
        $c = $this->catalog($root, $pin, $readerPin);
        $releases = array_column($runtime['releases'], 'manifest_sha256', 'date');
        if (count($c['releases']) !== count($releases)) {
            throw new RuntimeException('DELIVERY_RELEASES');
        }
        foreach ($releases as $date => $hash) {
            if (($c['releases'][$date]['manifest_sha256'] ?? null) !== $hash) {
                throw new RuntimeException('DELIVERY_MANIFEST');
            }
        }
        if (! is_array($c['bounds'] ?? null) || ! array_is_list($c['bounds']) || count($c['bounds']) !== 4
            || count(array_filter($c['bounds'], static fn ($value) => is_int($value) || is_float($value) && is_finite($value))) !== 4) {
            throw new RuntimeException('DELIVERY_BOUNDS');
        }
        [$west, $south, $east, $north] = $c['bounds'];
        if (! ($west >= -180 && $east <= 180 && $west < $east && $south > -85.051129 && $north < 85.051129 && $south < $north)) {
            throw new RuntimeException('DELIVERY_BOUNDS');
        }
        $coverage = [];
        foreach ($c['tiles'] as $key => $tile) {
            if (! preg_match('~^(\d{4}-\d{2}-\d{2})/(true-color|ndvi)/(1[0-3])/(0|[1-9]\d{0,3})/(0|[1-9]\d{0,3})$~D', $key, $parts)
                || ! isset($releases[$parts[1]]) || $parts[4] >= 2 ** $parts[3] || $parts[5] >= 2 ** $parts[3]) {
                throw new RuntimeException('DELIVERY_TILE_KEY');
            }
            $raw = $this->readTile($root, $tile, $key);
            if (substr($raw, 12, 14) !== 'IHDR'.pack('NNCC', 256, 256, 8, 6)
                || ! str_ends_with($raw, "\x00\x00\x00\x00IEND\xae\x42\x60\x82")) {
                throw new RuntimeException('DELIVERY_PNG');
            }
            $coverage[$parts[1]][$parts[2]][$parts[3]][$parts[4].'-'.$parts[5]] = true;
        }
        foreach ($releases as $date => $hash) {
            foreach (range(10, 13) as $zoom) {
                $image = $coverage[$date]['true-color'][$zoom] ?? [];
                // XYZ coverage must fill the entire declared rectangle, even if both layers lost the same tile.
                $x = static fn ($lon) => (int) floor(($lon + 180) / 360 * 2 ** $zoom);
                $y = static fn ($lat) => (int) floor((1 - asinh(tan(deg2rad($lat))) / M_PI) * 2 ** ($zoom - 1));
                $expected = ($x($east) - $x($west) + 1) * ($y($south) - $y($north) + 1);
                if (count($image) !== $expected || $image != ($coverage[$date]['ndvi'][$zoom] ?? [])) {
                    throw new RuntimeException('DELIVERY_COVERAGE');
                }
                for ($col = $x($west); $col <= $x($east); $col++) {
                    for ($row = $y($north); $row <= $y($south); $row++) {
                        if (! isset($image[$col.'-'.$row])) {
                            throw new RuntimeException('DELIVERY_COVERAGE');
                        }
                    }
                }
            }
        }

        return count($c['tiles']);
    }

    private function readTile(string $root, array $tile, string $key): string
    {
        if (! $tile || $tile['bytes'] > 300000) {
            throw new RuntimeException('TILE_UNAVAILABLE');
        }
        $raw = $this->read($root, $key.'.png', $tile['bytes'], $tile['sha256']);
        if (strlen($raw) !== $tile['bytes'] || substr($raw, 0, 8) !== "\x89PNG\r\n\x1a\n") {
            throw new RuntimeException('TILE_UNTRUSTED');
        }

        return $raw;
    }

    private function read(string $directory, string $relative, int $limit, string $hash): string
    {
        $root = realpath($directory);
        $path = $root === false ? false : realpath($root.'/'.$relative);
        if ($path === false || ! str_starts_with($path, $root.DIRECTORY_SEPARATOR) || ! is_file($path) || filesize($path) > $limit) {
            throw new RuntimeException('DELIVERY_UNAVAILABLE');
        }
        $raw = @file_get_contents($path, false, null, 0, $limit + 1);
        if (! is_string($raw) || strlen($raw) > $limit || ! hash_equals($hash, hash('sha256', $raw))) {
            throw new RuntimeException('DELIVERY_UNTRUSTED');
        }

        return $raw;
    }
}
