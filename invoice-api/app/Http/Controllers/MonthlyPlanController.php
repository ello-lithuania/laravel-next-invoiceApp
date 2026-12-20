<?php

namespace App\Http\Controllers;

use App\Http\Requests\SaveMonthlyPlanRequest;
use App\Support\Audit;
use Carbon\Carbon;
use Illuminate\Http\Request;

class MonthlyPlanController extends Controller
{
    /**
     * All plans, each with the invoices issued for it in the given month
     * (?month=YYYY-MM, default: current month) — that's the "already invoiced
     * this month?" mark on the plans page.
     */
    public function index(Request $request)
    {
        $validated = $request->validate([
            'month' => ['nullable', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/'],
        ]);

        $month = isset($validated['month'])
            ? Carbon::createFromFormat('Y-m-d', $validated['month'].'-01')
            : now();
        $start = $month->copy()->startOfMonth()->toDateString();
        $end = $month->copy()->endOfMonth()->toDateString();

        $plans = $request->user()->monthlyPlans()
            ->with([
                'client:id,name',
                'invoices' => fn ($q) => $q
                    ->select('id', 'monthly_plan_id', 'series', 'number', 'status', 'invoice_date', 'total')
                    ->whereBetween('invoice_date', [$start, $end])
                    ->orderByDesc('invoice_date'),
            ])
            ->get()
            ->sortBy(fn ($plan) => mb_strtolower($plan->client?->name ?? $plan->client_name))
            ->values();

        return response()->json($plans);
    }

    public function store(SaveMonthlyPlanRequest $request)
    {
        $plan = $request->user()->monthlyPlans()->create($this->attributes($request));

        Audit::log('plan.created', [
            'subject' => $plan,
            'description' => "Created monthly plan for {$plan->client_name}",
            'meta' => ['amount' => $plan->amount, 'client_id' => $plan->client_id],
        ]);

        return response()->json($plan->load('client:id,name')->setRelation('invoices', collect()), 201);
    }

    public function update(SaveMonthlyPlanRequest $request, $id)
    {
        $plan = $request->user()->monthlyPlans()->findOrFail($id);
        $plan->update($this->attributes($request));

        Audit::log('plan.updated', [
            'subject' => $plan,
            'description' => "Updated monthly plan for {$plan->client_name}",
            'meta' => ['amount' => $plan->amount, 'client_id' => $plan->client_id],
        ]);

        return response()->json($plan->load('client:id,name'));
    }

    public function destroy(Request $request, $id)
    {
        $plan = $request->user()->monthlyPlans()->findOrFail($id);
        $planId = $plan->id;
        $name = $plan->client_name;
        $plan->delete();

        Audit::log('plan.deleted', [
            'subject_type' => $plan->getMorphClass(),
            'subject_id' => $planId,
            'description' => "Deleted monthly plan for {$name}",
        ]);

        return response()->json(['message' => 'Deleted']);
    }

    /**
     * client_name always holds the display name: the listed client's current
     * name, or the hand-typed one. Kept so a plan stays readable if its client
     * is later deleted (client_id then goes null).
     */
    private function attributes(SaveMonthlyPlanRequest $request): array
    {
        $data = $request->validated();
        $clientId = $data['client_id'] ?? null;

        return [
            'client_id' => $clientId,
            'client_name' => $clientId
                ? $request->user()->clients()->whereKey($clientId)->value('name')
                : trim($data['client_name']),
            'amount' => $data['amount'],
            'services' => isset($data['services']) ? trim($data['services']) : null,
            'invoiced' => $data['invoiced'],
        ];
    }
}
