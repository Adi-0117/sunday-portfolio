"""Zerodha Kite Connect (Personal, free): refresh stock and Coin fund holdings on demand.

Flow (the web app drives it): Adi clicks "Refresh from Zerodha" -> Zerodha's own login page
(password + 2FA, typed by him) -> redirect back with a one-time request_token -> here:
exchange it for an access token, read holdings, today's trades, Coin fund holdings and
fund orders, then end the session. The access token is never stored; each refresh is
one login. Zerodha asks that the login itself is not automated, so it isn't.

PII boundary: responses carry folio numbers, order/trade IDs and user IDs. Only ISIN,
symbol, quantities, prices and dates leave `snapshot()` / `trade_log_entries()`. Folios
become salted hashes (as in cas_import); trade and order IDs become salted hashes used
only to drop duplicates in the trade log.
"""

from __future__ import annotations

import hashlib
import json
import os
import urllib.parse
import urllib.request
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from .cas_import import account_ref
from .models import EquityHolding, FundHolding, Portfolio, Source, Transaction, TxnKind

API = "https://api.kite.trade"
USER_AGENT = "sunday-portfolio/0.1 (personal portfolio tracker)"


class KiteError(RuntimeError):
    pass


def _call(method: str, path: str, *, token: str | None = None, form: dict | None = None,
          query: dict | None = None) -> object:
    api_key = os.environ["KITE_API_KEY"]
    url = API + path + (f"?{urllib.parse.urlencode(query)}" if query else "")
    data = urllib.parse.urlencode(form).encode() if form else None
    headers = {"X-Kite-Version": "3", "User-Agent": USER_AGENT}
    if token:
        headers["Authorization"] = f"token {api_key}:{token}"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read().decode("utf-8")).get("message", "")
        except (ValueError, AttributeError):
            msg = ""
        raise KiteError(f"Zerodha said {e.code} on {path}: {msg or e.reason}") from None
    if body.get("status") != "success":
        raise KiteError(f"Zerodha said no on {path}: {body.get('message', '')}")
    return body["data"]


def open_session(request_token: str) -> str:
    """One-time request token -> access token (good until ~6 AM; we end it right after use)."""
    api_key, secret = os.environ["KITE_API_KEY"], os.environ["KITE_API_SECRET"]
    checksum = hashlib.sha256(f"{api_key}{request_token}{secret}".encode()).hexdigest()
    data = _call("POST", "/session/token", form={"api_key": api_key, "request_token": request_token,
                                                  "checksum": checksum})
    return data["access_token"]  # the rest of the response (name, email, user ID) is ignored


def close_session(token: str) -> None:
    try:
        _call("DELETE", "/session/token", query={"api_key": os.environ["KITE_API_KEY"], "access_token": token})
    except KiteError:
        pass  # expires on its own the next morning anyway


def fetch_all(token: str) -> dict[str, list[dict]]:
    return {
        "holdings": _call("GET", "/portfolio/holdings", token=token) or [],
        "trades": _call("GET", "/trades", token=token) or [],
        "mf_holdings": _call("GET", "/mf/holdings", token=token) or [],
        "mf_orders": _call("GET", "/mf/orders", token=token) or [],
    }


def _d(x) -> Decimal:
    return Decimal(str(x or 0))


def _day(s: str | None, default: date) -> date:
    if not s:
        return default
    try:
        return datetime.fromisoformat(str(s)[:10]).date()
    except ValueError:
        return default


def _key(kind: str, raw_id: object) -> str:
    """A trade/order ID, salted and hashed: enough to drop duplicates, useless otherwise."""
    salt = os.environ.get("SUNDAY_ACCOUNT_SALT", "dev-only-salt-change-me")
    return hashlib.sha256(f"{salt}:{kind}:{raw_id}".encode()).hexdigest()[:16]


def snapshot(raw: dict[str, list[dict]], today: date) -> Portfolio:
    """Holdings right now: stocks (settled + unsettled shares) and Coin funds."""
    equities = []
    for h in raw["holdings"]:
        qty = _d(h.get("quantity")) + _d(h.get("t1_quantity"))
        if qty <= 0 or not h.get("isin"):
            continue
        px = _d(h.get("last_price")) or _d(h.get("close_price"))
        equities.append(EquityHolding(
            isin=h["isin"], symbol=h.get("tradingsymbol"), exchange=h.get("exchange"), name=h.get("tradingsymbol"),
            account_ref=account_ref("kite"), held_via=Source.KITE, quantity=qty, price=px,
            value=(qty * px).quantize(Decimal("0.01")), price_date=today,
            cost=(qty * _d(h.get("average_price"))).quantize(Decimal("0.01")),
        ))
    funds = []
    for f in raw["mf_holdings"]:
        units = _d(f.get("quantity"))
        if units <= 0 or not f.get("tradingsymbol"):
            continue
        nav = _d(f.get("last_price"))
        funds.append(FundHolding(
            isin=f["tradingsymbol"], scheme=f.get("fund") or f["tradingsymbol"],
            account_ref=account_ref(f.get("folio")), held_via=Source.KITE, units=units, nav=nav,
            value=(units * nav).quantize(Decimal("0.01")),
            cost=(units * _d(f.get("average_price"))).quantize(Decimal("0.01")),
            price_date=_day(f.get("last_price_date"), today),
        ))
    return Portfolio(as_of=today, sources=[Source.KITE], funds=funds, equities=equities)


def trade_log_entries(raw: dict[str, list[dict]], today: date, isin_of_symbol: dict[str, str]) -> list[dict]:
    """Today's stock trades and the last week's completed fund orders, PII-free."""
    out = []
    for t in raw["trades"]:
        sym = t.get("tradingsymbol", "")
        isin = isin_of_symbol.get(sym)
        qty = _d(t.get("quantity", t.get("filled")))
        px = _d(t.get("average_price"))
        if not isin or qty <= 0:
            continue
        out.append({
            "key": _key("trade", f"{t.get('exchange')}:{t.get('trade_id')}"), "asset": "stock", "isin": isin,
            "symbol": sym, "date": _day(t.get("fill_timestamp") or t.get("exchange_timestamp"), today).isoformat(),
            "kind": "buy" if t.get("transaction_type") == "BUY" else "sell",
            "units": str(qty), "price": str(px), "amount": str((qty * px).quantize(Decimal("0.01"))),
        })
    for o in raw["mf_orders"]:
        if o.get("status") != "COMPLETE" or _d(o.get("quantity")) <= 0:
            continue
        units, nav = _d(o.get("quantity")), _d(o.get("average_price"))
        amount = _d(o.get("amount")) or (units * nav)
        out.append({
            "key": _key("mf", o.get("order_id")), "asset": "fund", "isin": o.get("tradingsymbol"),
            "symbol": None, "date": _day(o.get("exchange_timestamp") or o.get("order_timestamp"), today).isoformat(),
            "kind": ("sip" if o.get("variety") in ("sip", "amc_sip") else "buy")
            if o.get("transaction_type") == "BUY" else "sell",
            "units": str(units), "price": str(nav), "amount": str(amount.quantize(Decimal("0.01"))),
        })
    return out


def append_log(path: Path, entries: list[dict]) -> int:
    """Add new entries to the trade log (JSON lines); returns how many were new."""
    seen = set()
    if path.exists():
        seen = {json.loads(line)["key"] for line in path.read_text("utf-8").splitlines() if line.strip()}
    new = [e for e in entries if e["key"] not in seen]
    if new:
        with path.open("a", encoding="utf-8", newline="\n") as f:
            for e in new:
                f.write(json.dumps(e) + "\n")
    return len(new)


def read_log(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text("utf-8").splitlines() if line.strip()]


def log_transactions(entries: list[dict], asset: str) -> dict[str, list[Transaction]]:
    out: dict[str, list[Transaction]] = {}
    for e in entries:
        if e["asset"] != asset:
            continue
        out.setdefault(e["isin"], []).append(Transaction(
            date=date.fromisoformat(e["date"]), kind=TxnKind(e["kind"]),
            amount=Decimal(e["amount"]), units=Decimal(e["units"]), price=Decimal(e["price"]),
        ))
    return out


def stock_log(entries: list[dict]) -> dict[str, list[Transaction]]:
    """Stock trades from the log. Kite and contract notes can both report the same trade, so
    each source is counted separately and combined as a multiset union (counted once)."""
    from .merge import union

    kite = log_transactions([e for e in entries if e.get("source") != "contract_note"], "stock")
    notes = log_transactions([e for e in entries if e.get("source") == "contract_note"], "stock")
    return {isin: union(kite.get(isin, []), notes.get(isin, [])) for isin in kite.keys() | notes.keys()}
