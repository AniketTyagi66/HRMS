from functools import lru_cache
from pathlib import Path
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", extra="ignore")

    # App
    APP_NAME: str = "Nexus HRMS"
    ENVIRONMENT: str = "development"  # development | production | test
    API_PREFIX: str = "/api"
    LOG_LEVEL: str = "INFO"

    # Database: SQLite for local dev, PostgreSQL in production
    DATABASE_URL: str = f"sqlite:///{BASE_DIR / 'hrms.db'}"
    AUTO_CREATE_TABLES: bool = True
    SEED_DEMO_DATA: bool = True

    # Security
    SECRET_KEY: str = "change-me-in-production-please-use-a-long-random-string"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 12
    CORS_ORIGINS: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )
    CORS_ORIGIN_REGEX: str | None = r"https://.*\.onrender\.com"

    # AI / LLM
    # auto: Claude when ANTHROPIC_API_KEY is set, else a local Ollama model when reachable.
    LLM_PROVIDER: str = "auto"  # auto | anthropic | ollama | none
    ANTHROPIC_API_KEY: str | None = None
    LLM_MODEL: str = "claude-opus-5-5"
    SUPERVISOR_EFFORT: str = "medium"
    SPECIALIST_EFFORT: str = "low"
    AI_RATE_LIMIT: str = "20/minute"

    # Scaling: shared state for several workers / servers (see app/core/redis.py)
    REDIS_URL: str | None = None  # e.g. redis://localhost:6379/0 ; unset = per-process memory (one process only)
    API_RATE_LIMIT: str = "300/minute"  # per signed-in user (or IP), all endpoints together
    MCP_MAX_CONCURRENT: int = 2  # MCP server processes allowed at once, across all workers (~110 MB each; small hosts: keep low)
    MCP_QUEUE_TIMEOUT_S: int = 30  # how long a request waits for a free MCP slot before "busy, try again"
    DB_POOL_SIZE: int = 5  # database connections kept open per process (PostgreSQL only)
    DB_MAX_OVERFLOW: int = 10  # extra connections a process may open under load

    # Ollama (local models)
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "llama3.2"
    OLLAMA_NUM_CTX: int = 16384
    OLLAMA_TEMPERATURE: float = 0.2
    OLLAMA_KEEP_ALIVE: str = "30m"
    # Small local models drift after a few tool rounds; cap them, then force a written answer.
    OLLAMA_MAX_DELEGATION_ROUNDS: int = 1
    OLLAMA_MAX_TOOL_ROUNDS: int = 3

    # RAG
    UPLOAD_DIR: Path = BASE_DIR / "uploads"
    MAX_UPLOAD_MB: int = 15
    CHUNK_SIZE: int = 900
    CHUNK_OVERLAP: int = 150
    VOYAGE_API_KEY: str | None = None
    VOYAGE_MODEL: str = "voyage-3.5"
    # auto: Voyage when VOYAGE_API_KEY is set, else Ollama embeddings when the model is pulled.
    EMBEDDINGS_PROVIDER: str = "auto"  # auto | voyage | ollama | none
    OLLAMA_EMBED_MODEL: str = "nomic-embed-text"

    # Meetings & email (Google Calendar + Gmail). See app/integrations/google_workspace.py
    GOOGLE_MODE: str = "mock"  # mock = save to the outbox table only | google = real Calendar + Gmail
    GOOGLE_CLIENT_SECRET_FILE: Path = BASE_DIR / "secrets" / "google_client_secret.json"
    GOOGLE_TOKEN_FILE: Path = BASE_DIR / "secrets" / "google_token.json"
    GOOGLE_REDIRECT_ALL_TO: str | None = None  # dev safety: send every invite/email to this one address
    EMAIL_CC_ALLOWLIST: str = ""  # comma-separated outside addresses that may be CC'd, e.g. a@gmail.com,b@gmail.com
    MEETING_TIMEZONE: str = "Asia/Kolkata"

    @field_validator("DATABASE_URL")
    @classmethod
    def normalize_db_url(cls, v: str) -> str:
        # Render/Heroku hand out postgres:// URLs; SQLAlchemy wants an explicit driver.
        if v.startswith("postgres://"):
            v = "postgresql://" + v[len("postgres://"):]
        if v.startswith("postgresql://"):
            v = "postgresql+psycopg://" + v[len("postgresql://"):]
        return v

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def split_origins(cls, v):
        if isinstance(v, str):
            v = v.strip()
            if v.startswith("["):
                import json

                return json.loads(v)
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    @property
    def ai_provider(self) -> str | None:
        """The LLM backend the agents will use right now, or None (knowledge-base-only mode)."""
        from app.core import ollama

        mode = self.LLM_PROVIDER.lower()
        if mode in ("auto", "anthropic") and self.ANTHROPIC_API_KEY:
            return "anthropic"
        if mode in ("auto", "ollama") and ollama.has_model(self.OLLAMA_MODEL):
            return "ollama"
        return None

    @property
    def ai_enabled(self) -> bool:
        return self.ai_provider is not None

    def model_for(self, provider: str | None) -> str | None:
        return {"anthropic": self.LLM_MODEL, "ollama": self.OLLAMA_MODEL}.get(provider or "")


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.is_production and s.SECRET_KEY.startswith("change-me"):
        raise RuntimeError("SECRET_KEY must be set in production")
    s.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    return s


settings = get_settings()
