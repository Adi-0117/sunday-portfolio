CREATE TABLE "news_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"snippet" text,
	"published_at" timestamp with time zone NOT NULL,
	"cluster_id" integer,
	"is_tip" boolean DEFAULT false NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "news_items_url_unique" UNIQUE("url")
);
--> statement-breakpoint
CREATE TABLE "news_mentions" (
	"item_id" integer NOT NULL,
	"isin" text NOT NULL,
	"matched" text NOT NULL,
	"method" text DEFAULT 'alias' NOT NULL,
	CONSTRAINT "news_mentions_item_id_isin_pk" PRIMARY KEY("item_id","isin")
);
--> statement-breakpoint
ALTER TABLE "news_mentions" ADD CONSTRAINT "news_mentions_item_id_news_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."news_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "news_items_published" ON "news_items" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "news_items_cluster" ON "news_items" USING btree ("cluster_id");--> statement-breakpoint
CREATE INDEX "news_mentions_isin" ON "news_mentions" USING btree ("isin");