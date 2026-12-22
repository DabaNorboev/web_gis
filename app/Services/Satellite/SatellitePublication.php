<?php

namespace App\Services\Satellite;

use App\Services\Publication\PublicationFailure;
use App\Services\Publication\SourceReleases;
use Illuminate\Support\Facades\DB;

final class SatellitePublication
{
    public function __construct(private SatelliteDelivery $delivery) {}

    public function publish(string $hash, string $pin, ?string $from): void
    {
        $expected = SourceReleases::version('satellite');
        $root = SatelliteDelivery::releaseDirectory($pin);
        if ($from !== null) {
            if (file_exists($root) || is_link($root)) {
                throw new PublicationFailure('Version already placed.');
            }
            $candidate = $this->verify($from, $hash, $pin);
            $directory = dirname($root);
            if (! is_dir($directory) && ! mkdir($directory, 0755, true) && ! is_dir($directory)) {
                throw new PublicationFailure('Cannot create release directory.');
            }
            if (realpath($directory) !== $directory) {
                throw new PublicationFailure('Invalid release directory.');
            }
            $staging = $directory.'/.incoming-'.bin2hex(random_bytes(12));
            $this->place($from, $staging, $candidate);
            $metadata = $this->verify($staging, $hash, $pin);
            if (! rename($staging, $root)) {
                throw new PublicationFailure('Cannot place release.');
            }
        } else {
            // Revalidate an existing version before rollback or retry after SQL failure.
            $metadata = $this->verify($root, $hash, $pin);
        }

        $tiles = json_decode($metadata['delivery'], true, 64, JSON_THROW_ON_ERROR)['tiles'];
        SourceReleases::publish('satellite', $expected, $pin, $metadata, function () use ($tiles, $pin) {
            foreach (array_chunk($tiles, 500, true) as $chunk) {
                $rows = [];
                foreach ($chunk as $key => $tile) {
                    $rows[] = ['version' => $pin, 'tile' => $key, 'bytes' => $tile['bytes'], 'sha256' => $tile['sha256']];
                }
                DB::table('satellite_tile_index')->upsert($rows, ['version', 'tile'], ['bytes', 'sha256']);
            }
        });
    }

    private function verify(string $root, string $hash, string $pin): array
    {
        foreach ([$root, $root.'/runtime', $root.'/delivery'] as $path) {
            if (realpath($path) !== $path) {
                throw new PublicationFailure('Invalid package path.');
            }
        }
        try {
            $catalog = (new SatelliteCatalogReader($root.'/runtime', $hash))->verifyPackage();
        } catch (\Throwable $error) {
            throw new PublicationFailure('Invalid runtime.', previous: $error);
        }
        try {
            $this->delivery->verifyPackage($root.'/delivery', $pin, $hash, $catalog);
        } catch (\Throwable $error) {
            throw new PublicationFailure('Invalid delivery.', previous: $error);
        }
        $metadata = ['reader_sha256' => $hash];
        foreach (['runtime' => $hash, 'delivery' => $pin] as $name => $digest) {
            $body = file_get_contents($root.'/'.$name.'/catalog.json', false, null, 0, 2097153);
            if (! is_string($body) || strlen($body) > 2097152 || ! hash_equals($digest, hash('sha256', $body))) {
                throw new PublicationFailure('Changed catalog.');
            }
            $metadata[$name] = $body;
        }

        return $metadata;
    }

    private function place(string $from, string $staging, array $metadata): void
    {
        if (! mkdir($staging, 0755)) {
            throw new PublicationFailure('Cannot stage release.');
        }
        $paths = ['runtime/catalog.json', 'runtime/source-index.json', 'runtime/annotations.json', 'delivery/catalog.json'];
        foreach (json_decode($metadata['runtime'], true, 64, JSON_THROW_ON_ERROR)['releases'] as $scene) {
            foreach ($scene['tiles'] as $tile) {
                $paths[] = 'runtime/'.$tile['path'];
            }
        }
        foreach (json_decode($metadata['delivery'], true, 64, JSON_THROW_ON_ERROR)['tiles'] as $key => $tile) {
            $paths[] = 'delivery/'.$key.'.png';
        }
        foreach (array_unique($paths) as $path) {
            $source = $from.'/'.$path;
            $target = $staging.'/'.$path;
            if (realpath($source) !== $source || ! is_file($source)
                || (! is_dir(dirname($target)) && ! mkdir(dirname($target), 0755, true))
                || ! copy($source, $target)) {
                throw new PublicationFailure('Cannot copy release file.');
            }
        }
    }
}
