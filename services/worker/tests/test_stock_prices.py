from datetime import date
from decimal import Decimal

from sunday_worker.stock_prices import latest, parse_bhavcopy

HEADER = ("TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,"
          "StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric")


def _file(day: str, rows: list[tuple[str, str, str, str]]) -> str:
    lines = [HEADER] + [
        f"{day},{day},CM,BSE,{kind},1,{isin},{sym},A,,,,,{sym} LTD,1,1,1,{close},1,1" for kind, isin, sym, close in rows
    ]
    return "﻿" + "\n".join(lines) + "\n"


def test_parse_keeps_equities_with_a_price():
    text = _file("2026-12-08", [
        ("STK", "INE000DEMO01", "DEMOBANK", "1640.50"),
        ("STK", "INE000DEMO02", "ZERO", "0"),          # no trade: skipped
        ("FUT", "INE000DEMO03", "DEMOFUT", "99.00"),   # not a stock
        ("STK", "", "NOISIN", "10"),
    ])
    rows = parse_bhavcopy(text)
    assert list(rows) == ["INE000DEMO01"]
    r = rows["INE000DEMO01"]
    assert (r.symbol, r.close, r.date) == ("DEMOBANK", Decimal("1640.50"), date(2026, 12, 8))


def test_latest_steps_back_over_holidays():
    asked = []

    def fetch(day):
        asked.append(day)
        return _file("2026-12-04", [("STK", "INE000DEMO01", "DEMOBANK", "1600")]) if day == date(2026, 12, 4) else None

    rows = latest(today=date(2026, 12, 6), fetch=fetch)  # Sunday -> Saturday -> Friday
    assert asked == [date(2026, 12, 6), date(2026, 12, 5), date(2026, 12, 4)]
    assert rows["INE000DEMO01"].close == Decimal(1600)


def test_latest_gives_up_after_a_week():
    assert latest(today=date(2026, 12, 8), max_back=3, fetch=lambda d: None) == {}
