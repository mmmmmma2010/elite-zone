"""FastAPI application entrypoint, WebSocket floor hub, and static SPA server."""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.database import SessionLocal
from app.realtime import floor_ws_manager
from app.routers import auth, devices, finance, health, pos, public_qr, reports, sessions, shifts
from app.seed import seed_demo_data


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    if settings.SEED_DEMO_DATA:
        db = SessionLocal()
        try:
            seed_demo_data(db)
        finally:
            db.close()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="PS-Cafe-Pro API",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(devices.router)
    app.include_router(sessions.router)
    app.include_router(pos.router)
    app.include_router(public_qr.router)
    app.include_router(shifts.router)
    app.include_router(finance.router)
    app.include_router(reports.router)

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
                return FileResponse(str(static_path / "index.html"))

    return app


app = create_app()
