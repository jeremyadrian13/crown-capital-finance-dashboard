CREATE TABLE "company_pref" (
	"id" serial PRIMARY KEY NOT NULL,
	"sync_run_id" integer NOT NULL,
	"realm_id" text NOT NULL,
	"fiscal_year_start_month" text,
	"book_close_date" date,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gl_line" (
	"id" serial PRIMARY KEY NOT NULL,
	"sync_run_id" integer NOT NULL,
	"realm_id" text NOT NULL,
	"account_id" text NOT NULL,
	"txn_date" date NOT NULL,
	"txn_type" text,
	"txn_id" text,
	"doc_number" text,
	"party" text,
	"memo" text,
	"split_account_id" text,
	"amount" numeric(18, 2) NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_total" (
	"id" serial PRIMARY KEY NOT NULL,
	"sync_run_id" integer NOT NULL,
	"realm_id" text NOT NULL,
	"report" text NOT NULL,
	"section" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "report_fact" ADD COLUMN "section" text;--> statement-breakpoint
CREATE INDEX "gl_line_lookup_idx" ON "gl_line" USING btree ("realm_id","account_id","sync_run_id");--> statement-breakpoint
CREATE INDEX "report_total_lookup_idx" ON "report_total" USING btree ("realm_id","report","section","sync_run_id");