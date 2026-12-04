"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(url: str) -> str:
    """Normalize standard postgres:// or postgresql:// URIs to SQLAlchemy's psycopg v3 dialect."""
    cleaned = url.strip()
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    return cleaned


class Settings(BaseSettings):
    """Runtime settings for PS-Cafe-Pro backend."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    DATABASE_URL: str = "sqlite:///./ps_cafe_dev.db"
    JWT_SECRET: str = "dev-local-secret-change-in-production-32chars"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    COOKIE_SECURE: bool = False

    DEFAULT_CURRENCY: str = "EGP"
    BILLING_ROUNDING_MINUTES: int = 1
    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:8000"
    STATIC_DIR: str = ""

    # "development" keeps the demo credentials usable locally; "production" disables
    # every well-known demo password at login and rotates/disables seeded demo accounts.
    APP_ENV: str = "development"

    SEED_DEMO_DATA: bool = True
    DEFAULT_OWNER_USERNAME: str = "owner"
    DEFAULT_OWNER_PASSWORD: str = "owner123"
    SUPERADMIN_USERNAME: str = "superadmin"
    SUPERADMIN_PASSWORD: str = "superadmin123"
    DEMO_MANAGER_PASSWORD: str = "manager123"
    DEMO_CASHIER_PASSWORD: str = "cashier123"
    DB_POOL_SIZE: int = 3
    DB_MAX_OVERFLOW: int = 3

    @property
    def is_production(self) -> bool:
        return self.APP_ENV.strip().lower() in {"production", "prod"}

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def sqlalchemy_database_url(self) -> str:
        return normalize_database_url(self.DATABASE_URL)


@lru_cache
def get_settings() -> Settings:
    return Settings()
