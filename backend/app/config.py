"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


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

    SEED_DEMO_DATA: bool = True
    DEFAULT_OWNER_USERNAME: str = "owner"
    DEFAULT_OWNER_PASSWORD: str = "owner123"

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
