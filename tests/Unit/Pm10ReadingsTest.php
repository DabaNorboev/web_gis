<?php

namespace Tests\Unit;

use App\Services\Air\Pm10Readings;
use PHPUnit\Framework\TestCase;

final class Pm10ReadingsTest extends TestCase
{
    private const PRIMARY = [
        ['observed_at_raw' => '00', 'row_present' => true],
        ['observed_at_raw' => '01', 'row_present' => true],
        ['observed_at_raw' => '02', 'row_present' => false],
    ];

    private const ZERO = ['site' => 7, 'time' => '00', 'pm10' => 0];

    private const MISSING = ['site' => 7, 'time' => '01'];

    private function align(array $rows): ?array
    {
        $json = json_encode(['status' => ['code' => 1], 'data' => $rows], JSON_THROW_ON_ERROR);

        return Pm10Readings::aligned($json, '7', self::PRIMARY);
    }

    public function test_zero_and_missing_hours_keep_the_primary_order(): void
    {
        $this->assertSame(['00' => 0.0, '01' => null, '02' => null], $this->align([
            self::MISSING, self::ZERO, self::ZERO, ['site' => 8, 'time' => '02', 'pm10' => 11],
        ]));
    }

    public function test_conflicts_and_misaligned_hours_suppress_the_secondary_series(): void
    {
        foreach ([['time' => '00', 'pm10' => 4], ['time' => '02'], ['time' => '03'], ['time' => '01', 'pm10' => -1]] as $extra) {
            $this->assertNull($this->align([self::ZERO, self::MISSING, ['site' => 7] + $extra]));
        }
        $this->assertNull($this->align([self::ZERO]));
        $this->assertNull(Pm10Readings::aligned('{', '7', self::PRIMARY));
    }
}
