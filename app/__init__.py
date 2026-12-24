"""Root-level alias package for the backend application.

The real code lives in ``backend/app``. This shim makes ``import app.*`` resolve
to it regardless of whether the repo root or ``backend/`` is on ``sys.path``
(a stray root-level ``app.py`` would otherwise shadow the package).

``create_app`` / ``app`` are exposed lazily (PEP 562) so importing this package
never pulls in FastAPI unless the factory is actually requested.
"""
import importlib.util
import sys
from pathlib import Path

_backend_dir = Path(__file__).resolve().parent.parent / "backend"
_backend_app = _backend_dir / "app"
if _backend_app.is_dir():
    __path__.append(str(_backend_app))  # type: ignore[name-defined]  # noqa: F821

_main_module = None


def _load_main():
    global _main_module
    if _main_module is None:
        spec = importlib.util.spec_from_file_location("_backend_main", _backend_dir / "main.py")
        if spec is None or spec.loader is None:  # pragma: no cover
            raise ImportError("backend/main.py not found")
        module = importlib.util.module_from_spec(spec)
        sys.modules["_backend_main"] = module
        spec.loader.exec_module(module)
        _main_module = module
    return _main_module


def __getattr__(name: str):
    if name in ("create_app", "app"):
        return getattr(_load_main(), name)
    raise AttributeError(f"module 'app' has no attribute {name!r}")
