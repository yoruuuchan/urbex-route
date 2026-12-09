import math
import re

import httpx

from .errors import ApiError, ErrorCode
from .models import Model

# DJI FlySafe's public map data. The website joins its enabled zone levels into
# one comma-separated query parameter; these are the levels it displays.
AIRSPACE_UPSTREAM_URL = "https://flysafe-api.dji.com/api/qep/geo/feedback/areas/in_rectangle"
AIRSPACE_ZONES_MODE = "flysafe_website"
AIRSPACE_DRONE = "dji-mavic-3"
AIRSPACE_LEVELS = "0,1,2,3,7,8,10"
LEVEL_COLORS = {
    0: "#FFCC00",
    1: "#1088F2",
    2: "#DE4329",
    3: "#EE8815",
    5: "#00BE00",
    7: "#37C4DB",
    8: "#00BE00",
    10: "#377A26",
}
DEFAULT_COLOR = "#979797"
COLOR_PATTERN = re.compile(r"#[0-9A-Fa-f]{6}\Z")
MAX_NAME_LENGTH = 160
# Many zones are circles rather than polygons. Expanding them into 72-point rings
# keeps one polygon contract for both map engines; the chord error stays below 0.1%
# of the radius, which is visually indistinguishable at any zoom.
CIRCLE_POINTS = 72
EARTH_RADIUS_METERS = 6_371_008.8


class DjiAirspaceZone(Model):
    id: str
    name: str
    type: int | None
    level: int | None
    color: str
    polygons: list[list[tuple[float, float]]]


class DjiAirspaceZones(Model):
    zones: list[DjiAirspaceZone]


def number(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    result = float(value)
    return result if math.isfinite(result) else None


def integer(value: object) -> int | None:
    result = number(value)
    return int(result) if result is not None else None


def coordinate(point: object) -> tuple[float, float] | None:
    if not isinstance(point, (list, tuple)) or len(point) < 2:
        return None
    lng, lat = number(point[0]), number(point[1])
    if lng is None or lat is None or not (-180 <= lng <= 180 and -90 <= lat <= 90):
        return None
    return (lng, lat)


def polygon_ring(points: object) -> list[tuple[float, float]] | None:
    if not isinstance(points, list):
        return None
    ring = [item for point in points if (item := coordinate(point)) is not None]
    if len(ring) < 3:
        return None
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring


def polygon_rings(points: object) -> list[list[tuple[float, float]]]:
    # DJI wraps every ring of a shape in its own list, so one shape can be a multipolygon.
    if not isinstance(points, list):
        return []
    return [ring for item in points if (ring := polygon_ring(item)) is not None]


def circle_ring(center: dict) -> list[tuple[float, float]] | None:
    lng = number(center.get("lng"))
    lat = number(center.get("lat"))
    radius = number(center.get("radius"))
    if lng is None or lat is None or radius is None or not 0 < radius < EARTH_RADIUS_METERS:
        return None
    if not (-180 <= lng <= 180 and -90 <= lat <= 90):
        return None

    start_lat, start_lng = math.radians(lat), math.radians(lng)
    angular = radius / EARTH_RADIUS_METERS
    ring = []
    for index in range(CIRCLE_POINTS):
        bearing = math.tau * index / CIRCLE_POINTS
        sin_lat = math.sin(start_lat) * math.cos(angular) + math.cos(start_lat) * math.sin(
            angular
        ) * math.cos(bearing)
        point_lat = math.asin(max(-1.0, min(1.0, sin_lat)))
        point_lng = start_lng + math.atan2(
            math.sin(bearing) * math.sin(angular) * math.cos(start_lat),
            math.cos(angular) - math.sin(start_lat) * math.sin(point_lat),
        )
        ring_lng = math.degrees(point_lng)
        if not -180 <= ring_lng <= 180:
            return None
        ring.append((ring_lng, math.degrees(point_lat)))
    ring.append(ring[0])
    return ring


def shape_rings(shape: dict) -> list[list[tuple[float, float]]]:
    rings = polygon_rings(shape.get("polygon_points"))
    if rings:
        return rings
    circle = circle_ring(shape)
    return [circle] if circle is not None else []


def area_polygons(area: dict) -> list[list[tuple[float, float]]]:
    polygons = []
    for shape in area.get("sub_areas") or []:
        if isinstance(shape, dict):
            polygons.extend(shape_rings(shape))
    if not polygons:
        polygons.extend(shape_rings(area))
    return polygons


def zone_color(area: dict, level: int | None) -> str:
    color = area.get("color")
    if isinstance(color, str) and COLOR_PATTERN.match(color):
        return color.upper()
    return LEVEL_COLORS.get(level, DEFAULT_COLOR)


def parse_zone(area: dict) -> DjiAirspaceZone | None:
    identifier = area.get("area_id")
    polygons = area_polygons(area)
    if identifier is None or not polygons:
        return None
    name = area.get("name")
    level = integer(area.get("level"))
    return DjiAirspaceZone(
        id=str(identifier),
        name=(name.strip()[:MAX_NAME_LENGTH] if isinstance(name, str) else "") or "DJI 限飞区",
        type=integer(area.get("type")),
        level=level,
        color=zone_color(area, level),
        polygons=polygons,
    )


class DjiFlySafe:
    def __init__(self, client: httpx.Client):
        self.client = client

    def zones(self, west: float, south: float, east: float, north: float) -> list[DjiAirspaceZone]:
        params = {
            # FlySafe takes the top-left and bottom-right corners, not west/south/east/north.
            "ltlat": str(north),
            "ltlng": str(west),
            "rblat": str(south),
            "rblng": str(east),
            "zones_mode": AIRSPACE_ZONES_MODE,
            "drone": AIRSPACE_DRONE,
            "level": AIRSPACE_LEVELS,
        }
        try:
            response = self.client.get(AIRSPACE_UPSTREAM_URL, params=params)
        except httpx.TimeoutException:
            raise ApiError(
                504, ErrorCode.AIRSPACE_UPSTREAM_TIMEOUT, "DJI FlySafe did not respond in time"
            ) from None
        except httpx.RequestError:
            raise ApiError(
                502, ErrorCode.AIRSPACE_UPSTREAM_ERROR, "DJI FlySafe could not be reached"
            ) from None
        if not response.is_success:
            raise ApiError(
                502, ErrorCode.AIRSPACE_UPSTREAM_ERROR, "DJI FlySafe rejected the request"
            )
        try:
            payload = response.json()
        except ValueError:
            raise ApiError(
                502, ErrorCode.AIRSPACE_UPSTREAM_ERROR, "DJI FlySafe returned invalid JSON"
            ) from None
        if not isinstance(payload, dict) or str(payload.get("code")) != "0":
            raise ApiError(502, ErrorCode.AIRSPACE_UPSTREAM_ERROR, "DJI FlySafe returned an error")
        data = payload.get("data")
        areas = data.get("areas") if isinstance(data, dict) else None
        if not isinstance(areas, list):
            raise ApiError(
                502, ErrorCode.AIRSPACE_UPSTREAM_ERROR, "DJI FlySafe returned unexpected data"
            )
        return [
            zone
            for area in areas
            if isinstance(area, dict) and (zone := parse_zone(area)) is not None
        ]
