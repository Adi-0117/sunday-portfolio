from datetime import date

import pytest

from sunday_worker.xirr import xirr


def test_single_year_ten_percent():
    r = xirr([(date(2025, 1, 1), -1000), (date(2026, 1, 1), 1100)])
    assert r == pytest.approx(0.10, abs=1e-6)


def test_matches_spreadsheet_reference():
    # Classic XIRR example; spreadsheet XIRR gives 0.373362535
    flows = [
        (date(2008, 1, 1), -10000),
        (date(2008, 3, 1), 2750),
        (date(2008, 10, 30), 4250),
        (date(2009, 2, 15), 3250),
        (date(2009, 4, 1), 2750),
    ]
    assert xirr(flows) == pytest.approx(0.373362535, abs=1e-6)


def test_sip_flat_nav_is_zero_return():
    flows = [(date(2025, m, 5), -1000) for m in range(1, 13)]
    flows.append((date(2025, 12, 31), 12000))
    assert xirr(flows) == pytest.approx(0.0, abs=1e-6)


def test_negative_return():
    r = xirr([(date(2025, 1, 1), -1000), (date(2026, 1, 1), 800)])
    assert r == pytest.approx(-0.20, abs=1e-6)


@pytest.mark.parametrize(
    "flows",
    [
        [],
        [(date(2025, 1, 1), -1000)],
        [(date(2025, 1, 1), -1000), (date(2025, 6, 1), -500)],
    ],
)
def test_undefined(flows):
    assert xirr(flows) is None


def test_short_holding_reports_absolute_not_annualised():
    from sunday_worker.analytics import returns_from_flows

    flows = [(date(2026, 7, 1), -1000.0), (date(2026, 12, 1), 1060.0)]
    r = returns_from_flows(flows, date(2026, 12, 1))
    assert r is not None and not r.annualised
    assert r.value == pytest.approx(0.06)


def test_long_holding_reports_xirr():
    from sunday_worker.analytics import returns_from_flows

    flows = [(date(2025, 1, 1), -1000.0), (date(2026, 1, 1), 1100.0)]
    r = returns_from_flows(flows, date(2026, 1, 1))
    assert r is not None and r.annualised
    assert r.value == pytest.approx(0.10, abs=1e-6)
