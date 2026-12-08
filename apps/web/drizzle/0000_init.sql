CREATE TABLE "holdings" (
	"id" serial PRIMARY KEY NOT NULL,
	"portfolio_id" integer NOT NULL,
	"isin" text NOT NULL,
	"held_via" text NOT NULL,
	"units" numeric(24, 6) NOT NULL,
	"price" numeric(24, 6) NOT NULL,
	"price_date" date NOT NULL,
	"value" numeric(20, 2) NOT NULL,
	"cost" numeric(20, 2)
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" serial PRIMARY KEY NOT NULL,
	"portfolio_id" integer NOT NULL,
	"sources" text[] DEFAULT '{}'::text[] NOT NULL,
	"as_of" date NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instruments" (
	"isin" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"amfi_code" text,
	"symbol" text,
	"exchange" text,
	"amc" text,
	"plan" text,
	"category" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nav_history" (
	"isin" text NOT NULL,
	"date" date NOT NULL,
	"nav" numeric(24, 6) NOT NULL,
	CONSTRAINT "nav_history_isin_date_pk" PRIMARY KEY("isin","date")
);
--> statement-breakpoint
CREATE TABLE "portfolios" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"as_of" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portfolios_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"portfolio_id" integer NOT NULL,
	"isin" text NOT NULL,
	"date" date NOT NULL,
	"kind" text NOT NULL,
	"amount" numeric(20, 2),
	"units" numeric(24, 6),
	"price" numeric(24, 6)
);
--> statement-breakpoint
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_isin_instruments_isin_fk" FOREIGN KEY ("isin") REFERENCES "public"."instruments"("isin") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_isin_instruments_isin_fk" FOREIGN KEY ("isin") REFERENCES "public"."instruments"("isin") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "holdings_portfolio_isin" ON "holdings" USING btree ("portfolio_id","isin");--> statement-breakpoint
CREATE INDEX "transactions_portfolio_isin_date" ON "transactions" USING btree ("portfolio_id","isin","date");