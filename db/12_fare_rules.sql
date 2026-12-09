\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

CREATE TABLE fare_rules (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    effective_at timestamptz NOT NULL UNIQUE DEFAULT clock_timestamp(),
    base_yen integer NOT NULL CHECK (base_yen >= 0),
    yen_per_km integer NOT NULL CHECK (yen_per_km >= 0)
);

INSERT INTO fare_rules (base_yen, yen_per_km) VALUES (400, 200);

COMMIT;
