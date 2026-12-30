<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The day the money arrived. Income is counted by this date, not by
        // invoice_date. Set only while the invoice is "paid".
        Schema::table('invoices', function (Blueprint $table) {
            $table->date('paid_at')->nullable()->after('status');
        });

        $this->backfill();
    }

    public function down(): void
    {
        Schema::table('invoices', function (Blueprint $table) {
            $table->dropColumn('paid_at');
        });
    }

    /**
     * Existing paid invoices: replay the audit log to find the day each one was
     * marked paid. Those paid before the log existed fall back to invoice_date,
     * which is the date they were counted by until now.
     */
    private function backfill(): void
    {
        $paid = DB::table('invoices')->where('status', 'paid')->get(['id', 'user_id', 'invoice_date'])->keyBy('id');
        $dates = [];

        $logs = DB::table('audit_logs')
            ->whereIn('event', ['invoice.status_changed', 'invoice.bulk_status'])
            ->orderBy('id')
            ->get(['user_id', 'event', 'subject_id', 'meta', 'created_at']);

        foreach ($logs as $log) {
            $meta = json_decode((string) $log->meta, true) ?: [];
            $bulk = $log->event === 'invoice.bulk_status';
            $status = $meta[$bulk ? 'status' : 'to'] ?? null;

            foreach ($bulk ? ($meta['ids'] ?? []) : [$log->subject_id] as $id) {
                // A bulk request may have listed ids that weren't the user's.
                if (! isset($paid[$id]) || (int) $paid[$id]->user_id !== (int) $log->user_id) {
                    continue;
                }
                if ($status !== 'paid') {
                    unset($dates[$id]);
                } elseif ($log->created_at) {
                    // Marking a paid invoice paid again doesn't move its date.
                    $dates[$id] ??= Carbon::parse($log->created_at, 'UTC')
                        ->setTimezone('Europe/Vilnius')->toDateString();
                }
            }
        }

        foreach ($paid as $id => $invoice) {
            DB::table('invoices')->where('id', $id)->update(['paid_at' => $dates[$id] ?? $invoice->invoice_date]);
        }
    }
};
