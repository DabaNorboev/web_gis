<?php

namespace App\Services\Satellite;

/** A pinned scene can be evaluated against different circles without rereading tiles. */
final readonly class SatelliteScene
{
    public string $capturedOn;
    public array $metadata;

    public function __construct(array $release)
    {
        $this->capturedOn = $release['date'];
        $this->metadata = self::metadataFrom($release);
    }

    public static function metadataFrom(array $release): array
    {
        return array_intersect_key($release, array_flip([
            'date', 'release_id', 'manifest_sha256', 'scenes', 'warnings', 'limitations',
        ]));
    }

    /** @param array<string, array> $area Circle results indexed by acquisition date. */
    public function resultFor(array $area): ?array
    {
        $row = $area[$this->capturedOn] ?? null;

        return ($row['manifest_sha256'] ?? null) === $this->metadata['manifest_sha256'] ? $row : null;
    }

    public function isUsableFor(array $area): bool
    {
        // Prepared pixels can still yield an image when all NDVI samples are masked.
        return ($this->resultFor($area)['coverage']['prepared_pixels'] ?? 0) > 0;
    }
}
