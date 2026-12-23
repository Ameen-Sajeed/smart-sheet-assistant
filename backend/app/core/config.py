from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from the environment when needed."""

    app_name: str = "Smart Sheet Assistant API"
    app_version: str = "0.1.0"
    cors_origins: list[str] = ["http://localhost:3000","https://smart-sheet-assistant.vercel.app"]
    max_upload_size_bytes: int = Field(default=10 * 1024 * 1024, gt=0)

    model_config = SettingsConfigDict(env_prefix="SMART_SHEET_", extra="ignore")


settings = Settings()
