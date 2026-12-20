<?php

namespace App\Services\Satellite;

/** The catalog owns scene metadata, never the geometry or pixels of a user's circle. */
final readonly class SceneCatalog
{
    /** @var array<string, SatelliteScene> */
    private array $scenes;
    public string $status;
    public ?string $reason;

    public function __construct(array $result)
    {
        $this->reason = $result['reason'] ?? null;
        $this->status = $result['status'] !== 'READY' ? 'SOURCE_UNAVAILABLE'
            : ($result['available_dates'] ? 'AVAILABLE' : 'NO_SCENES');
        $scenes = [];
        if ($this->status !== 'SOURCE_UNAVAILABLE') {
            foreach ($result['releases'] as $release) {
                $scene = new SatelliteScene($release);
                $scenes[$scene->capturedOn] = $scene;
            }
        }
        $this->scenes = $scenes;
    }

    /** @param array<string, array> $area Circle results indexed by acquisition date. */
    public function find(string $date, array $area): ?SatelliteScene
    {
        $scene = $this->scenes[$date] ?? null;

        return $scene?->resultFor($area) !== null ? $scene : null;
    }

    /** @return list<SatelliteScene> */
    public function availableScenes(array $area): array
    {
        return array_values(array_filter($this->scenes, static fn (SatelliteScene $scene): bool =>
            ($area[$scene->capturedOn]['status'] ?? null) === 'READY' && $scene->isUsableFor($area)
        ));
    }
}
