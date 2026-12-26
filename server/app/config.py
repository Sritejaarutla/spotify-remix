import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]

# Variables that are already set win over the file. Tests never read it.
if os.getenv("APP_ENV") != "test":
    load_dotenv(ROOT / ".env")


class Config:
    def __init__(self):
        env = os.environ.get
        self.production = env("APP_ENV") == "production"
        self.demo = env("DEMO_MODE") == "true"
        self.host = env("HOST") or "127.0.0.1"
        self.port = int(env("PORT") or 4200)
        self.database_url = env("DATABASE_URL") or "postgresql://postgres:postgres@127.0.0.1:5432/spotify_remix"
        self.jwt_secret = env("JWT_SECRET") or ""
        # A real deployment must bring its own secret. Demo and development get a
        # random one per start, so there is never a known default to forge tokens with.
        if self.production and not self.demo and len(self.jwt_secret) < 32:
            raise SystemExit("Set JWT_SECRET to a random string of at least 32 characters")
        self.jwt_secret = self.jwt_secret or secrets.token_hex(32)
        self.cookie_secure = (env("COOKIE_SECURE") or str(self.production)).lower() == "true"
        self.trust_proxy = int(env("TRUST_PROXY") or 0)
        self.spotify = {
            "id": env("SPOTIFY_CLIENT_ID"),
            "secret": env("SPOTIFY_CLIENT_SECRET"),
            "market": env("SPOTIFY_MARKET") or "IN",
        } if env("SPOTIFY_CLIENT_ID") and env("SPOTIFY_CLIENT_SECRET") else None


config = Config()
