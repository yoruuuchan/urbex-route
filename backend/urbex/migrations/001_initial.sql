CREATE TABLE places (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
    lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
    coordinate_system TEXT NOT NULL DEFAULT 'WGS84' CHECK (coordinate_system = 'WGS84'),
    address TEXT,
    province TEXT,
    city TEXT,
    district TEXT,
    adcode TEXT,
    category TEXT,
    status TEXT NOT NULL CHECK (status IN ('want_to_go', 'visited', 'on_hold')),
    access_status TEXT NOT NULL CHECK (access_status IN ('unknown', 'allowed', 'blocked')),
    access_info_date TEXT CHECK (access_status != 'unknown' OR access_info_date IS NULL),
    note TEXT,
    transport_note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE INDEX places_active_updated ON places (updated_at DESC, id) WHERE deleted_at IS NULL;

CREATE TABLE place_tags (
    place_id TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    tag TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position >= 0),
    PRIMARY KEY (place_id, tag),
    UNIQUE (place_id, position)
);

CREATE INDEX place_tags_tag ON place_tags (tag, place_id);

CREATE TABLE place_links (
    place_id TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 0),
    url TEXT NOT NULL,
    title TEXT,
    PRIMARY KEY (place_id, position)
);

CREATE TABLE images (
    id TEXT PRIMARY KEY NOT NULL,
    place_id TEXT NOT NULL REFERENCES places (id) ON DELETE CASCADE,
    blob_key TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position >= 0),
    width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 2048),
    height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 2048),
    byte_size INTEGER NOT NULL CHECK (byte_size > 0),
    created_at TEXT NOT NULL,
    UNIQUE (place_id, position)
);

CREATE INDEX images_blob_key ON images (blob_key);

CREATE TABLE basket_items (
    position INTEGER PRIMARY KEY,
    place_id TEXT NOT NULL UNIQUE REFERENCES places (id) ON DELETE CASCADE
);
