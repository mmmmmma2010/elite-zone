"""Deployment readiness tests: DB URL normalization, GET/HEAD health probes, and GZip compression."""

from fastapi.testclient import TestClient

from app.config import normalize_database_url


def test_normalize_database_url_dialects() -> None:
    assert normalize_database_url("  postgres://user:pass@ep.neon.tech/db?sslmode=require  ") == (
        "postgresql+psycopg://user:pass@ep.neon.tech/db?sslmode=require"
    )
    assert normalize_database_url("postgresql://user:pass@ep.neon.tech/db?sslmode=require") == (
        "postgresql+psycopg://user:pass@ep.neon.tech/db?sslmode=require"
    )
    assert normalize_database_url("postgresql+psycopg://user:pass@db:5432/pscafepro") == (
        "postgresql+psycopg://user:pass@db:5432/pscafepro"
    )
    assert normalize_database_url("sqlite:///./ps_cafe_dev.db") == "sqlite:///./ps_cafe_dev.db"


def test_health_and_liveness_get_and_head(client: TestClient) -> None:
    r_db_get = client.get("/api/v1/health")
    assert r_db_get.status_code == 200
    assert r_db_get.json() == {"status": "ok", "database": "connected"}

    r_db_head = client.head("/api/v1/health")
    assert r_db_head.status_code == 200

    r_live_get = client.get("/api/v1/health/live")
    assert r_live_get.status_code == 200
    assert r_live_get.json() == {"status": "alive"}

    r_live_head = client.head("/api/v1/health/live")
    assert r_live_head.status_code == 200


def test_gzip_compression_enabled_for_large_responses(client: TestClient) -> None:
    resp = client.get("/openapi.json", headers={"Accept-Encoding": "gzip"})
    assert resp.status_code == 200
    assert resp.headers.get("content-encoding") == "gzip"
