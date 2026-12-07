ALTER TABLE places ADD COLUMN additional_categories TEXT NOT NULL DEFAULT '[]'
    CHECK (json_type(additional_categories) = 'array');

CREATE TABLE place_collections (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    place_ids TEXT NOT NULL CHECK (json_type(place_ids) = 'array'),
    updated_at TEXT NOT NULL
);

CREATE TABLE departure_points (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
    lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
    updated_at TEXT NOT NULL
);
