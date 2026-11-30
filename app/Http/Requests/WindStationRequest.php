<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class WindStationRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function validationData(): array
    {
        $data = $this->json()->all();
        abort_if(array_diff(array_keys($data), ['place', 'station', 'direction_from_deg']) !== [], 422);

        return $data;
    }

    public function rules(): array
    {
        $number = fn ($attribute, $value, $fail) => ((is_int($value) || is_float($value)) && is_finite((float) $value)) ?: $fail('Invalid number.');

        return [
            'place' => ['required', 'array:lon,lat'],
            'place.lon' => ['bail', 'required', $number, 'numeric', 'between:-180,180'],
            'place.lat' => ['bail', 'required', $number, 'numeric', 'between:-90,90'],
            'station' => ['required', 'array:lon,lat'],
            'station.lon' => ['bail', 'required', $number, 'numeric', 'between:-180,180'],
            'station.lat' => ['bail', 'required', $number, 'numeric', 'between:-90,90'],
            'direction_from_deg' => ['bail', 'required', $number, 'numeric', 'min:0', 'lt:360'],
        ];
    }
}
