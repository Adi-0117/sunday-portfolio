// The jargon layer's dictionary. Plain-English definitions for a beginner investor.
// Shared by server and client (no secrets, no personal data). Personal examples are
// built separately, on the server, from the user's own numbers (glossary-examples.ts).

export type Category = "funds" | "returns" | "costs" | "markets" | "company" | "debt" | "accounts";

export type GlossaryTerm = {
  slug: string;
  term: string;
  /** How the term appears in text. Matched case-insensitively unless listed in `exact`. */
  aliases: string[];
  /** Acronyms that must match exactly ("NAV", not "nav"), to avoid ordinary words. */
  exact?: string[];
  definition: string;
  category: Category;
};

export const GLOSSARY: GlossaryTerm[] = [
  // ---- funds
  { slug: "nav", term: "NAV", aliases: ["net asset value"], exact: ["NAV"], category: "funds",
    definition: "The price of one unit of a mutual fund, worked out once a day from the value of everything the fund owns. Your fund value = units you hold × NAV." },
  { slug: "units", term: "Units", aliases: ["units"], category: "funds",
    definition: "Mutual funds are split into units, like slices. Each SIP buys some units at that day's NAV; you own more units when prices are low." },
  { slug: "sip", term: "SIP", aliases: ["systematic investment plan"], exact: ["SIP", "SIPs"], category: "funds",
    definition: "Systematic Investment Plan: a fixed amount invested automatically every month, whatever the market is doing." },
  { slug: "mutual_fund", term: "Mutual fund", aliases: ["mutual fund", "mutual funds"], category: "funds",
    definition: "A pool of money from many investors that a professional manager invests in a basket of shares, bonds or both." },
  { slug: "index_fund", term: "Index fund", aliases: ["index fund", "index funds"], category: "funds",
    definition: "A fund that simply buys every company in a market index (like the Nifty 50) in the same proportions, instead of picking stocks. Usually the cheapest kind of fund." },
  { slug: "flexi_cap", term: "Flexi cap fund", aliases: ["flexi cap", "flexicap"], category: "funds",
    definition: "A fund that may invest in companies of any size (large, mid or small), shifting between them as the manager sees fit." },
  { slug: "small_cap", term: "Small cap", aliases: ["small cap", "smallcap", "small-cap"], category: "funds",
    definition: "Smaller listed companies (in India, those ranked 251st and below by size). They can grow faster but swing much more in price." },
  { slug: "mid_cap", term: "Mid cap", aliases: ["mid cap", "midcap", "mid-cap"], category: "funds",
    definition: "Medium-sized listed companies (in India, ranked 101st to 250th by size). In between large and small caps in both growth and risk." },
  { slug: "large_cap", term: "Large cap", aliases: ["large cap", "largecap", "large-cap"], category: "funds",
    definition: "The biggest listed companies (in India, the top 100 by size). Usually steadier than smaller companies." },
  { slug: "liquid_fund", term: "Liquid fund", aliases: ["liquid fund", "liquid funds"], category: "funds",
    definition: "A low-risk fund that lends money for very short periods (up to 91 days). Used to park cash: it earns a bit more than a savings account and you can withdraw anytime." },
  { slug: "debt_fund", term: "Debt fund", aliases: ["debt fund", "debt funds"], category: "funds",
    definition: "A fund that lends money to the government, banks or companies and earns interest, instead of buying shares." },
  { slug: "direct_plan", term: "Direct plan", aliases: ["direct plan"], category: "costs",
    definition: "The version of a fund bought straight from the fund house or apps like Groww and Coin. No distributor commission, so it costs less every year than the Regular plan." },
  { slug: "regular_plan", term: "Regular plan", aliases: ["regular plan"], category: "costs",
    definition: "The version of a fund sold through a distributor or bank, who earns a commission taken out of the fund every day. Same investments as the Direct plan, higher cost." },
  { slug: "expense_ratio", term: "Expense ratio", aliases: ["expense ratio"], category: "costs",
    definition: "The yearly fee a fund charges, as a percentage of your money. It's taken out of the NAV daily, so you never see a bill, but it lowers your returns." },
  { slug: "idcw", term: "IDCW", aliases: ["income distribution cum capital withdrawal"], exact: ["IDCW"], category: "funds",
    definition: "An option where the fund pays out its earnings (or reinvests them as extra units) instead of letting them grow inside the NAV. The opposite of the Growth option." },
  { slug: "growth_option", term: "Growth option", aliases: ["growth option"], category: "funds",
    definition: "An option where the fund keeps and reinvests its earnings, so they show up as a rising NAV. Usually simpler and more tax-efficient than IDCW." },
  { slug: "exit_load", term: "Exit load", aliases: ["exit load"], category: "costs",
    definition: "A small fee some funds charge if you withdraw too soon (often within a year)." },
  { slug: "aum", term: "AUM", aliases: ["assets under management"], exact: ["AUM"], category: "funds",
    definition: "Assets Under Management: the total money a fund (or fund house, or lender) manages." },
  { slug: "portfolio_overlap", term: "Portfolio overlap", aliases: ["overlap", "portfolio overlap"], category: "funds",
    definition: "How much two funds hold the same companies. High overlap means you're paying two fees for mostly the same investments." },

  // ---- returns
  { slug: "xirr", term: "XIRR", aliases: [], exact: ["XIRR"], category: "returns",
    definition: "Your real yearly return when money goes in at different times (like monthly SIPs). It accounts for when each instalment was invested." },
  { slug: "absolute_return", term: "Absolute return", aliases: ["absolute return", "gain so far"], category: "returns",
    definition: "Simple gain: how much your money grew in total, not per year. Used for periods under a year, where a yearly rate would exaggerate." },
  { slug: "cagr", term: "CAGR", aliases: ["compound annual growth rate"], exact: ["CAGR"], category: "returns",
    definition: "Compound Annual Growth Rate: the steady yearly growth rate that would turn a starting amount into an ending amount." },
  { slug: "rupee_cost_averaging", term: "Rupee cost averaging", aliases: ["rupee cost averaging", "rupee-cost averaging"], category: "returns",
    definition: "Investing a fixed amount regularly means you automatically buy more units when prices are low and fewer when they're high, which smooths out your average price." },
  { slug: "benchmark", term: "Benchmark", aliases: ["benchmark"], category: "returns",
    definition: "The index a fund compares itself to, like the Nifty 50. A fund is worth its fees only if it beats its benchmark over many years." },
  { slug: "diversification", term: "Diversification", aliases: ["diversification", "diversified"], category: "returns",
    definition: "Spreading money across many companies and types of investment, so one going badly doesn't sink everything." },
  { slug: "dividend", term: "Dividend", aliases: ["dividend", "dividends", "dividend yield", "dividend-yield"], category: "returns",
    definition: "A share of a company's profit paid out to its shareholders, usually in cash." },

  // ---- markets
  { slug: "nifty_50", term: "Nifty 50", aliases: ["nifty 50", "nifty"], category: "markets",
    definition: "An index of 50 of India's largest companies on the NSE. Used as a quick measure of how the market is doing." },
  { slug: "sensex", term: "Sensex", aliases: ["sensex"], category: "markets",
    definition: "An index of 30 large companies on the BSE, India's oldest stock exchange. Like the Nifty 50, a shorthand for 'the market'." },
  { slug: "market_cap", term: "Market capitalisation", aliases: ["market capitalisation", "market capitalization", "market cap"], category: "markets",
    definition: "A company's total value on the stock market: share price × number of shares. Used to rank companies as large, mid or small cap." },
  { slug: "fii", term: "FII", aliases: ["foreign institutional investors", "foreign investors", "foreign portfolio investors"], exact: ["FII", "FIIs", "FPI", "FPIs"], category: "markets",
    definition: "Foreign Institutional Investors: big overseas funds buying Indian shares. Their buying and selling often moves the market." },
  { slug: "ipo", term: "IPO", aliases: ["initial public offering"], exact: ["IPO", "IPOs"], category: "markets",
    definition: "Initial Public Offering: when a company first sells its shares to the public and lists on the stock exchange." },
  { slug: "block_deal", term: "Block deal", aliases: ["block deal", "block deals"], category: "markets",
    definition: "A large trade of shares (₹10 crore or more) between big investors in one go, often at a small discount to the market price." },
  { slug: "qip", term: "QIP", aliases: ["qualified institutional placement"], exact: ["QIP"], category: "markets",
    definition: "Qualified Institutional Placement: a quick way for a listed company to raise money by selling new shares to big institutions." },
  { slug: "volatility", term: "Volatility", aliases: ["volatility", "volatile"], category: "markets",
    definition: "How much and how fast a price swings up and down. Higher volatility means bigger ups and downs." },

  // ---- company
  { slug: "quarterly_results", term: "Quarterly results", aliases: ["quarterly results", "quarterly profit", "Q1", "Q2", "Q3", "Q4"], category: "company",
    definition: "Every listed company reports its revenue and profit every three months. Q3 in India usually means October to December." },
  { slug: "promoter", term: "Promoter", aliases: ["promoter", "promoters"], category: "company",
    definition: "The founders or controlling group of a company, who usually own a large stake in it." },
  { slug: "stake_sale", term: "Stake sale", aliases: ["stake sale", "offload", "offloads"], category: "company",
    definition: "When a shareholder sells part of their ownership in a company. Large sales can push the price down for a while." },
  { slug: "demerger", term: "Demerger", aliases: ["demerger", "demerged"], category: "company",
    definition: "When a company splits off a business into a separate listed company. Shareholders usually get shares of both." },
  { slug: "conglomerate", term: "Conglomerate", aliases: ["conglomerate"], category: "company",
    definition: "A company that runs several unrelated businesses under one roof." },
  { slug: "subsidiary", term: "Subsidiary", aliases: ["subsidiary", "subsidiaries"], category: "company",
    definition: "A company that is controlled by another company (its parent), which owns more than half of it." },
  { slug: "npa", term: "Bad loans (NPA)", aliases: ["bad loans", "non-performing assets", "non performing assets"], exact: ["NPA", "NPAs"], category: "company",
    definition: "Loans a bank isn't being repaid on. Rising bad loans eat into a bank's profit." },
  { slug: "net_interest_income", term: "Net interest income", aliases: ["net interest income"], exact: ["NII"], category: "company",
    definition: "What a bank earns on loans minus what it pays on deposits: its core profit engine." },

  // ---- debt instruments
  { slug: "certificate_of_deposit", term: "Certificate of deposit", aliases: ["certificate of deposit", "certificates of deposit"], category: "debt",
    definition: "A short-term loan to a bank (a few months to a year), like a tradable fixed deposit. Liquid funds hold many of these." },
  { slug: "commercial_paper", term: "Commercial paper", aliases: ["commercial paper", "commercial papers"], category: "debt",
    definition: "A short-term loan to a company (up to a year). Slightly riskier than lending to a bank, so it pays a little more." },
  { slug: "treasury_bill", term: "Treasury bill", aliases: ["treasury bill", "treasury bills", "t-bill", "t-bills"], category: "debt",
    definition: "A short-term loan to the Government of India (up to a year). About as safe as Indian debt gets." },
  { slug: "credit_rating", term: "Credit rating", aliases: ["credit rating", "credit ratings"], exact: ["AAA", "A1+"], category: "debt",
    definition: "A grade from agencies like CRISIL or ICRA on how likely a borrower is to repay. AAA (long-term) and A1+ (short-term) are the safest grades." },
  { slug: "reit", term: "REIT", aliases: ["real estate investment trust"], exact: ["REIT", "REITs"], category: "debt",
    definition: "Real Estate Investment Trust: a listed trust that owns rent-earning buildings like offices and pays most of the rent out to its unit holders." },
  { slug: "arbitrage", term: "Arbitrage", aliases: ["arbitrage"], category: "debt",
    definition: "Buying a share and selling its future at the same time to lock in the small price gap. Low-risk, behaves like cash." },

  // ---- accounts
  { slug: "demat", term: "Demat account", aliases: ["demat", "demat account"], category: "accounts",
    definition: "An electronic account that holds your shares (and sometimes fund units), run by CDSL or NSDL. Your broker opens it for you." },
  { slug: "isin", term: "ISIN", aliases: [], exact: ["ISIN"], category: "accounts",
    definition: "A 12-character code that uniquely identifies a share, bond or fund worldwide, like INE040A01034 for HDFC Bank." },
  { slug: "cas", term: "CAS", aliases: ["consolidated account statement"], exact: ["CAS"], category: "accounts",
    definition: "Consolidated Account Statement: one PDF listing all your mutual funds (or demat holdings) across every fund house." },
];

export const GLOSSARY_BY_SLUG = new Map(GLOSSARY.map((t) => [t.slug, t]));

export const CATEGORY_LABEL: Record<Category, string> = {
  funds: "Funds",
  returns: "Returns",
  costs: "Costs",
  markets: "Markets",
  company: "Company news",
  debt: "Debt & cash",
  accounts: "Accounts",
};
