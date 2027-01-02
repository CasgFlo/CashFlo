"""One server and one throwaway database for all API tests: the database client belongs to one event loop."""
import os
import sys
import uuid

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["DB_NAME"] = f"cashflo_test_{uuid.uuid4().hex[:8]}"
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key")


@pytest.fixture(scope="session")
def client():
    if not os.environ.get("MONGO_URL"):
        pytest.skip("MONGO_URL not set")
    from fastapi.testclient import TestClient

    import server

    with TestClient(server.app) as c:
        yield c
        c.portal.call(server.client.drop_database, os.environ["DB_NAME"])
