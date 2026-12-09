CREATE TABLE "news_cards" (
	"cluster_id" integer PRIMARY KEY NOT NULL,
	"item_id" integer NOT NULL,
	"model" text NOT NULL,
	"content" jsonb NOT NULL,
	"numbers_grounded" boolean NOT NULL,
	"trace_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
