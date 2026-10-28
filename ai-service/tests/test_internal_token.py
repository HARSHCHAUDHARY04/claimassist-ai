from fastapi.testclient import TestClient

import app.main as main


def _client(monkeypatch, token):
    monkeypatch.setattr(main, "INTERNAL_TOKEN", token)
    return TestClient(main.app)


def test_ai_routes_reject_missing_or_wrong_token(monkeypatch):
    client = _client(monkeypatch, "s3cret")
    assert client.get("/ai/denial-codes/MED-NEC").status_code == 401
    assert client.get("/ai/denial-codes/MED-NEC", headers={"x-internal-token": "nope"}).status_code == 401


def test_ai_routes_accept_correct_token(monkeypatch):
    client = _client(monkeypatch, "s3cret")
    res = client.get("/ai/denial-codes/MED-NEC", headers={"x-internal-token": "s3cret"})
    assert res.status_code == 200


def test_health_stays_open(monkeypatch):
    client = _client(monkeypatch, "s3cret")
    assert client.get("/health").status_code == 200


def test_no_token_configured_means_open(monkeypatch):
    client = _client(monkeypatch, "")
    assert client.get("/ai/denial-codes/MED-NEC").status_code == 200
