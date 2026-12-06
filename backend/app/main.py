"""FastAPI entrypoint: mounts the API under /api and serves the built frontend."""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import db
from .config import settings
from .errors import UserFacingError
from .routers import coach, health, jams, playlists, profiles, settings as settings_router, songs, voice
from .services.coach import takes as coach_takes
from .services.pipeline import pipeline


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    pipeline.start()
    coach_takes.resume_pending()
    yield
    pipeline.stop()


def create_app() -> FastAPI:
    app = FastAPI(title="Karaoke", lifespan=lifespan)
    app.include_router(health.router, prefix="/api")
    app.include_router(songs.router, prefix="/api")
    app.include_router(playlists.router, prefix="/api")
    app.include_router(voice.router, prefix="/api")
    app.include_router(profiles.router, prefix="/api")
    app.include_router(jams.router, prefix="/api")
    app.include_router(coach.router, prefix="/api")
    app.include_router(settings_router.router, prefix="/api")

    @app.exception_handler(UserFacingError)
    async def user_error(_: Request, exc: UserFacingError) -> JSONResponse:
        return JSONResponse({"detail": exc.message}, status_code=exc.status_code)

    dist = settings.frontend_dist
    if dist.exists():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):  # noqa: ANN202
            candidate = (dist / path).resolve()
            if path and candidate.is_file() and dist.resolve() in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(dist / "index.html")

    return app


app = create_app()


def run() -> None:
    import uvicorn

    uvicorn.run("app.main:app", host=settings.host, port=settings.port)


if __name__ == "__main__":
    run()
