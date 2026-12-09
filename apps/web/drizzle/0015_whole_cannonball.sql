CREATE TABLE "kite_trade_log" (
	"key" text PRIMARY KEY NOT NULL,
	"entry" jsonb NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "portfolio_imports" (
	"source" text NOT NULL,
	"as_of" date NOT NULL,
	"data" jsonb NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portfolio_imports_source_as_of_pk" PRIMARY KEY("source","as_of")
);
--> statement-breakpoint
CREATE TABLE "refresh_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"trigger" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"failed" jsonb DEFAULT '[]'::jsonb NOT NULL
);
