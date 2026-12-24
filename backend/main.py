"""FastAPI entrypoint: `uvicorn main:app`."""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router, ws_router
from app.core.config import settings
from app.core.exceptions import register_exception_handlers


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield


def create_app() -> FastAPI:
    application = FastAPI(title=settings.project_name, version=settings.version, lifespan=lifespan)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(application)
    application.include_router(api_router, prefix=settings.api_v1_prefix)
    application.include_router(ws_router, prefix=settings.api_v1_prefix)

    @application.get("/health", tags=["health"])
    async def health() -> dict:
        return {"status": "ok", "service": settings.project_name, "version": settings.version}

    return application


app = create_app()
