"""ASGI entrypoint.

Run from the server directory:

    python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
"""

from fastapi import FastAPI

from app.api import router

app = FastAPI(title="GNSS Availability", version="1.0.0")
app.include_router(router)
