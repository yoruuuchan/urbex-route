import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from zipfile import ZipFile

import pytest
from conftest import API, new_place
from fastapi.testclient import TestClient
from PIL import Image
from urbex import backups
from urbex.mock import MOCK_PASSWORD, mock_app


def image_bytes(color="green", size=(240, 160), format="PNG", **options):
    file = BytesIO()
    Image.new("RGB", size, color).save(file, format, **options)
    return file.getvalue()


def upload(client, place_id, payload, name="reference.png"):
    return client.post(f"{API}/places/{place_id}/images", files={"file": (name, payload)})


def submit_backup(client, action, payload, checksum=None):
    return client.post(
        f"{API}/backups/{action}",
        files={"file": ("backup.zip", payload)},
        params={"sha256": checksum} if checksum else None,
    )


def test_compression_cover_and_shared_blob_cleanup(client, settings):
    first = new_place(client)["id"]
    second = new_place(client, "另一个地点")["id"]
    payload = image_bytes(size=(2500, 1600))
    original = upload(client, first, payload).raise_for_status().json()
    same = upload(client, second, payload).raise_for_status().json()
    next_image = upload(client, first, image_bytes("blue")).raise_for_status().json()
    assert len(list((settings.data_dir / "images").glob("*.webp"))) == 2
    assert original["width"] == 2048 and original["height"] < 1600
    media = client.get(original["url"])
    assert media.headers["content-type"] == "image/webp"
    with Image.open(BytesIO(media.content)) as saved:
        assert saved.format == "WEBP" and not saved.getexif()
    detail_path = f"{API}/places/{first}"
    assert client.get(detail_path).json()["coverImageUrl"] == original["url"]
    client.delete(f"{detail_path}/images/{original['id']}").raise_for_status()
    assert client.get(original["url"]).status_code == 404
    assert client.get(same["url"]).status_code == 200
    assert client.get(detail_path).json()["coverImageUrl"] == next_image["url"]
    client.delete(f"{API}/places/{second}/images/{same['id']}").raise_for_status()
    assert len(list((settings.data_dir / "images").glob("*.webp"))) == 1


def test_mobile_image_orientation_and_heic(client):
    place = new_place(client)["id"]
    exif = Image.Exif()
    exif[274] = 6
    jpeg = (
        upload(client, place, image_bytes(format="JPEG", exif=exif), "photo.jpg")
        .raise_for_status()
        .json()
    )
    assert (jpeg["width"], jpeg["height"]) == (160, 240)
    heic = upload(client, place, image_bytes(format="HEIF"), "photo.heic").raise_for_status().json()
    assert heic["mediaType"] == "image/webp"


def test_invalid_image_does_not_touch_place_and_limit_is_concurrent(client):
    place = new_place(client)["id"]
    original = client.get(f"{API}/places/{place}").json()
    failed = upload(client, place, b"not a photo")
    assert failed.status_code == 422 and failed.json()["error"]["code"] == "INVALID_IMAGE"
    assert client.get(f"{API}/places/{place}").json() == original
    payload = image_bytes()
    with ThreadPoolExecutor(max_workers=4) as threads:
        statuses = list(threads.map(lambda _: upload(client, place, payload).status_code, range(8)))
    assert sorted(statuses) == [201] * 5 + [409] * 3
    assert len(client.get(f"{API}/places/{place}").json()["images"]) == 5


def test_backup_round_trip_keeps_deleted_places_and_their_images(client):
    a = new_place(client, "备份前", tags=["摄影"], links=[{"url": "https://example.com"}])["id"]
    b = new_place(client, "等待撤销")["id"]
    client.put(f"{API}/basket/{b}").raise_for_status()
    client.put(f"{API}/basket/{a}").raise_for_status()
    attached = upload(client, b, image_bytes()).raise_for_status().json()
    media = client.get(attached["url"]).content
    client.delete(f"{API}/places/{b}").raise_for_status()
    assert client.get(attached["url"]).status_code == 404
    exported = client.get(f"{API}/backups/export").raise_for_status()
    assert exported.headers["content-type"] == "application/zip"
    with ZipFile(BytesIO(exported.content)) as archive:
        assert json.loads(archive.read("manifest.json"))["formatVersion"] == 1
        assert "images/" in archive.namelist() and "data.json" in archive.namelist()
    report = submit_backup(client, "validate", exported.content).raise_for_status().json()
    assert (report["places"], report["images"], report["basketItems"]) == (2, 1, 2)
    c = new_place(client, "备份后新增")["id"]
    discarded = upload(client, c, image_bytes("purple")).raise_for_status().json()
    client.patch(f"{API}/places/{a}", json={"name": "改名", "tags": []}).raise_for_status()
    mismatch = submit_backup(client, "restore", exported.content, "0" * 64)
    assert mismatch.status_code == 409 and mismatch.json()["error"]["code"] == "BACKUP_MISMATCH"
    assert client.get(f"{API}/places/{c}").status_code == 200
    assert submit_backup(client, "restore", exported.content, report["sha256"]).json() == report
    assert client.get(f"{API}/places/{c}").status_code == 404
    assert client.get(discarded["url"]).status_code == 404
    restored = client.get(f"{API}/places/{a}").json()
    assert (
        restored["name"] == "备份前"
        and restored["tags"] == ["摄影"]
        and len(restored["links"]) == 1
    )
    assert client.get(f"{API}/places/{b}").status_code == 404
    client.post(f"{API}/places/{b}/restore").raise_for_status()
    assert client.get(attached["url"]).content == media
    assert [item["id"] for item in client.get(f"{API}/basket").json()["items"]] == [b, a]


@pytest.mark.parametrize(
    "change,code",
    [
        ("corrupt", "INVALID_BACKUP"),
        ("missing-image", "INVALID_BACKUP"),
        ("changed-image", "INVALID_BACKUP"),
        ("future", "BACKUP_VERSION_UNSUPPORTED"),
    ],
)
def test_bad_backup_never_replaces_library(client, change, code):
    place = new_place(client, "应当保留")
    upload(client, place["id"], image_bytes()).raise_for_status()
    initial = client.get(f"{API}/places/{place['id']}").json()
    exported = client.get(f"{API}/backups/export").content
    file = BytesIO()
    if change == "corrupt":
        file.write(b"not ZIP")
    else:
        with ZipFile(BytesIO(exported)) as source, ZipFile(file, "w") as target:
            for name in source.namelist():
                payload = source.read(name)
                if name.endswith(".webp"):
                    if change == "missing-image":
                        continue
                    if change == "changed-image":
                        payload = bytes([payload[0] ^ 1]) + payload[1:]
                if name == "manifest.json" and change == "future":
                    version = json.loads(payload)
                    version["formatVersion"] = 999
                    payload = json.dumps(version).encode()
                target.writestr(name, payload)
    payload = file.getvalue()
    assert submit_backup(client, "validate", payload).json()["error"]["code"] == code
    assert (
        submit_backup(client, "restore", payload, hashlib.sha256(payload).hexdigest()).status_code
        == 422
    )
    assert client.get(f"{API}/places/{place['id']}").json() == initial


def test_restore_rolls_back_places_and_new_files_if_database_write_fails(
    client, settings, monkeypatch
):
    original = new_place(client)
    upload(client, original["id"], image_bytes()).raise_for_status()
    folder = settings.data_dir / "images"
    initial_files = {path.name for path in folder.iterdir()}
    with mock_app() as donor_app, TestClient(donor_app) as donor:
        donor.post(f"{API}/auth/login", json={"password": MOCK_PASSWORD}).raise_for_status()
        backup_zip = donor.get(f"{API}/backups/export").raise_for_status().content
    checked = submit_backup(client, "validate", backup_zip).raise_for_status().json()

    def fail_write(*_args):
        raise RuntimeError("Test database write failure")

    monkeypatch.setattr(backups, "insert_place", fail_write)
    with pytest.raises(RuntimeError, match="Test database write failure"):
        submit_backup(client, "restore", backup_zip, checked["sha256"])
    assert client.get(f"{API}/places/{original['id']}").status_code == 200
    assert {path.name for path in folder.iterdir()} == initial_files
