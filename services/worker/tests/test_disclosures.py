"""Parser tests on synthetic workbooks shaped like real SEBI monthly disclosures."""

import io
from datetime import date

import openpyxl
import pytest

from sunday_worker.disclosures import match_schemes, norm_scheme, parse_workbook

HEADER = [None, "ISIN", "Name of the Instrument", "Industry / Rating", "Quantity",
          "Market/Fair Value\n( Rs. in Lacs)", "% to NAV", "YIELD"]


def _book(sheets: dict[str, list[list]]) -> bytes:
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for name, rows in sheets.items():
        ws = wb.create_sheet(name)
        for r in rows:
            ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _scheme(title: str, rows: list[list], pct_scale: float = 1.0) -> list[list]:
    return [
        ["XX001", f"{title} (An open ended equity scheme)", None, None, None, None, None, "Index"],
        [None, "Monthly Portfolio Statement as on October 31,2026"],
        [],
        HEADER,
        [None, None, "Equity & Equity related"],
        [None, None, "(a) Listed / awaiting listing on Stock Exchanges"],
        *[[None, isin, name, ind, 100, mv, pct * pct_scale if isinstance(pct, float) else pct]
          for isin, name, ind, mv, pct in rows],
        [None, None, "Subtotal", None, None, 1000, 0.9 * pct_scale],
        [None, None, "Money Market Instruments"],
        [None, "INE000CD0001", "Demo Bank CD**", "CRISIL A1+", 10, 50, 0.05 * pct_scale],
        [None, None, "Triparty Repo", None, None, 40, 0.04 * pct_scale],
        [None, None, "Net Current Assets", None, None, 10, 0.01 * pct_scale],
        [None, None, "GRAND TOTAL", None, None, 1100, 1 * pct_scale],
        [None, "INE999Z01011", "Should be ignored after grand total", "x", 1, 1, 0.5],
    ]


EQUITY = [
    ("INE000A01011", "Alpha Bank Limited", "Banks", 500, 0.5),
    ("INE000B01011", "Beta Tech Limited", "IT - Software", 300, 0.3),
    ("INE000C01011", "Gamma Power Limited", "Power", 100, "$0.00%"),
    ("INE000A01011", "Alpha Bank Limited", "Banks", 100, 0.1),  # listed twice: merged
]


def test_parses_standard_sheet():
    data = _book({"Index": [["Scheme index"]], "SC": _scheme("DEMO SMALL CAP FUND", EQUITY)})
    (sp,) = parse_workbook(data)
    assert sp.scheme_title == "DEMO SMALL CAP FUND"
    assert sp.as_of == date(2026, 10, 31)
    by = {c.isin: c for c in sp.constituents}
    assert by["INE000A01011"].pct_nav == pytest.approx(0.6)  # 0.5 + 0.1 merged
    assert by["INE000C01011"].pct_nav == 0  # "$0.00%" = under 0.01%
    assert by["INE000A01011"].asset_type == "equity"
    assert by["INE000CD0001"].asset_type == "debt"
    assert by["INE000CD0001"].name == "Demo Bank CD"  # footnote stars stripped
    assert "INE999Z01011" not in by  # stops at GRAND TOTAL
    assert sp.covered_pct == pytest.approx(0.95)
    assert not sp.warnings


def test_percent_scale_is_normalised():
    rows = [(i, n, ind, mv, p) for i, n, ind, mv, p in EQUITY if isinstance(p, float)]
    (sp,) = parse_workbook(_book({"S": _scheme("DEMO FUND", rows, pct_scale=100)}))
    assert sp.covered_pct == pytest.approx(0.95)


def test_matching_ignores_case_plans_and_brackets():
    assert norm_scheme("ACME INDIA SMALL CAP FUND (An open ended scheme)") == norm_scheme(
        "Acme India Small Cap Fund"
    )
    assert norm_scheme("Acme Flexi Cap Fund - Direct Plan - Growth") == norm_scheme(
        "Acme Flexi Cap Fund"
    )
    (sp,) = parse_workbook(_book({"S": _scheme("DEMO SMALL CAP FUND", EQUITY)}))
    m = match_schemes([sp], {"INF000DEMO03": "Demo Small Cap Fund", "X": "Other Fund"})
    assert list(m) == ["INF000DEMO03"]


def test_foreign_isins_count_as_equity():
    rows = [
        ("INE000A01011", "Alpha Bank Limited", "Banks", 500, 0.5),
        ("US02079K3059", "Alphabet Inc A", "Computer Software ##", 300, 0.3),
    ]
    sheet = _scheme("DEMO FLEXI CAP FUND", rows)
    sheet.insert(7, [None, None, "Equity & Equity related Foreign Investments"])  # before Alphabet
    (sp,) = parse_workbook(_book({"S": sheet}))
    by = {c.isin: c for c in sp.constituents}
    assert by["US02079K3059"].asset_type == "equity"
    assert by["US02079K3059"].industry == "Computer Software"


def test_hdfc_style_labels_in_isin_column():
    """HDFC puts section labels under the ISIN column, and writes 1.21 for 1.21%."""
    rows = [
        ["HDFC Demo Liquid Fund (An Open ended Liquid Scheme)"],
        ["Portfolio as on 31-Oct-2026"],
        [],
        ["ISIN", "Coupon (%)", "Name Of the Instrument", "Industry+ /Rating", "Quantity",
         "Market/ Fair Value (Rs. in Lacs.)", "% to NAV"],
        ["DEBT INSTRUMENTS"],
        ["(a) Listed / awaiting listing on Stock Exchanges"],
        ["Government Securities (Central/State)"],
        ["IN0020210186", 5.74, "5.74% GOI MAT 151126", "Sovereign", 1, 100, 60.0],
        ["MONEY MARKET INSTRUMENTS"],
        ["Certificate Of Deposit (CD)"],
        ["INE000CD0001", None, "Demo Bank CD^", "CARE A1+", 1, 50, 35.0],
        ["Net Current Assets", None, None, None, None, 8, 5.0],
        ["Grand Total", None, None, None, None, 158, 100.0],
    ]
    (sp,) = parse_workbook(_book({"HDFCLI": rows}))
    assert sp.scheme_title == "HDFC Demo Liquid Fund"
    assert sp.as_of == date(2026, 10, 31)
    assert {c.asset_type for c in sp.constituents} == {"debt"}
    assert sp.covered_pct == pytest.approx(0.95)


def test_kotak_style_isin_code_header_and_qualifier_labels():
    rows = [
        ["Portfolio of Kotak Demo Liquid Fund as on 30-Nov-2026"],
        ["Name of Instrument", "ISIN Code", "Rating", "Yield*", "Quantity",
         "Market Value (Rs.in Lacs)", "% to Net Assets"],
        ["Debt Instruments"],
        ["Debentures and Bonds"],
        ["Listed/Awaiting listing on Stock Exchange"],  # qualifier: stays debt
        ["DEMO FINANCE LTD.**", "INE000DB0001", "CRISIL AAA", 7.5, 10, 100, 0.6],
        ["Total", None, None, None, None, 100, 0.6],
    ]
    (sp,) = parse_workbook(_book({"LIQ": rows}))
    assert sp.scheme_title == "Kotak Demo Liquid Fund"
    assert sp.as_of == date(2026, 11, 30)
    (c,) = sp.constituents
    assert (c.isin, c.name, c.asset_type) == ("INE000DB0001", "DEMO FINANCE LTD.", "debt")


def test_kotak_merged_header_name_column():
    rows = [
        [None, None, "Portfolio of Kotak Demo Index Fund as on 31-Oct-2026"],
        ["Name of Instrument", None, None, "ISIN Code", "Industry", "Yield", "Quantity",
         "Market Value (Rs.in Lacs)", "% to Net Assets"],
        ["Equity & Equity related"],
        [None, "Listed/Awaiting listing on Stock Exchange"],
        [None, " ", "Demo Labs Ltd.", "INE000A01011", "Pharmaceuticals", None, 10, 70.0, 5.24],
    ]
    (sp,) = parse_workbook(_book({"NNF": rows}))
    (c,) = sp.constituents
    assert (c.name, c.asset_type) == ("Demo Labs Ltd.", "equity")
