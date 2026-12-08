"""normalize() tests use fake casparser-shaped objects: no real statements in the repo."""

from datetime import date
from decimal import Decimal
from types import SimpleNamespace as NS

from sunday_worker.cas_import import normalize
from sunday_worker.models import Source, TxnKind

PII = ["Test Person", "ABCDE1234F", "test@example.com", "9999999999", "12345678/90"]


def _cams():
    return NS(
        file_type="CAMS",
        cas_type="DETAILED",
        statement_period=NS(to="30-Nov-2026"),
        parse_warnings=[],
        investor_info=NS(name=PII[0], email=PII[2], mobile=PII[3], address="x"),
        folios=[
            NS(
                folio=PII[4],
                amc="Demo AMC",
                PAN=PII[1],
                schemes=[
                    NS(
                        scheme="Demo Fund - Direct Growth",
                        isin="INF000DEMO01",
                        amfi="100001",
                        close="10.5",
                        valuation=NS(nav="110", value="1155", cost="1000"),
                        transactions=[
                            NS(date=date(2026, 1, 5), type="PURCHASE_SIP", amount="1000",
                               units="10.5", nav="95.2"),
                            NS(date=date(2026, 1, 5), type="STAMP_DUTY_TAX", amount="0.05",
                               units=None, nav=None),
                        ],
                    )
                ],
            )
        ],
    )


def test_cams_normalizes_and_maps_transactions():
    p = normalize(_cams())
    assert p.as_of == date(2026, 11, 30)
    assert p.sources == [Source.CAMS]
    (h,) = p.funds
    assert h.value == Decimal(1155)
    assert [t.kind for t in h.transactions] == [TxnKind.SIP, TxnKind.TAX]


def test_no_pii_survives():
    dumped = normalize(_cams()).model_dump_json()
    for secret in PII:
        assert secret not in dumped


def test_cdsl_equities_and_demat_funds():
    cas = NS(
        file_type="CDSL",
        statement_period=NS(to="30-Nov-2026"),
        parse_warnings=[],
        accounts=[
            NS(
                name="CDSL Demat Account",
                dp_id="12081600",
                client_id="00000001",
                equities=[NS(isin="INE000DEMO01", symbol="DEMO", exchange="NSE", name="Demo Ltd",
                             num_shares="5", price="100", value="500")],
                mutual_funds=[NS(isin="INF000DEMO02", amfi=None, name="Demo Coin Fund",
                                 balance="3", nav="50", value="150", total_cost="120")],
            )
        ],
    )
    p = normalize(cas)
    assert p.total_value == Decimal(650)
    assert p.funds[0].held_via == Source.CDSL
    assert "12081600" not in p.model_dump_json()


def test_summary_cas_warns_about_missing_history():
    cas = _cams()
    cas.cas_type = "SUMMARY"
    assert any("SUMMARY CAS" in w for w in normalize(cas).warnings)
