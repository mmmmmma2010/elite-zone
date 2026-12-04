"""FastAPI application entrypoint, security headers, WebSocket floor hub, and static SPA server."""

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.database import SessionLocal
from app.realtime import floor_ws_manager
from app.routers import (
    auth,
    devices,
    finance,
    health,
    offline,
    platform,
    pos,
    promotions_rewards,
    public_qr,
    reports,
    sessions,
    shifts,
)
from app.routers import (
    settings as settings_router,
)
from app.seed import harden_default_credentials, seed_demo_data

logger = logging.getLogger("ps_cafe_pro")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    if settings.COOKIE_SECURE and settings.JWT_SECRET.startswith("dev-local-secret"):
        logger.warning("COOKIE_SECURE is true while using a default JWT_SECRET; rotate JWT_SECRET in production.")
    if settings.SEED_DEMO_DATA:
        db = SessionLocal()
        try:
            seed_demo_data(db)
        finally:
            db.close()
    if settings.is_production:
        db = SessionLocal()
        try:
            for action in harden_default_credentials(db):
                logger.warning("Demo credential hardening: %s", action)
        except Exception:  # never block startup on hardening
            logger.exception("Failed to harden default demo credentials")
        finally:
            db.close()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="PS-Cafe-Pro API",
        version="2.0.0",
        lifespan=lifespan,
    )

    @app.middleware("http")
    async def security_headers_middleware(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=()")
        response.headers.setdefault("Content-Security-Policy", "frame-ancestors 'self'")
        if request.url.path.startswith("/assets/") and response.status_code == 200:
            response.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")
        return response

    app.add_middleware(GZipMiddleware, minimum_size=500)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(settings_router.router)
    app.include_router(devices.router)
    app.include_router(promotions_rewards.router)
    app.include_router(sessions.router)
    app.include_router(pos.router)
    app.include_router(public_qr.router)
    app.include_router(shifts.router)
    app.include_router(finance.router)
    app.include_router(reports.router)
    app.include_router(offline.router)
    app.include_router(platform.router)

    @app.websocket("/ws/floor")
    async def websocket_floor(websocket: WebSocket) -> None:
        await floor_ws_manager.connect(websocket)
        try:
            while True:
                await websocket.receive_text()
        except WebSocketDisconnect:
            floor_ws_manager.disconnect(websocket)

    if settings.STATIC_DIR:
        static_path = Path(settings.STATIC_DIR)
        if static_path.exists():
            assets_dir = static_path / "assets"
            if assets_dir.exists():
                app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

            @app.get("/{full_path:path}", include_in_schema=False)
            def serve_spa(full_path: str):
                candidate = static_path / full_path
                if full_path and candidate.is_file():
                    return FileResponse(str(candidate))
                return FileResponse(str(static_path / "index.html"), headers={"Cache-Control": "no-cache"})

    return app


app = create_app()
