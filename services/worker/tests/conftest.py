"""Shared fixtures."""

import os
from urllib.parse import urlparse

import psycopg
import pytest
from dotenv import load_dotenv

from sunday_worker.db import REPO_ROOT


@pytest.fixture
def conn():
    load_dotenv(REPO_ROOT / ".env")
    url = os.environ.get("DATABASE_URL", "")
    if urlparse(url).hostname not in {"localhost", "127.0.0.1"}:
        pytest.skip("needs the local database")
    try:
        c = psycopg.connect(url, connect_timeout=3)
    except psycopg.OperationalError:
        pytest.skip("local database not running")
    try:
        yield c
    finally:
        c.rollback()
        c.close()
