<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\MonthlyPlan;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MonthlyPlanApiTest extends TestCase
{
    use RefreshDatabase;

    private function clientFor(User $user, string $name = 'Acme UAB'): Client
    {
        return $user->clients()->create(['name' => $name]);
    }

    public function test_guest_cannot_access_plans(): void
    {
        $this->getJson('/api/monthly-plans')->assertStatus(401);
        $this->postJson('/api/monthly-plans', [])->assertStatus(401);
    }

    public function test_user_can_create_plan_for_listed_client(): void
    {
        $user = User::factory()->create();
        $client = $this->clientFor($user);
        Sanctum::actingAs($user);

        $this->postJson('/api/monthly-plans', [
            'client_id' => $client->id,
            'client_name' => 'ignored',
            'amount' => 120,
            'services' => '4 posts, SEO check',
            'invoiced' => true,
        ])
            ->assertStatus(201)
            ->assertJsonPath('client_name', 'Acme UAB')
            ->assertJsonPath('client.name', 'Acme UAB')
            ->assertJsonPath('amount', '120.00')
            ->assertJsonPath('invoiced', true);
    }

    public function test_user_can_create_plan_with_hand_typed_client(): void
    {
        $user = User::factory()->create();
        Sanctum::actingAs($user);

        $this->postJson('/api/monthly-plans', [
            'client_name' => '  Petras  ',
            'amount' => 50,
            'invoiced' => false,
        ])
            ->assertStatus(201)
            ->assertJsonPath('client_id', null)
            ->assertJsonPath('client_name', 'Petras')
            ->assertJsonPath('invoiced', false);
    }

    public function test_plan_needs_a_client_and_valid_fields(): void
    {
        Sanctum::actingAs(User::factory()->create());

        $this->postJson('/api/monthly-plans', ['amount' => -1])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['client_name', 'amount', 'invoiced']);
    }

    public function test_cannot_use_another_users_client(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $foreign = $this->clientFor($other, 'Not mine');
        Sanctum::actingAs($user);

        $this->postJson('/api/monthly-plans', [
            'client_id' => $foreign->id,
            'amount' => 10,
            'invoiced' => true,
        ])->assertStatus(422)->assertJsonValidationErrors(['client_id']);
    }

    public function test_plans_are_scoped_to_the_user(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $otherPlan = $other->monthlyPlans()->create(['client_name' => 'X', 'amount' => 1, 'invoiced' => false]);
        $user->monthlyPlans()->create(['client_name' => 'Mine', 'amount' => 1, 'invoiced' => false]);
        Sanctum::actingAs($user);

        $this->getJson('/api/monthly-plans')->assertOk()->assertJsonCount(1)->assertJsonPath('0.client_name', 'Mine');
        $this->putJson("/api/monthly-plans/{$otherPlan->id}", ['client_name' => 'Y', 'amount' => 2, 'invoiced' => false])
            ->assertStatus(404);
        $this->deleteJson("/api/monthly-plans/{$otherPlan->id}")->assertStatus(404);
        $this->assertDatabaseHas('monthly_plans', ['id' => $otherPlan->id, 'client_name' => 'X']);
    }

    public function test_update_and_delete_plan(): void
    {
        $user = User::factory()->create();
        $plan = $user->monthlyPlans()->create(['client_name' => 'Old', 'amount' => 10, 'invoiced' => true]);
        Sanctum::actingAs($user);

        $this->putJson("/api/monthly-plans/{$plan->id}", [
            'client_name' => 'New',
            'amount' => 15.5,
            'services' => 'Hosting',
            'invoiced' => false,
        ])->assertOk()->assertJsonPath('client_name', 'New')->assertJsonPath('amount', '15.50');

        $this->deleteJson("/api/monthly-plans/{$plan->id}")->assertOk();
        $this->assertDatabaseMissing('monthly_plans', ['id' => $plan->id]);
    }

    public function test_invoice_created_from_plan_shows_up_for_its_month_only(): void
    {
        $user = User::factory()->create();
        $client = $this->clientFor($user);
        $plan = $user->monthlyPlans()->create([
            'client_id' => $client->id, 'client_name' => $client->name, 'amount' => 100, 'invoiced' => true,
        ]);
        Sanctum::actingAs($user);

        $this->postJson('/api/invoices', [
            'client_id' => $client->id,
            'monthly_plan_id' => $plan->id,
            'invoice_date' => '2026-12-05',
            'due_date' => '2027-01-05',
            'items' => [['description' => 'Plan', 'unit' => 'mėn.', 'quantity' => 1, 'price' => 100]],
        ])->assertStatus(201)->assertJsonPath('monthly_plan_id', $plan->id);

        $this->getJson('/api/monthly-plans?month=2026-12')->assertOk()->assertJsonCount(1, '0.invoices');
        $this->getJson('/api/monthly-plans?month=2026-11')->assertOk()->assertJsonCount(0, '0.invoices');
        $this->getJson('/api/monthly-plans?month=2026-13')->assertStatus(422);
    }

    public function test_invoice_cannot_link_another_users_plan(): void
    {
        $user = User::factory()->create();
        $client = $this->clientFor($user);
        $foreignPlan = MonthlyPlan::make(['client_name' => 'X', 'amount' => 1, 'invoiced' => true]);
        User::factory()->create()->monthlyPlans()->save($foreignPlan);
        Sanctum::actingAs($user);

        $this->postJson('/api/invoices', [
            'client_id' => $client->id,
            'monthly_plan_id' => $foreignPlan->id,
            'invoice_date' => '2026-12-05',
            'due_date' => '2027-01-05',
            'items' => [['description' => 'Plan', 'unit' => 'vnt.', 'quantity' => 1, 'price' => 1]],
        ])->assertStatus(422)->assertJsonValidationErrors(['monthly_plan_id']);
    }

    public function test_deleting_client_keeps_plan_name(): void
    {
        $user = User::factory()->create();
        $client = $this->clientFor($user, 'Gone UAB');
        $plan = $user->monthlyPlans()->create([
            'client_id' => $client->id, 'client_name' => $client->name, 'amount' => 5, 'invoiced' => true,
        ]);
        Sanctum::actingAs($user);

        $this->deleteJson("/api/clients/{$client->id}")->assertOk();
        $this->assertDatabaseHas('monthly_plans', ['id' => $plan->id, 'client_id' => null, 'client_name' => 'Gone UAB']);
    }
}
