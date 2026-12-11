CREATE TABLE "gmail_connections" (
	"portfolio_id" integer PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"refresh_token_sealed" text NOT NULL,
	"pan_sealed" text NOT NULL,
	"status" text DEFAULT 'ok' NOT NULL,
	"note" text,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone,
	"newest_statement" date
);
--> statement-breakpoint
CREATE TABLE "gmail_seen" (
	"portfolio_id" integer NOT NULL,
	"message_id" text NOT NULL,
	"outcome" text NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gmail_seen_portfolio_id_message_id_pk" PRIMARY KEY("portfolio_id","message_id")
);
--> statement-breakpoint
ALTER TABLE "gmail_connections" ADD CONSTRAINT "gmail_connections_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gmail_seen" ADD CONSTRAINT "gmail_seen_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;