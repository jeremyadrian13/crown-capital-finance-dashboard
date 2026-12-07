CREATE TABLE "account_map" (
	"realm_id" text NOT NULL,
	"account_id" text NOT NULL,
	"dashboard_group" text NOT NULL,
	"dashboard_line" text NOT NULL,
	"sign" smallint DEFAULT 1 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"is_intercompany" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_map_realm_id_account_id_pk" PRIMARY KEY("realm_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "aging_bucket" (
	"id" serial PRIMARY KEY NOT NULL,
	"sync_run_id" integer NOT NULL,
	"realm_id" text NOT NULL,
	"kind" text NOT NULL,
	"as_of" date NOT NULL,
	"party_id" text,
	"party_name" text,
	"bucket" text NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connection_event" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity_key" text NOT NULL,
	"realm_id" text,
	"event" text NOT NULL,
	"actor" text NOT NULL,
	"detail" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "manual_input" (
	"entity_key" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manual_input_entity_key_key_pk" PRIMARY KEY("entity_key","key")
);
--> statement-breakpoint
CREATE TABLE "open_item" (
	"id" serial PRIMARY KEY NOT NULL,
	"sync_run_id" integer NOT NULL,
	"realm_id" text NOT NULL,
	"kind" text NOT NULL,
	"txn_id" text NOT NULL,
	"doc_number" text,
	"party" text,
	"due_date" date,
	"balance" numeric(18, 2) NOT NULL,
	"memo" text,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "qbo_account" (
	"realm_id" text NOT NULL,
	"account_id" text NOT NULL,
	"name" text NOT NULL,
	"fully_qualified_name" text,
	"account_type" text,
	"account_subtype" text,
	"parent_account_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"current_balance" numeric(18, 2),
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qbo_account_realm_id_account_id_pk" PRIMARY KEY("realm_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "qbo_api_call" (
	"id" serial PRIMARY KEY NOT NULL,
	"sync_run_id" integer,
	"entity_key" text NOT NULL,
	"realm_id" text NOT NULL,
	"method" text DEFAULT 'GET' NOT NULL,
	"path" text NOT NULL,
	"status" integer,
	"duration_ms" integer,
	"intuit_tid" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "qbo_connection" (
	"entity_key" text PRIMARY KEY NOT NULL,
	"realm_id" text NOT NULL,
	"environment" text NOT NULL,
	"company_name" text,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"access_expires_at" timestamp with time zone NOT NULL,
	"refresh_expires_at" timestamp with time zone NOT NULL,
	"connected_by" text NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_refreshed_at" timestamp with time zone,
	"status" text DEFAULT 'connected' NOT NULL,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "report_fact" (
	"id" serial PRIMARY KEY NOT NULL,
	"sync_run_id" integer NOT NULL,
	"realm_id" text NOT NULL,
	"report" text NOT NULL,
	"basis" text DEFAULT 'Accrual' NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"account_id" text NOT NULL,
	"class_id" text,
	"amount" numeric(18, 2) NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_run" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity_key" text,
	"trigger" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text DEFAULT 'running' NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"rows" integer DEFAULT 0 NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "vendor_spend" (
	"id" serial PRIMARY KEY NOT NULL,
	"sync_run_id" integer NOT NULL,
	"realm_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"vendor_name" text NOT NULL,
	"is_1099" boolean DEFAULT false NOT NULL,
	"period" text NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"txn_count" integer,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "qbo_api_call_at_idx" ON "qbo_api_call" USING btree ("at");--> statement-breakpoint
CREATE UNIQUE INDEX "qbo_connection_realm_env_uq" ON "qbo_connection" USING btree ("realm_id","environment");--> statement-breakpoint
CREATE INDEX "report_fact_lookup_idx" ON "report_fact" USING btree ("realm_id","report","period_end","sync_run_id");