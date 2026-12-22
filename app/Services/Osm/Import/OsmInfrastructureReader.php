<?php

namespace App\Services\Osm\Import;

use RuntimeException;

final class OsmInfrastructureReader extends OsmGroceryReader
{
    public const METHOD = 'osm-infrastructure-v1-source-geometry';

    public function __construct(OsmSnapshotReader $snapshot, OsmAddressGeometry $geometry, private string $category)
    {
        parent::__construct($snapshot, $geometry);
        if (! isset(config('placelens.infrastructure')[$category])) {
            throw new RuntimeException('Unknown infrastructure category.');
        }
    }

    public function dataset(): string
    {
        return $this->category;
    }

    public function rules(): array
    {
        return config('placelens.infrastructure')[$this->category];
    }

    protected function lifecycleFlags(string $key): array
    {
        return [$key, ...array_map(fn ($tag) => $key.':'.$tag, array_keys($this->rules()))];
    }

    protected function excluded(array $tags): bool
    {
        if ($this->category !== 'mfc') {
            return false;
        }
        // Public services include unrelated offices. Require the MFC identity as well.
        $rules = $this->rules();

        return ($tags['office'] ?? null) !== 'government'
            || ! in_array($tags['government'] ?? null, $rules['government'], true)
            || ! self::matches($tags, ['brand' => $rules['brand'], 'name' => $rules['name']]);
    }

    public function rows(array $document): array
    {
        $rows = parent::rows($document);
        foreach ($rows as &$row) {
            $tags = (array) $row['raw_data']['tags'];
            if ($this->category === 'mfc') {
                $row['raw_data']['subtype'] = 'public_service';
                $row['name'] ??= $tags['brand'] ?? 'МФЦ';

                continue;
            }
            $types = [];
            foreach ($this->rules() as $key => $allowed) {
                if (in_array($tags[$key] ?? null, $allowed, true)) {
                    $value = $tags[$key];
                    $types[$value === 'doctor' ? 'doctors' : $value] = true;
                }
            }
            $conflict = $this->category === 'medical' && isset($tags['healthcare'])
                && ! in_array($tags['healthcare'], $this->rules()['healthcare'], true);
            $row['raw_data']['subtype'] = ! $conflict && count($types) === 1 ? array_key_first($types) : 'conflict';
        }

        return $rows;
    }
}
