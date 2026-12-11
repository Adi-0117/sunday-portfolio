import base64

import pytest

from sunday_worker import sealed

KEY = bytes([7]) * 32  # dummy key; ABCDE1234F is the standard sample PAN


def test_opens_what_the_web_app_sealed():
    box = "v1.Oly6FerEJN2m2717pJB2UIVoO_PAfwKAtlAkRgs7YT8oo8RiGdA"  # from apps/web sealed.test.ts
    assert sealed.unseal(box, "pan", KEY) == "ABCDE1234F"
    assert sealed.unseal(box, "gmail-token", KEY) is None
    assert sealed.unseal(box, "pan", bytes([8]) * 32) is None


def test_round_trip_and_tampering():
    box = sealed.seal("token-123", "gmail-token", KEY)
    assert sealed.unseal(box, "gmail-token", KEY) == "token-123"
    assert sealed.unseal(box[:-2] + ("AA" if box[-2:] != "AA" else "BB"), "gmail-token", KEY) is None
    assert sealed.unseal("nope", "gmail-token", KEY) is None


def test_key_must_be_32_bytes(monkeypatch):
    monkeypatch.setenv("SUNDAY_DATA_KEY", base64.b64encode(b"x" * 16).decode())
    with pytest.raises(sealed.NoKey):
        sealed.data_key()
    monkeypatch.setenv("SUNDAY_DATA_KEY", base64.b64encode(KEY).decode())
    assert sealed.data_key() == KEY
