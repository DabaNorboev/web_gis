<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Exceptions\HttpResponseException;

class BuildingMapRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'scope' => 'required|in:circle,viewport',
        ] + ($this->input('scope') === 'circle' ? [
            'lon' => 'required|numeric:strict|between:-180,180',
            'lat' => 'required|numeric:strict|between:-85,85',
            'radius_m' => 'required|integer:strict|between:200,1000',
        ] : [
            'corners' => ['sometimes', 'array', 'list', 'size:4'],
            'corners.*' => ['array', 'list', 'size:2'],
            'corners.*.0' => ['required', 'numeric:strict', 'between:-180,180'],
            'corners.*.1' => ['required', 'numeric:strict', 'between:-85,85'],
            'west' => 'required|numeric:strict|between:-180,180',
            'east' => 'required|numeric:strict|between:-180,180|gt:west',
            'south' => 'required|numeric:strict|between:-85,85',
            'north' => 'required|numeric:strict|between:-85,85|gt:south',
        ]);
    }

    protected function failedValidation(Validator $validator): never
    {
        $this->reject();
    }

    protected function passedValidation(): void
    {
        $area = $this->validated();
        $raw = json_decode($this->getContent());
        if (array_diff_key((array) $raw, $area)) {
            $this->reject();
        }
        if ($area['scope'] === 'circle') {
            return;
        }
        if (isset($area['corners'])) {
            if (! is_array($raw->corners)) {
                $this->reject();
            }
            foreach ($area['corners'] as $index => [$lon, $lat]) {
                if (! is_array($raw->corners[$index]) || $lon < $area['west'] || $lon > $area['east']
                    || $lat < $area['south'] || $lat > $area['north']) {
                    $this->reject();
                }
            }
        }
        if ($area['east'] - $area['west'] > .8 || $area['north'] - $area['south'] > .5) {
            $this->reject('BUILDINGS_VIEWPORT_TOO_WIDE');
        }
    }

    private function reject(string $code = 'BUILDINGS_INVALID_SCOPE'): never
    {
        throw new HttpResponseException(response()->json(['code' => $code], 422)
            ->header('Cache-Control', 'no-store')->header('Referrer-Policy', 'no-referrer'));
    }
}
