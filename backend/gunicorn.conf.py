"""Gunicorn configuration for the NEXUS FastAPI backend (production).

All values can be overridden via environment variables so the same image works
in docker-compose, CI smoke tests and production.
Docs: https://docs.gunicorn.org/en/stable/settings.html
"""
import multiprocessing
import os


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


# Server socket
bind = os.environ.get("GUNICORN_BIND", f"0.0.0.0:{_int_env('PORT', 8000)}")
backlog = 2048

# Worker processes
workers = _int_env("WEB_CONCURRENCY", min(multiprocessing.cpu_count() * 2 + 1, 4))
worker_class = "uvicorn.workers.UvicornWorker"
worker_connections = 1000
timeout = _int_env("GUNICORN_TIMEOUT", 120)
graceful_timeout = 30
keepalive = 5
max_requests = 5000
max_requests_jitter = 500
worker_tmp_dir = "/dev/shm"

# Security
limit_request_line = 4096
limit_request_fields = 100
limit_request_field_size = 8190

# Server mechanics
daemon = False
umask = 0o022
forwarded_allow_ips = os.environ.get("FORWARDED_ALLOW_IPS", "*")

# Logging
accesslog = "-"
access_log_format = '%(h)s %(l)s %(u)s %(t)s "%(r)s" %(s)s %(b)s "%(f)s" "%(a)s" %(L)s'
errorlog = "-"
loglevel = os.environ.get("LOG_LEVEL", "info").lower()

# Process naming
proc_name = "nexus-backend"


# Server hooks
def when_ready(server):
    server.log.info("NEXUS backend ready; spawning %s workers", workers)


def post_fork(server, worker):
    server.log.info("Worker spawned (pid: %s)", worker.pid)


def pre_fork(server, worker):
    pass


def pre_exec(server):
    server.log.info("Forked child, re-executing.")


def worker_int(worker):
    worker.log.info("worker received INT or QUIT signal")


def worker_abort(worker):
    worker.log.info("worker received SIGABRT signal")
