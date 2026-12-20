<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/** Create + update share one shape: the form always sends the whole plan. */
class SaveMonthlyPlanRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        $user = $this->user();

        return [
            // A client from the list (must be the user's own) …
            'client_id' => [
                'nullable',
                'integer',
                function ($attribute, $value, $fail) use ($user) {
                    if (! $user->clients()->where('id', $value)->exists()) {
                        $fail('Invalid client.');
                    }
                },
            ],
            // … or a name typed by hand.
            'client_name' => 'required_without:client_id|nullable|string|max:255',
            'amount' => 'required|numeric|min:0|max:999999',
            'services' => 'nullable|string|max:5000',
            'invoiced' => 'required|boolean',
        ];
    }
}
