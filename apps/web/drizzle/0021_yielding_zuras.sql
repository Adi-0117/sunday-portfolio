CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"portfolio_id" integer,
	"is_admin" boolean DEFAULT false NOT NULL,
	"invited_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_portfolio_id_unique" UNIQUE("portfolio_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Statement summaries and the trade log so far are all Adi's: they belong to "me".
INSERT INTO "portfolios" ("slug", "name") SELECT 'me', 'My portfolio'
  WHERE EXISTS (SELECT 1 FROM "portfolio_imports") OR EXISTS (SELECT 1 FROM "kite_trade_log")
  ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
ALTER TABLE "portfolio_imports" ADD COLUMN "portfolio_id" integer;--> statement-breakpoint
ALTER TABLE "kite_trade_log" ADD COLUMN "portfolio_id" integer;--> statement-breakpoint
UPDATE "portfolio_imports" SET "portfolio_id" = (SELECT "id" FROM "portfolios" WHERE "slug" = 'me');--> statement-breakpoint
UPDATE "kite_trade_log" SET "portfolio_id" = (SELECT "id" FROM "portfolios" WHERE "slug" = 'me');--> statement-breakpoint
ALTER TABLE "portfolio_imports" ALTER COLUMN "portfolio_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "kite_trade_log" ALTER COLUMN "portfolio_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "portfolio_imports" DROP CONSTRAINT "portfolio_imports_source_as_of_pk";--> statement-breakpoint
ALTER TABLE "kite_trade_log" DROP CONSTRAINT "kite_trade_log_pkey";--> statement-breakpoint
ALTER TABLE "portfolio_imports" ADD CONSTRAINT "portfolio_imports_portfolio_id_source_as_of_pk" PRIMARY KEY("portfolio_id","source","as_of");--> statement-breakpoint
ALTER TABLE "kite_trade_log" ADD CONSTRAINT "kite_trade_log_portfolio_id_key_pk" PRIMARY KEY("portfolio_id","key");--> statement-breakpoint
ALTER TABLE "kite_trade_log" ADD CONSTRAINT "kite_trade_log_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_imports" ADD CONSTRAINT "portfolio_imports_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;
