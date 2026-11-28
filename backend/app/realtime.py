"""In-process WebSocket broadcaster for live floor updates."""

from typing import Any

from fastapi import WebSocket


class FloorConnectionManager:
    """Manages active WebSocket connections and broadcasts floor state events."""

    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        self._connections.discard(websocket)

    async def broadcast(
        self,
        event: str,
        *,
        device_id: str | None = None,
        session_id: str | None = None,
        payload: dict[str, Any] | None = None,
    ) -> None:
        message = {
            "event": event,
            "device_id": device_id,
            "session_id": session_id,
            "payload": payload or {},
        }
        stale: list[WebSocket] = []
        for ws in list(self._connections):
            try:
                await ws.send_json(message)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self._connections.discard(ws)


floor_ws_manager = FloorConnectionManager()
