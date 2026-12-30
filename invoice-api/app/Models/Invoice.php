<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

class Invoice extends Model
{
    use HasFactory;

    /** Mirrors the invoices.status DB enum. */
    public const STATUSES = ['draft', 'sent', 'paid', 'overdue'];

    protected $fillable = [
        'user_id',
        'client_id',
        'monthly_plan_id',
        'series',
        'number',
        'invoice_date',
        'due_date',
        'notes',
        'total',
        'status',
        'paid_at',
    ];

    protected $casts = [
        'invoice_date' => 'date',
        'due_date' => 'date',
        'paid_at' => 'date',
    ];

    /**
     * The date an invoice counts under in income figures: the day it was paid,
     * or its issue date while the money hasn't arrived.
     */
    public const INCOME_DATE = 'COALESCE(invoices.paid_at, invoices.invoice_date)';

    /** paid_at is set exactly while the invoice is paid. */
    protected static function booted(): void
    {
        static::saving(function (Invoice $invoice) {
            if ($invoice->status !== 'paid') {
                $invoice->paid_at = null;
            } elseif (! $invoice->paid_at) {
                $invoice->paid_at = static::today()->toDateString();
            }
        });
    }

    /** Today where the business is, not in UTC. */
    public static function today(): Carbon
    {
        return Carbon::today(config('app.business_timezone'));
    }

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function client()
    {
        return $this->belongsTo(Client::class);
    }

    public function monthlyPlan()
    {
        return $this->belongsTo(MonthlyPlan::class);
    }

    public function items()
    {
        return $this->hasMany(InvoiceItem::class);
    }

    public function timeEntries()
    {
        return $this->hasMany(TimeEntry::class);
    }
}
