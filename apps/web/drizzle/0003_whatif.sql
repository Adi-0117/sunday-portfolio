CREATE TABLE "benchmarks" (
	"scope" text NOT NULL,
	"key" text NOT NULL,
	"isin" text NOT NULL,
	"label" text NOT NULL,
	CONSTRAINT "benchmarks_scope_key_pk" PRIMARY KEY("scope","key")
);
--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "growth_isin" text;--> statement-breakpoint
ALTER TABLE "instruments" ADD COLUMN "direct_growth_isin" text;