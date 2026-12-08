CREATE TABLE "company_explainers" (
	"isin" text PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"content" jsonb NOT NULL,
	"grounded_rate" numeric(5, 4),
	"source_url" text,
	"trace_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_traces" (
	"id" serial PRIMARY KEY NOT NULL,
	"feature" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"model_version" text,
	"subject" text,
	"prompt" text NOT NULL,
	"output" text,
	"status" text NOT NULL,
	"error" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"thinking_tokens" integer,
	"latency_ms" integer NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT 0 NOT NULL,
	"eval_run" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_profiles" ADD COLUMN "body" text;--> statement-breakpoint
CREATE INDEX "llm_traces_feature_created" ON "llm_traces" USING btree ("feature","created_at");