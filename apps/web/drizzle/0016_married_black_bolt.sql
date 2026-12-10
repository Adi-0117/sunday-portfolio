CREATE TABLE "world_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"snippet" text,
	"published_at" timestamp with time zone NOT NULL,
	"reviewed_at" timestamp with time zone,
	"story_id" integer,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "world_items_url_unique" UNIQUE("url")
);
--> statement-breakpoint
CREATE TABLE "world_stories" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"region" text DEFAULT '' NOT NULL,
	"importance" integer NOT NULL,
	"content" jsonb,
	"places" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"photo" jsonb,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"shown" boolean DEFAULT false NOT NULL,
	"model" text,
	"trace_id" integer,
	"item_count" integer DEFAULT 0 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"written_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "world_items_published" ON "world_items" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "world_items_story" ON "world_items" USING btree ("story_id");--> statement-breakpoint
CREATE INDEX "world_stories_first_seen" ON "world_stories" USING btree ("first_seen_at");