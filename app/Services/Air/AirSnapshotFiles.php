<?php

namespace App\Services\Air;

use JsonException;
use RuntimeException;

final class AirSnapshotFiles
{
    private const A11_INPUT = '653e4e965868012260a6f2ca35f2cf7bae14fdab4f460b80005188b8d864ea82';

    private const OPERATOR_CATALOG = 'af9dbf67d2065b408d4fcc9c496a5b1b59acbf9eab28e4bfde09fe000a187451';

    // Hold the publication lock through the last verified read, never through analysis.
    // A changed version returns only its pin so callers can distinguish it from an outage.
    public function read(?string $version, bool $includePm10): ?array
    {
        $root = config('air.root');
        if (! is_string($root) || ! str_starts_with($root, '/')) {
            return null;
        }
        $lock = @fopen($root.'/.publish.lock', 'rb');
        if ($lock === false) {
            return null;
        }

        try {
            $deadline = hrtime(true) + 50_000_000; // 50 ms for the publisher to swap active.json.
            while (! flock($lock, LOCK_SH | LOCK_NB, $wouldBlock)) {
                if (! $wouldBlock || hrtime(true) >= $deadline) {
                    return null;
                }
                usleep(2_000);
            }
            $active = json_decode($this->file($root.'/active.json', 4096), true, 64, JSON_THROW_ON_ERROR);
            $pin = $active['snapshot_version'] ?? '';
            $lastSuccess = $active['last_success_at'] ?? null;
            $lastObserved = $active['last_observed_at_raw'] ?? null;
            if (! is_array($active) || ! is_string($pin) || ! preg_match('/\A[a-f0-9]{64}\z/', $pin)
                || ! is_string($lastSuccess) || ! preg_match('/\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\z/', $lastSuccess)
                || ! array_key_exists('last_observed_at_raw', $active) || ($lastObserved !== null && ! is_string($lastObserved))) {
                return null;
            }
            $folder = $root.'/releases/'.$pin;
            if (is_link($folder)) {
                return null;
            }
            $body = $this->file($folder.'/manifest.json', 65536);
            if (! hash_equals($pin, hash('sha256', $body))) {
                return null;
            }
            $manifest = json_decode($body, true, 64, JSON_THROW_ON_ERROR);
            if (! is_array($manifest) || ($manifest['schema'] ?? null) !== 'placelens.air-snapshot.v1' || ($manifest['state'] ?? null) !== 'ready'
                || ! is_array($manifest['files'] ?? null) || ! is_array($manifest['window_raw'] ?? null)) {
                return null;
            }
            if ($version !== null && $version !== $pin) {
                return ['snapshot_version' => $pin];
            }
            $inventory = array_column($manifest['files'], null, 'path');
            $stationCatalog = $version === null ? $this->verifiedStationCatalog($folder, $manifest, $inventory) : null;
            $metadata = [];
            foreach (['stations.json' => 65536, 'coverage.json' => 65536, 'observations.jsonl' => 8 * 1024 * 1024] as $name => $limit) {
                $product = $this->file($folder.'/'.$name, $limit);
                $entry = $inventory[$name] ?? [];
                if (strlen($product) !== ($entry['bytes'] ?? null) || hash('sha256', $product) !== ($entry['sha256'] ?? null)) {
                    return null;
                }
                $metadata[$name] = $product;
            }
            $pm10Source = $includePm10 ? $this->pm10Source($folder, $inventory) : null;
            flock($lock, LOCK_UN);
            $observations = [];
            foreach (explode("\n", rtrim($metadata['observations.jsonl'], "\n")) as $line) {
                if ($line !== '') {
                    $observations[] = json_decode($line, true, 64, JSON_THROW_ON_ERROR);
                }
            }
            $coverage = json_decode($metadata['coverage.json'], true, 64, JSON_THROW_ON_ERROR);
            $times = array_filter(array_column($coverage, 'last_observed_at_raw'), 'is_string');
            if ($lastObserved !== ($times === [] ? null : max($times))) {
                return null;
            }

            return [
                'snapshot_version' => $pin,
                'last_success_at' => $lastSuccess,
                'last_observed_at_raw' => $lastObserved,
                'window_raw' => $manifest['window_raw'],
                'station_catalog' => $stationCatalog,
                'pm10_source' => $pm10Source,
                'stations' => json_decode($metadata['stations.json'], true, 64, JSON_THROW_ON_ERROR),
                'coverage' => $coverage,
                'observations' => $observations,
            ];
        } catch (JsonException|RuntimeException|\TypeError) {
            return null;
        } finally {
            fclose($lock);
        }
    }

    private function verifiedStationCatalog(string $folder, array $manifest, array $inventory): ?string
    {
        if (isset($inventory['input/raw/project.json'])) {
            $catalog = 'raw/project.json';
        } elseif (($manifest['input_manifest_sha256'] ?? null) === self::A11_INPUT) {
            $catalog = 'raw/air-project9-api.json';
        } else {
            return null;
        }
        $path = 'input/'.$catalog;
        if (($inventory[$path]['sha256'] ?? null) !== self::OPERATOR_CATALOG) {
            return null;
        }

        try {
            return hash('sha256', $this->file($folder.'/'.$path, 8192)) === self::OPERATOR_CATALOG ? $catalog : null;
        } catch (RuntimeException) {
            return null;
        }
    }

    private function pm10Source(string $folder, array $inventory): ?string
    {
        $name = 'input/raw/hourly.json';
        if (! isset($inventory[$name]) || is_link($folder.'/input') || is_link($folder.'/input/raw')) {
            return null;
        }

        try {
            $body = $this->file($folder.'/'.$name, 2 * 1024 * 1024);
            $entry = $inventory[$name];

            return strlen($body) === ($entry['bytes'] ?? null) && hash('sha256', $body) === ($entry['sha256'] ?? null)
                ? $body : null;
        } catch (RuntimeException) {
            return null;
        }
    }

    private function file(string $path, int $limit): string
    {
        if (! is_file($path) || is_link($path)) {
            throw new RuntimeException('Air snapshot file unavailable.');
        }
        $body = @file_get_contents($path, false, null, 0, $limit + 1);
        if ($body === false || strlen($body) > $limit) {
            throw new RuntimeException('Air snapshot file unavailable.');
        }

        return $body;
    }
}
