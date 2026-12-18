<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class PlaceComparisonRequest extends FormRequest
{
    public function validationData(): array
    {
        $body = $this->json()->all();

        return array_diff_key($body, ['a' => true, 'b' => true]) ? [] : $body;
    }

    public function rules(): array
    {
        return [
            'a' => ['required', 'array:lon,lat,radius_m'],
            'b' => ['required', 'array:lon,lat,radius_m'],
            '*.lon' => ['required', 'numeric:strict', 'between:-180,180'],
            '*.lat' => ['required', 'numeric:strict', 'between:-90,90'],
            '*.radius_m' => ['required', 'integer:strict', 'between:200,1000'],
        ];
    }
}
