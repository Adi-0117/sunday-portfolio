"""Open (and seal) small secrets stored by the web app: AES-256-GCM with SUNDAY_DATA_KEY.

Same format as apps/web/src/lib/sealed.ts: "v1." + base64url(nonce[12] | ciphertext | tag[16]),
with the purpose ("gmail-token", "pan") as associated data. Opened values live only in
memory for the length of one sync; they are never logged or written anywhere.
"""

from __future__ import annotations

import base64
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class NoKey(RuntimeError):
    pass


def data_key() -> bytes:
    try:
        key = base64.b64decode(os.environ.get("SUNDAY_DATA_KEY", ""), validate=True)
    except ValueError:
        key = b""
    if len(key) != 32:
        raise NoKey("SUNDAY_DATA_KEY is not set (32 random bytes, base64)")
    return key


def _b64url_decode(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def seal(plain: str, purpose: str, key: bytes) -> str:
    nonce = os.urandom(12)
    body = AESGCM(key).encrypt(nonce, plain.encode(), purpose.encode())  # ciphertext | tag
    return "v1." + base64.urlsafe_b64encode(nonce + body).rstrip(b"=").decode()


def unseal(box: str, purpose: str, key: bytes) -> str | None:
    if not box.startswith("v1."):
        return None
    try:
        raw = _b64url_decode(box[3:])
        if len(raw) < 28:
            return None
        return AESGCM(key).decrypt(raw[:12], raw[12:], purpose.encode()).decode()
    except (InvalidTag, ValueError):
        return None
