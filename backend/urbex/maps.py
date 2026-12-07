import hashlib
import json
import logging
import re
from collections.abc import Sequence
from typing import Protocol
from urllib.parse import urlsplit

import httpx
from pydantic import ValidationError

from .config import Settings
from .coordinates import to_wgs84
from .errors import ApiError, ErrorCode
from .models import AmapSdk, Gcj02, MapConfig, MapLayer, Poi, PoiPage, ReverseGeocode

LOGGER = logging.getLogger(__name__)
AMAP_REST = "https://restapi.amap.com"
AMAP_JS = "https://webapi.amap.com"
AMAP_PROXY_PATH = "/_AMapService"
MUNICIPALITIES = {"北京市", "天津市", "上海市", "重庆市"}
QUOTA_CODES = {
    "10003",
    "10004",
    "10010",
    "10014",
    "10015",
    "10019",
    "10020",
    "10021",
    "10029",
    "40000",
    "40002",
}
PROXY_PATH = re.compile(r"v[1-9][0-9]*(?:/[A-Za-z0-9_.-]+)+")
JSONP_CALLBACK = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*")


class MapProvider(Protocol):
    def configuration(self, duplicate_radius_meters: int) -> MapConfig: ...

    def search(self, query: str, region: str | None, page: int, size: int) -> PoiPage: ...

    def reverse(self, coordinate: Gcj02) -> ReverseGeocode: ...


def amap_layer() -> MapLayer:
    return MapLayer(id="amap", name="高德地图", kind="vector", coordinate_system="GCJ02")


def optional_text(value, length: int = 100) -> str | None:
    return (value.strip()[:length] or None) if isinstance(value, str) else None


def area_code(value) -> str | None:
    return value if isinstance(value, str) and re.fullmatch(r"[0-9]{6}", value) else None


def is_jsonp_callback(content: bytes, callback: str) -> bool:
    if not JSONP_CALLBACK.fullmatch(callback):
        return False
    prefix = f"{callback}(".encode("ascii")
    script = content.strip().removesuffix(b";").rstrip()
    if not script.startswith(prefix) or not script.endswith(b")"):
        return False
    try:
        return isinstance(json.loads(script[len(prefix) : -1]), (dict, list))
    except (ValueError, RecursionError):
        return False


def parse_poi(item) -> Poi | None:
    if not isinstance(item, dict):
        return None
    provider_id = optional_text(item.get("id"))
    name = optional_text(item.get("name"), 160)
    location = item.get("location")
    if not provider_id or not name or not isinstance(location, str):
        return None
    try:
        lng, lat = map(float, location.split(","))
        coordinate = Gcj02(lng=lng, lat=lat, coordinate_system="GCJ02")
    except (ValueError, ValidationError):
        return None
    return Poi(
        provider_id=provider_id,
        name=name,
        address=optional_text(item.get("address"), 500),
        province=optional_text(item.get("pname")),
        city=optional_text(item.get("cityname")),
        district=optional_text(item.get("adname")),
        adcode=area_code(item.get("adcode")),
        coordinate=to_wgs84(coordinate),
        amap_coordinate=coordinate,
    )


class AmapProvider:
    def __init__(self, settings: Settings, client: httpx.Client):
        self.settings = settings
        self.client = client

    def configuration(self, duplicate_radius_meters: int) -> MapConfig:
        sdk = None
        if self.settings.amap_js_key:
            sdk = AmapSdk(
                key=self.settings.amap_js_key, version="2.0", security_proxy_path=AMAP_PROXY_PATH
            )
        available = bool(self.settings.amap_web_service_key.get_secret_value())
        return MapConfig(
            mode="live",
            base_map=amap_layer(),
            satellite_layers=[],
            sdk=sdk,
            place_search_available=available,
            reverse_geocode_available=available,
            duplicate_radius_meters=duplicate_radius_meters,
        )

    def _get(self, url: str, *, params, headers=None) -> httpx.Response:
        try:
            response = self.client.get(url, params=params, headers=headers)
        except httpx.TimeoutException:
            raise ApiError(
                504, ErrorCode.MAP_UPSTREAM_TIMEOUT, "Amap did not respond in time"
            ) from None
        except httpx.RequestError:
            raise ApiError(502, ErrorCode.MAP_UPSTREAM_ERROR, "Amap could not be reached") from None
        if response.status_code == 429:
            raise ApiError(
                429, ErrorCode.MAP_QUOTA_EXCEEDED, "Amap quota or frequency limit reached"
            )
        if not response.is_success:
            raise ApiError(502, ErrorCode.MAP_UPSTREAM_ERROR, "Amap rejected the request")
        return response

    def _rest(self, path: str, params: dict[str, str]) -> dict:
        api_key = self.settings.amap_web_service_key.get_secret_value()
        if not api_key:
            raise ApiError(503, ErrorCode.MAP_NOT_CONFIGURED, "Amap Web Service is not configured")
        params = {**params, "key": api_key, "output": "JSON"}
        private_key = self.settings.amap_web_service_private_key.get_secret_value()
        if private_key:
            signature_text = "&".join(f"{name}={params[name]}" for name in sorted(params))
            params["sig"] = hashlib.md5(
                (signature_text + private_key).encode("utf-8"), usedforsecurity=False
            ).hexdigest()
        try:
            data = self._get(f"{AMAP_REST}{path}", params=params).json()
        except ValueError:
            raise ApiError(
                502, ErrorCode.MAP_UPSTREAM_ERROR, "Amap returned invalid JSON"
            ) from None
        if not isinstance(data, dict):
            raise ApiError(
                502, ErrorCode.MAP_UPSTREAM_ERROR, "Amap returned an unexpected response"
            )
        if str(data.get("status")) != "1":
            code = str(data.get("infocode"))
            LOGGER.warning(
                "Amap request failed with code %s", code if code.isdecimal() else "unknown"
            )
            if code in QUOTA_CODES:
                raise ApiError(
                    429, ErrorCode.MAP_QUOTA_EXCEEDED, "Amap quota or frequency limit reached"
                )
            raise ApiError(502, ErrorCode.MAP_UPSTREAM_ERROR, "Amap rejected the request")
        return data

    def search(self, query: str, region: str | None, page: int, size: int) -> PoiPage:
        params = {"keywords": query, "page_size": str(size), "page_num": str(page)}
        if region:
            params["region"] = region
        results = self._rest("/v5/place/text", params).get("pois")
        if not isinstance(results, list):
            raise ApiError(502, ErrorCode.MAP_UPSTREAM_ERROR, "Amap returned invalid POI results")
        items = [poi for item in results if (poi := parse_poi(item)) is not None]
        return PoiPage(
            items=items, page=page, page_size=size, has_more=page < 100 and len(results) == size
        )

    def reverse(self, coordinate: Gcj02) -> ReverseGeocode:
        data = self._rest(
            "/v3/geocode/regeo",
            {"location": f"{coordinate.lng:.6f},{coordinate.lat:.6f}", "extensions": "base"},
        )
        result = data.get("regeocode")
        if not isinstance(result, dict):
            result = {}
        area = result.get("addressComponent")
        if not isinstance(area, dict):
            area = {}
        province = optional_text(area.get("province"))
        city = optional_text(area.get("city"))
        if not city and province in MUNICIPALITIES:
            city = province
        return ReverseGeocode(
            address=optional_text(result.get("formatted_address"), 500),
            province=province,
            city=city,
            district=optional_text(area.get("district")),
            adcode=area_code(area.get("adcode")),
        )

    def proxy(
        self, path: str, params: Sequence[tuple[str, str]], referer: str | None
    ) -> httpx.Response:
        if not PROXY_PATH.fullmatch(path) or any(part in {".", ".."} for part in path.split("/")):
            raise ApiError(404, ErrorCode.NOT_FOUND, "Unknown Amap SDK path")
        key = self.settings.amap_js_key
        if not key:
            raise ApiError(503, ErrorCode.MAP_NOT_CONFIGURED, "Amap JS API is not configured")
        upstream = AMAP_JS if path == "v4/map/styles" else AMAP_REST
        clean = [
            (name, value) for name, value in params if name.lower() not in {"key", "jscode", "sig"}
        ]
        clean.extend(
            [("key", key), ("jscode", self.settings.amap_js_security_code.get_secret_value())]
        )
        headers = {}
        if referer:
            url = urlsplit(referer)
            if url.scheme in {"http", "https"} and url.hostname and url.username is None:
                headers["Referer"] = f"{url.scheme}://{url.netloc}/"
        response = self._get(f"{upstream}/{path}", params=clean, headers=headers)
        callback = next((value for name, value in clean if name == "callback"), None)
        if callback and is_jsonp_callback(response.content, callback):
            response.headers["content-type"] = "application/javascript"
        return response
