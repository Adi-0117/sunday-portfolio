CREATE TABLE "learned_terms" (
	"portfolio_slug" text NOT NULL,
	"term" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"learned_at" timestamp with time zone,
	"review_count" integer DEFAULT 0 NOT NULL,
	"next_review_at" timestamp with time zone,
	"last_result" text,
	CONSTRAINT "learned_terms_portfolio_slug_term_pk" PRIMARY KEY("portfolio_slug","term")
);
