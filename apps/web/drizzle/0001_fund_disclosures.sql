CREATE TABLE "fund_constituents" (
	"fund_isin" text NOT NULL,
	"as_of" date NOT NULL,
	"isin" text NOT NULL,
	"name" text NOT NULL,
	"industry" text,
	"asset_type" text NOT NULL,
	"pct_nav" numeric(10, 8) NOT NULL,
	"market_value_lakh" numeric(20, 4),
	CONSTRAINT "fund_constituents_fund_isin_as_of_isin_pk" PRIMARY KEY("fund_isin","as_of","isin")
);
--> statement-breakpoint
CREATE TABLE "fund_disclosures" (
	"fund_isin" text NOT NULL,
	"as_of" date NOT NULL,
	"scheme_title" text NOT NULL,
	"source" text NOT NULL,
	"covered_pct" numeric(8, 6) NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fund_disclosures_fund_isin_as_of_pk" PRIMARY KEY("fund_isin","as_of")
);
--> statement-breakpoint
ALTER TABLE "fund_disclosures" ADD CONSTRAINT "fund_disclosures_fund_isin_instruments_isin_fk" FOREIGN KEY ("fund_isin") REFERENCES "public"."instruments"("isin") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fund_constituents_isin" ON "fund_constituents" USING btree ("isin");