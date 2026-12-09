\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

CREATE TABLE fares (
    trip_id integer PRIMARY KEY REFERENCES trips(id),
    amount_yen integer NOT NULL CHECK (amount_yen >= 0),
    finalized_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

COMMIT;
