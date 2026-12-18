<?php

namespace App\Services\Analysis;

use App\Services\Gis\DatasetCoverage;

final class InfrastructurePoiProvider extends OsmPoiProvider
{
    protected const COMPLETENESS_REASON = 'Полнота OSM и фактическая доступность услуг не подтверждены.';

    protected const POSSIBLE_DUPLICATE_NOTE = 'Возможное повторное представление объекта в OSM.';

    public function __construct(DatasetCoverage $coverage, private string $category)
    {
        parent::__construct($coverage);
    }

    public function analyze(array $point, int $radius): PoiCategoryResult
    {
        return $this->snapshot($point, $radius, $this->category, 'osm_infrastructure');
    }
}
