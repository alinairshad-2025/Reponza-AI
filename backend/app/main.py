import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import config, db
from app.routers import auth, practice, projects, qa

logging.basicConfig(level=logging.INFO, format="%(levelname)s [%(name)s] %(message)s")

app = FastAPI(title="Reponza AI", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.FRONTEND_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

db.init()

if config.TRUST_PROXY:
    from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

    app.add_middleware(ProxyHeadersMiddleware, trusted_hosts="*")

if config.DATABASE_URL and not config.AUTH_SECRET:
    import logging

    logging.getLogger("reponza").warning(
        "AUTH_SECRET is not set. On a host whose disk is wiped, a new secret is made at every start "
        "and everybody is signed out. Set AUTH_SECRET to a long random value."
    )


@app.middleware("http")
async def safe_headers(request, call_next):
    """Tell browsers not to guess file types, not to put this API in a frame, and not to leak the page address."""
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Cache-Control", "no-store")
    return response

app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(qa.router)
app.include_router(practice.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}
