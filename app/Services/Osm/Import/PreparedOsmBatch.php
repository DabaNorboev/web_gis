<?php

namespace App\Services\Osm\Import;

use App\Services\Local\ImportFile;
use RuntimeException;

final class PreparedOsmBatch
{
    private const FOLDERS = ['grocery' => 'grocery', 'pharmacy' => 'pharmacy', 'park' => 'parks'];

    /** @return array<string, array{file: string, checksum: string, version: string}> */
    public function verify(string $root, string $digest, string $boundary, string $source): array
    {
        if (! is_file($root.'.osm.pbf') || hash_file('sha256', $root.'.osm.pbf') !== $digest) {
            throw new RuntimeException('Missing or damaged regional PBF.');
        }

        $files = [];
        $batchVersion = null;
        $boundaryHash = hash('sha256', ImportFile::read($boundary));
        $reader = new OsmSnapshotReader;
        foreach (self::FOLDERS as $name => $folder) {
            $file = "$root/$folder/$name.json";
            $manifest = json_decode(ImportFile::read("$root/$folder/manifest.json"), true, flags: JSON_THROW_ON_ERROR);
            $contents = ImportFile::read($file);
            $snapshot = json_decode($contents, true, flags: JSON_THROW_ON_ERROR);
            $checksum = hash('sha256', $contents);
            $version = $reader->timestamp($snapshot['osm3s']['timestamp_osm_base'] ?? null);
            $input = $snapshot['preparation'] ?? [];
            $batchVersion ??= $version;
            if (($manifest['source_url'] ?? null) !== $source
                || ($manifest['file'] ?? null) !== $name.'.json'
                || ($manifest['sha256'] ?? null) !== $checksum
                || ($manifest['preparation']['pbf_sha256'] ?? null) !== $digest
                || ($manifest['preparation']['boundary_sha256'] ?? null) !== $boundaryHash
                || ($input['pbf_sha256'] ?? null) !== $digest
                || ($input['boundary_sha256'] ?? null) !== $boundaryHash
                || $version === null
                || ($manifest['osm_base_timestamp'] ?? null) !== $version
                || $batchVersion !== $version) {
                throw new RuntimeException("Invalid $name input or mixed OSM versions.");
            }
            $files[$name] = compact('file', 'checksum', 'version');
        }

        return $files;
    }
}
