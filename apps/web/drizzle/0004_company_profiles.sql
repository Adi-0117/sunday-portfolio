CREATE TABLE "company_profiles" (
	"isin" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"title" text,
	"description" text,
	"extract" text,
	"url" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
