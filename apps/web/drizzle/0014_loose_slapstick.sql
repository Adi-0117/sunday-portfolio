CREATE TABLE "story_threads" (
	"isin" text PRIMARY KEY NOT NULL,
	"item_ids" integer[] NOT NULL,
	"content" jsonb NOT NULL,
	"dropped" integer DEFAULT 0 NOT NULL,
	"model" text NOT NULL,
	"trace_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
