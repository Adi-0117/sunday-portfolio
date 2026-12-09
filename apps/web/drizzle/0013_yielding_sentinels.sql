CREATE TABLE "daily_activity" (
	"portfolio_slug" text NOT NULL,
	"day" date NOT NULL,
	"brief_done" boolean DEFAULT false NOT NULL,
	"quiz_done" boolean DEFAULT false NOT NULL,
	CONSTRAINT "daily_activity_portfolio_slug_day_pk" PRIMARY KEY("portfolio_slug","day")
);
--> statement-breakpoint
CREATE TABLE "quiz_answers" (
	"portfolio_slug" text NOT NULL,
	"week" date NOT NULL,
	"question_key" text NOT NULL,
	"correct" boolean NOT NULL,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quiz_answers_portfolio_slug_week_question_key_pk" PRIMARY KEY("portfolio_slug","week","question_key")
);
--> statement-breakpoint
CREATE TABLE "quiz_questions" (
	"id" serial PRIMARY KEY NOT NULL,
	"week" date NOT NULL,
	"item_id" integer NOT NULL,
	"question" text NOT NULL,
	"options" jsonb NOT NULL,
	"answer_index" integer NOT NULL,
	"explanation" text NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "quiz_questions_week_item" ON "quiz_questions" USING btree ("week","item_id");--> statement-breakpoint
CREATE INDEX "quiz_questions_week" ON "quiz_questions" USING btree ("week");