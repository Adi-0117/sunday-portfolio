CREATE TABLE "transcript_tones" (
	"document_id" integer PRIMARY KEY NOT NULL,
	"company_isin" text,
	"period" text,
	"model" text NOT NULL,
	"topics" jsonb NOT NULL,
	"dropped" integer DEFAULT 0 NOT NULL,
	"caution_per_1k" numeric(6, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "transcript_tones" ADD CONSTRAINT "transcript_tones_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;