<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Links an invoice to the monthly plan it was issued for, so the plans
        // page can show whether this month's invoice is already out.
        Schema::table('invoices', function (Blueprint $table) {
            $table->foreignId('monthly_plan_id')->nullable()->after('client_id')
                ->constrained()->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('invoices', function (Blueprint $table) {
            $table->dropConstrainedForeignId('monthly_plan_id');
        });
    }
};
