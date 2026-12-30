<?php

namespace Tests\Feature;

use App\Models\Invoice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Income counts in the year the money arrived, not the year of the invoice. */
class PaidDateTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        // The stats queries use MySQL date functions that SQLite doesn't have.
        if (DB::connection()->getDriverName() === 'sqlite') {
            $pdo = DB::connection()->getPdo();
            $pdo->sqliteCreateFunction('YEAR', fn ($d) => $d === null ? null : (int) substr($d, 0, 4), 1);
            $pdo->sqliteCreateFunction('DATE_FORMAT', fn ($d, $f) => $d === null ? null : date(str_replace('%', '', $f), strtotime($d)), 2);
        }

        $this->user = User::factory()->create();
        Sanctum::actingAs($this->user);
    }

    private function invoice(array $attributes = []): Invoice
    {
        return Invoice::factory()->create($attributes + [
            'user_id' => $this->user->id, 'invoice_date' => '2026-12-27', 'total' => 250,
        ]);
    }

    private function setStatus(Invoice $invoice, string $status, array $extra = [])
    {
        return $this->postJson("/api/invoices/{$invoice->id}/status", ['status' => $status] + $extra);
    }

    public function test_december_invoice_paid_in_january_is_next_years_income(): void
    {
        $this->invoice(['total' => 100, 'status' => 'paid', 'paid_at' => '2026-12-31']);
        $late = $this->invoice();

        $this->travelTo('2027-01-05 10:00:00');

        $this->getJson('/api/stats/year-summary?year=2026')
            ->assertJsonPath('data.paid_revenue', 100)
            ->assertJsonPath('data.unpaid_revenue', 250);

        $this->setStatus($late, 'paid')->assertOk();
        $this->assertSame('2027-01-05', $late->fresh()->paid_at->toDateString());

        $this->getJson('/api/stats/year-summary?year=2026')
            ->assertJsonPath('data.paid_revenue', 100)
            ->assertJsonPath('data.unpaid_revenue', 0)
            ->assertJsonPath('data.months.11.total', 100);
        $this->getJson('/api/stats/year-summary?year=2027')
            ->assertJsonPath('data.paid_revenue', 250)
            ->assertJsonPath('data.months.0.total', 250);
        $this->getJson('/api/stats/clients')->assertJsonPath('year', 2027)->assertJsonPath('year_total', 250);
        $this->getJson('/api/stats/quick')
            ->assertJsonPath('year_revenue', 250)
            ->assertJsonPath('total_revenue', 350)
            ->assertJsonPath('revenue_sparkline', [0, 0, 0, 0, 100, 250]);
        $this->getJson('/api/stats/available-years')->assertExactJson([2027, 2026]);
        $this->get('/api/stats/year-summary/pdf?year=2027')->assertOk();
    }

    public function test_first_and_last_day_belong_to_their_own_year(): void
    {
        $this->invoice(['total' => 1, 'status' => 'paid', 'paid_at' => '2026-12-31']);
        $this->invoice(['total' => 2, 'status' => 'paid', 'paid_at' => '2027-01-01']);

        $this->getJson('/api/stats/clients?year=2026')->assertJsonPath('year_total', 1);
        $this->getJson('/api/stats/clients?year=2027')->assertJsonPath('year_total', 2);
    }

    public function test_the_day_is_lithuanian_not_utc(): void
    {
        // 00:30 on 1 January in Vilnius.
        $this->travelTo('2026-12-31 22:30:00');
        $single = $this->invoice();
        $bulk = $this->invoice();

        $this->setStatus($single, 'paid')->assertOk();
        $this->postJson('/api/invoices/bulk-status', ['ids' => [$bulk->id], 'status' => 'paid'])->assertOk();

        $this->assertSame('2027-01-01', $single->fresh()->paid_at->toDateString());
        $this->assertSame('2027-01-01', $bulk->fresh()->paid_at->toDateString());
        $this->getJson('/api/stats/quick')->assertJsonPath('year', 2027)->assertJsonPath('year_revenue', 500);
    }

    public function test_marking_paid_again_keeps_the_date_and_unpaying_clears_it(): void
    {
        $this->travelTo('2027-02-01 10:00:00');
        $invoice = $this->invoice(['status' => 'paid', 'paid_at' => '2026-12-30']);

        $this->setStatus($invoice, 'paid')->assertOk();
        $this->postJson('/api/invoices/bulk-status', ['ids' => [$invoice->id], 'status' => 'paid'])->assertOk();
        $this->assertSame('2026-12-30', $invoice->fresh()->paid_at->toDateString());

        $this->setStatus($invoice, 'sent')->assertOk();
        $this->assertNull($invoice->fresh()->paid_at);

        $invoice->update(['status' => 'paid']);
        $this->postJson('/api/invoices/bulk-status', ['ids' => [$invoice->id], 'status' => 'overdue'])->assertOk();
        $this->assertNull($invoice->fresh()->paid_at);
    }

    public function test_the_date_can_be_corrected_but_not_to_the_future(): void
    {
        $this->travelTo('2027-01-05 10:00:00');
        $invoice = $this->invoice(['status' => 'paid']);

        $this->setStatus($invoice, 'paid', ['paid_at' => '2026-12-31'])->assertOk();
        $this->assertSame('2026-12-31', $invoice->fresh()->paid_at->toDateString());

        $this->setStatus($invoice, 'paid', ['paid_at' => '2027-01-06'])->assertJsonValidationErrors('paid_at');
        $this->setStatus($invoice, 'paid', ['paid_at' => null])->assertJsonValidationErrors('paid_at');
        $this->setStatus($invoice, 'sent', ['paid_at' => '2026-12-31'])->assertJsonValidationErrors('paid_at');
        $this->assertSame('2026-12-31', $invoice->fresh()->paid_at->toDateString());
    }

    public function test_duplicating_a_paid_invoice_does_not_copy_the_date(): void
    {
        $invoice = $this->invoice(['status' => 'paid']);

        $id = $this->postJson("/api/invoices/{$invoice->id}/duplicate")->assertCreated()->json('id');

        $this->assertNull(Invoice::find($id)->paid_at);
    }

    public function test_migration_takes_old_dates_from_the_audit_log(): void
    {
        $log = fn (string $event, array $meta, string $at, ?Invoice $subject = null, ?int $userId = null) => DB::table('audit_logs')->insert([
            'user_id' => $userId ?? $this->user->id, 'event' => $event, 'category' => 'invoice',
            'subject_id' => $subject?->id, 'meta' => json_encode($meta), 'created_at' => $at,
        ]);
        [$single, $bulk, $unlogged, $repaid] = array_map(fn () => $this->invoice(['status' => 'paid', 'invoice_date' => '2026-08-01']), range(1, 4));
        $sent = $this->invoice();

        $log('invoice.status_changed', ['from' => 'sent', 'to' => 'paid'], '2026-08-10 12:00:00', $single);
        $log('invoice.status_changed', ['from' => 'paid', 'to' => 'paid'], '2026-09-10 12:00:00', $single);
        // 23:30 UTC is already the next day in Vilnius.
        $log('invoice.bulk_status', ['ids' => [$bulk->id, $sent->id, 999999], 'status' => 'paid'], '2026-08-11 23:30:00');
        $log('invoice.bulk_status', ['ids' => [$unlogged->id], 'status' => 'paid'], '2026-08-12 12:00:00', null, User::factory()->create()->id);
        $log('invoice.status_changed', ['from' => 'sent', 'to' => 'paid'], '2026-08-13 12:00:00', $repaid);
        $log('invoice.status_changed', ['from' => 'paid', 'to' => 'sent'], '2026-08-14 12:00:00', $repaid);
        $log('invoice.status_changed', ['from' => 'sent', 'to' => 'paid'], '2026-08-20 12:00:00', $repaid);

        $migration = require database_path('migrations/2026_12_30_000000_add_paid_at_to_invoices_table.php');
        $migration->down();
        $migration->up();

        $date = fn (Invoice $i) => $i->fresh()->paid_at?->toDateString();
        $this->assertSame('2026-08-10', $date($single));
        $this->assertSame('2026-08-12', $date($bulk));
        $this->assertSame('2026-08-01', $date($unlogged));
        $this->assertSame('2026-08-20', $date($repaid));
        $this->assertNull($date($sent));
    }
}
