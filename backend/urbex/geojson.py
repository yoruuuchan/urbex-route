import sqlite3
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from pydantic import ConfigDict, Field, ValidationError

from .errors import ApiError, ErrorCode
from .models import CoordinateInput, Model, PlaceCreate
from .places import detail, insert_place
from .storage import now


class GeoJsonObject(Model):
    # GeoJSON permits unrelated foreign members such as bbox and application metadata.
    model_config = ConfigDict(extra="ignore")


class GeoJsonPoint(GeoJsonObject):
    type: Literal["Point"]
    coordinates: list[Annotated[float, Field(strict=True)]] = Field(min_length=2, max_length=3)


class GeoJsonFeature(GeoJsonObject):
    type: Literal["Feature"]
    id: str | int | None = None
    geometry: GeoJsonPoint
    properties: dict[str, Any] | None


class GeoJsonCollection(GeoJsonObject):
    type: Literal["FeatureCollection"]
    features: list[GeoJsonFeature]


class GeoJsonImport(GeoJsonCollection):
    features: list[GeoJsonFeature] = Field(max_length=20_000)


class GeoJsonImportResult(Model):
    created: int
    skipped: int


PLACE_PROPERTIES = tuple(
    field.alias for name, field in PlaceCreate.model_fields.items() if name != "coordinate"
)


def export_places(connection: sqlite3.Connection) -> GeoJsonCollection:
    features = []
    for row in connection.execute(
        "SELECT id FROM places WHERE deleted_at IS NULL ORDER BY created_at, id"
    ):
        place = detail(connection, UUID(row["id"]))
        record = place.model_dump(mode="json", by_alias=True)
        features.append(
            GeoJsonFeature(
                type="Feature",
                id=row["id"],
                geometry=GeoJsonPoint(
                    type="Point", coordinates=[place.coordinate.lng, place.coordinate.lat]
                ),
                properties={name: record[name] for name in PLACE_PROPERTIES if name in record},
            )
        )
    return GeoJsonCollection(type="FeatureCollection", features=features)


def import_places(
    connection: sqlite3.Connection, body: GeoJsonImport | GeoJsonFeature
) -> GeoJsonImportResult:
    features = body.features if isinstance(body, GeoJsonImport) else [body]
    known = {
        (row["name"].casefold(), round(row["lng"], 7), round(row["lat"], 7))
        for row in connection.execute("SELECT name, lng, lat FROM places WHERE deleted_at IS NULL")
    }
    created = 0
    stamp = now()
    for index, feature in enumerate(features, start=1):
        properties = feature.properties or {}
        fields = {name: properties[name] for name in PLACE_PROPERTIES if name in properties}
        name = properties.get("name") or properties.get("title")
        fields["name"] = (
            name.strip() if isinstance(name, str) and name.strip() else f"导入地点 {index}"
        )
        lng, lat, *_ = feature.geometry.coordinates
        try:
            point = CoordinateInput(lng=lng, lat=lat, coordinate_system="WGS84")
            place = PlaceCreate.model_validate({**fields, "coordinate": point})
        except ValidationError:
            raise ApiError(
                422, ErrorCode.VALIDATION_ERROR, f"GeoJSON feature {index} has invalid place data"
            ) from None
        key = (place.name.casefold(), round(point.lng, 7), round(point.lat, 7))
        if key in known:
            continue
        insert_place(connection, place, uuid4(), stamp, stamp)
        known.add(key)
        created += 1
    return GeoJsonImportResult(created=created, skipped=len(features) - created)
