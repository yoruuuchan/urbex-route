from pathlib import Path
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIB = 1024 * 1024
IMAGE_UPLOAD_BYTES = 20 * MIB
GEOJSON_UPLOAD_BYTES = 16 * MIB
MAX_IMAGES = 5


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="URBEX_", env_file=".env", extra="ignore")

    data_dir: Path = Path("data")
    frontend_dist: Path = Path("frontend/dist")
    site_password: SecretStr = Field(min_length=12, max_length=256)
    session_secret: SecretStr = Field(min_length=32)
    cookie_secure: bool = True
    web_origin: str = ""
    duplicate_radius_meters: int = Field(default=250, ge=1, le=50_000)
    backup_max_mib: int = Field(default=256, ge=1, le=4096)
    amap_js_key: str = ""
    amap_js_security_code: SecretStr = SecretStr("")
    amap_web_service_key: SecretStr = SecretStr("")
    amap_web_service_private_key: SecretStr = SecretStr("")
    resend_api_key: SecretStr = SecretStr("")
    resend_from: str = ""
    feedback_to: str = ""
    ai_base_url: str = ""
    ai_api_key: SecretStr = SecretStr("")
    ai_model: str = ""

    @field_validator("web_origin")
    @classmethod
    def validate_origin(cls, value: str) -> str:
        if value:
            url = urlsplit(value)
            if (
                url.scheme not in {"http", "https"}
                or not url.hostname
                or value != f"{url.scheme}://{url.netloc}"
                or url.username is not None
            ):
                raise ValueError("Use an HTTP(S) origin without a trailing slash or path")
        return value

    @model_validator(mode="after")
    def validate_keys(self) -> "Settings":
        if bool(self.amap_js_key) != bool(self.amap_js_security_code.get_secret_value()):
            raise ValueError("Set both URBEX_AMAP_JS_KEY and URBEX_AMAP_JS_SECURITY_CODE")
        return self

    @property
    def backup_max_bytes(self) -> int:
        return self.backup_max_mib * MIB
