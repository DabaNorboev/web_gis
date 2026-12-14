<?php

namespace App\Services\Analysis;

use RuntimeException;

final class PlaceAreaException extends RuntimeException
{
    public function __construct(public readonly string $reason)
    {
        parent::__construct($reason);
    }
}
