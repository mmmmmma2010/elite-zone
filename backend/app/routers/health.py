"""Health check endpoint."""

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db

router = APIRouter(prefix="/api/v1", tags=["health"])


@router.get("/health")
@router.head("/health", include_in_schema=False)
def health_check(db: Session = Depends(get_db)) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "connected"}


@router.get("/health/live")
@router.head("/health/live", include_in_schema=False)
def liveness_check() -> dict[str, str]:
    """Lightweight liveness probe that does not wake serverless databases."""
    return {"status": "alive"}
