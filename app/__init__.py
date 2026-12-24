"""Root-level alias package for the backend application.

The real code lives in ``backend/app``. This shim makes ``import app.*`` resolve
to it regardless of whether the repo root or ``backend/`` is on ``sys.path``
(a stray root-level ``app.py`` would otherwise shadow the package).
"""
from pathlib import Path

_backend_app = Path(__file__).resolve().parent.parent / "backend" / "app"
if _backend_app.is_dir():
    __path__.append(str(_backend_app))  # type: ignore[name-defined]  # noqa: F821
