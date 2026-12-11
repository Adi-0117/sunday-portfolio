from datetime import date
from decimal import Decimal

from sunday_worker.sip_estimate import MAX_AHEAD, Sip, detect, due_dates

D = Decimal


def rows(*dates, amount="1000"):
    return [(d, D(amount)) for d in dates]


def test_running_monthly_sip_is_detected_with_its_usual_day():
    sip = detect("X", rows(date(2026, 7, 13), date(2026, 8, 17), date(2026, 9, 16), date(2026, 10, 17),
                           date(2026, 11, 16)), today=date(2026, 12, 11))
    assert sip == Sip("X", 16, D("1000"), date(2026, 11, 16))


def test_one_month_or_a_stale_sip_is_not_a_running_sip():
    assert detect("X", rows(date(2026, 11, 16)), today=date(2026, 12, 11)) is None
    assert detect("X", rows(date(2026, 11, 2), date(2026, 11, 20)), today=date(2026, 12, 11)) is None  # same month
    assert detect("X", rows(date(2026, 8, 16), date(2026, 9, 16)), today=date(2026, 12, 11)) is None  # stopped


def test_latest_amount_is_used_after_a_step_up():
    sip = detect("X", [(date(2026, 10, 16), D("1000")), (date(2026, 11, 16), D("1500"))], today=date(2026, 12, 1))
    assert sip.amount == D("1500")


def test_due_dates_come_after_the_statement_and_stop_at_today():
    sip = Sip("X", 16, D("1000"), date(2026, 11, 16))
    assert due_dates(sip, after=date(2026, 12, 8), today=date(2026, 12, 11), confirmed=[]) == []
    assert due_dates(sip, after=date(2026, 12, 8), today=date(2026, 12, 20), confirmed=[]) == [date(2026, 12, 16)]


def test_a_month_the_statement_already_covers_is_never_estimated():
    # The statement runs to 20 Dec and shows no December instalment: it didn't happen.
    sip = Sip("X", 16, D("1000"), date(2026, 11, 16))
    assert due_dates(sip, after=date(2026, 12, 20), today=date(2027, 1, 20), confirmed=[]) == [date(2027, 1, 16)]


def test_estimates_are_capped_so_a_stopped_sip_cannot_drift():
    sip = Sip("X", 16, D("1000"), date(2026, 11, 16))
    got = due_dates(sip, after=date(2026, 11, 20), today=date(2027, 6, 1), confirmed=[])
    assert len(got) == MAX_AHEAD == 2
    assert got == [date(2026, 12, 16), date(2027, 1, 16)]


def test_a_real_purchase_near_the_due_date_wins():
    # Coin SIPs arrive at each Zerodha refresh; never count them twice.
    sip = Sip("X", 16, D("1000"), date(2026, 11, 16))
    assert due_dates(sip, after=date(2026, 11, 20), today=date(2026, 12, 31), confirmed=[date(2026, 12, 18)]) == []


def test_short_months_clamp_the_day():
    sip = Sip("X", 31, D("1000"), date(2027, 1, 31))
    assert due_dates(sip, after=date(2027, 2, 1), today=date(2027, 3, 5), confirmed=[]) == [date(2027, 2, 28)]
