"""Any holdings statement PDF -> Portfolio: the depository/registrar CAS first, then a
broker's own demat statement (dp_statement.py). Both strip PII at the boundary."""

from __future__ import annotations

import io

from . import cas_import, dp_statement
from .models import Portfolio


def read_statement(pdf: bytes, password: str) -> Portfolio:
    try:
        return cas_import.import_cas_file(io.BytesIO(pdf), password)
    except Exception as cas_error:  # noqa: BLE001 - casparser raises many types
        try:
            return dp_statement.read_demat_statement(pdf, password)
        except dp_statement.NotADematStatement:
            raise cas_error from None
