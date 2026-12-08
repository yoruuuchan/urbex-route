CREATE TABLE feedback (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL,
    message TEXT NOT NULL,
    ip TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX feedback_ip_created_at ON feedback (ip, created_at);
