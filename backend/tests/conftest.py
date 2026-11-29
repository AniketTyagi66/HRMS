import os
import tempfile

_tmp = tempfile.mkdtemp()
os.environ.update(
    ENVIRONMENT="test",
    DATABASE_URL=f"sqlite:///{_tmp}/test.db",
    UPLOAD_DIR=f"{_tmp}/uploads",
    ANTHROPIC_API_KEY="",
    VOYAGE_API_KEY="",
    LLM_PROVIDER="anthropic",  # a local Ollama must not change test behaviour
    EMBEDDINGS_PROVIDER="none",
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:  # lifespan creates tables and seeds demo data
        yield c


def _login(client, email):
    r = client.post("/api/auth/login", json={"email": email, "password": "Demo@1234"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="session")
def admin(client):
    return _login(client, "admin@nexus.io")


@pytest.fixture(scope="session")
def hr_user(client):
    return _login(client, "hr@nexus.io")


@pytest.fixture(scope="session")
def manager(client):
    return _login(client, "manager@nexus.io")


@pytest.fixture(scope="session")
def employee(client):
    return _login(client, "employee@nexus.io")
