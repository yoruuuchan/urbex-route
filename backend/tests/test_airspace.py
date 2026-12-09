import math

import httpx
import pytest
from conftest import API, PASSWORD
from fastapi.testclient import TestClient
from urbex.app import create_app

ZONES = f"{API}/airspace/dji-zones"
BOUNDS = {"west": 106.4, "south": 29.4, "east": 106.7, "north": 29.7}
DJI_URL = "/api/qep/geo/feedback/areas/in_rectangle"


def payload(*areas):
    return {"code": 0, "message": {"english": "OK"}, "data": {"areas": list(areas)}}


def area(**overrides):
    value = {
        "area_id": 1866,
        "name": "Chongqing Jiangbei International Airport",
        "type": 10,
        "level": 2,
        "color": "#DE4329",
        "sub_areas": [],
        "polygon_points": None,
    }
    value.update(overrides)
    return value


def polygon(points):
    return {"polygon_points": [points], "shape": 1}


def circle(lat, lng, radius, *, level=2, color="#DE4329"):
    return {
        "polygon_points": None,
        "shape": 0,
        "lat": lat,
        "lng": lng,
        "radius": radius,
        "level": level,
        "color": color,
    }


def login(settings, handler=None, *, public_demo=False):
    app = create_app(
        settings.model_copy(update={"public_demo": public_demo}),
        airspace_transport=httpx.MockTransport(handler) if handler else None,
    )
    client = TestClient(app)
    if not public_demo:
        client.post(f"{API}/auth/login", json={"password": PASSWORD}).raise_for_status()
    return client


def haversine_meters(lat1, lng1, lat2, lng2):
    radius = 6_371_008.8
    first, second = math.radians(lat1), math.radians(lat2)
    delta_lat = second - first
    delta_lng = math.radians(lng2 - lng1)
    value = (
        math.sin(delta_lat / 2) ** 2
        + math.cos(first) * math.cos(second) * math.sin(delta_lng / 2) ** 2
    )
    return 2 * radius * math.asin(math.sqrt(value))


def test_dji_zones_returns_polygons_and_circles_in_wgs84(settings):
    requested = []

    def respond(request):
        requested.append(request)
        assert request.url.path == DJI_URL
        params = dict(request.url.params)
        assert params["ltlat"] == "29.7" and params["ltlng"] == "106.4"
        assert params["rblat"] == "29.4" and params["rblng"] == "106.7"
        assert params["zones_mode"] == "flysafe_website"
        assert params["drone"] == "dji-mavic-3"
        assert params["level"] == "0,1,2,3,7,8,10"
        return httpx.Response(
            200,
            json=payload(
                area(
                    sub_areas=[
                        polygon(
                            [
                                [106.6, 29.8],
                                [106.5, 29.8],
                                [106.5, 29.7],
                                [106.6, 29.8],
                            ]
                        ),
                        circle(29.7, 106.6, 6000),
                    ]
                ),
                area(
                    area_id=7,
                    name="",
                    type=35,
                    level=3,
                    color="not-a-color",
                    sub_areas=[],
                    polygon_points=[[[106.4, 29.4], [106.45, 29.4], [106.45, 29.45]]],
                ),
                area(area_id=8, sub_areas=[], polygon_points=None),
                {"name": "No identifier", "sub_areas": [circle(29.5, 106.5, 500)]},
            ),
        )

    with login(settings, respond) as client:
        response = client.get(ZONES, params=BOUNDS)

    assert response.status_code == 200
    zones = response.json()["zones"]
    assert len(requested) == 1
    assert [zone["id"] for zone in zones] == ["1866", "7"]

    airport = zones[0]
    assert airport["name"] == "Chongqing Jiangbei International Airport"
    assert airport["type"] == 10 and airport["level"] == 2
    assert airport["color"] == "#DE4329"
    assert len(airport["polygons"]) == 2
    assert airport["polygons"][0] == [
        [106.6, 29.8],
        [106.5, 29.8],
        [106.5, 29.7],
        [106.6, 29.8],
    ]
    ring = airport["polygons"][1]
    assert len(ring) == 73 and ring[0] == ring[-1]
    assert all(haversine_meters(29.7, 106.6, point[1], point[0]) <= 6005 for point in ring)

    fallback = zones[1]
    assert fallback["name"] == "DJI 限飞区"
    assert fallback["color"] == "#EE8815"
    assert len(fallback["polygons"]) == 1
    assert fallback["polygons"][0][0] == fallback["polygons"][0][-1]


def test_dji_zones_rejects_inverted_bounds(settings):
    def respond(_request):
        raise AssertionError("The upstream must not be called")

    with login(settings, respond) as client:
        response = client.get(
            ZONES, params={"west": 106.7, "south": 29.4, "east": 106.4, "north": 29.7}
        )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


@pytest.mark.parametrize(
    ("handler", "status", "code"),
    [
        (lambda _request: httpx.Response(500), 502, "AIRSPACE_UPSTREAM_ERROR"),
        (lambda _request: httpx.Response(200, text="not json"), 502, "AIRSPACE_UPSTREAM_ERROR"),
        (
            lambda _request: httpx.Response(200, json={"code": 1, "message": "Bad Request"}),
            502,
            "AIRSPACE_UPSTREAM_ERROR",
        ),
        (
            lambda _request: httpx.Response(200, json={"code": 0, "data": {}}),
            502,
            "AIRSPACE_UPSTREAM_ERROR",
        ),
    ],
)
def test_dji_zones_maps_upstream_failures(settings, handler, status, code):
    with login(settings, handler) as client:
        response = client.get(ZONES, params=BOUNDS)
    assert response.status_code == status
    assert response.json()["error"]["code"] == code


def test_dji_zones_reports_upstream_timeout(settings):
    def respond(_request):
        raise httpx.ReadTimeout("DJI did not answer")

    with login(settings, respond) as client:
        response = client.get(ZONES, params=BOUNDS)
    assert response.status_code == 504
    assert response.json()["error"]["code"] == "AIRSPACE_UPSTREAM_TIMEOUT"


def test_dji_zones_requires_session_unless_public_demo(settings):
    with TestClient(create_app(settings)) as client:
        assert client.get(ZONES, params=BOUNDS).status_code == 401

    def respond(_request):
        return httpx.Response(200, json=payload())

    with login(settings, respond, public_demo=True) as client:
        response = client.get(ZONES, params=BOUNDS)
    assert response.status_code == 200 and response.json() == {"zones": []}


def test_dji_zones_handles_polar_circle_without_domain_error(settings):
    def respond(_request):
        return httpx.Response(
            200,
            json=payload(
                area(area_id=99, sub_areas=[circle(90.0, 0.0, 1000)]),
            ),
        )

    with login(settings, respond) as client:
        response = client.get(ZONES, params=BOUNDS)
    assert response.status_code == 200
    zones = response.json()["zones"]
    assert len(zones) == 1
    assert len(zones[0]["polygons"][0]) == 73
