<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('monthly_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->onDelete('cascade');
            // Either a client from the list (client_id) or a name typed by hand
            // for people who aren't in the list. client_name always holds the
            // display name, so a plan keeps its name if the client is deleted.
            $table->foreignId('client_id')->nullable()->constrained()->nullOnDelete();
            $table->string('client_name');
            $table->decimal('amount', 10, 2)->default(0);
            $table->text('services')->nullable();
            // Not every plan is invoiced — some clients pay without an invoice.
            $table->boolean('invoiced')->default(true);
            $table->timestamps();

            $table->index('user_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('monthly_plans');
    }
};
