CREATE TABLE saved_routes (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    draft_json TEXT NOT NULL CHECK (json_type(draft_json) = 'object'),
    completed_json TEXT NOT NULL CHECK (json_type(completed_json) = 'array'),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
