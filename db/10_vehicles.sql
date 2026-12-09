\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

CREATE TABLE IF NOT EXISTS vehicles (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code text NOT NULL UNIQUE CHECK (btrim(code) <> ''),
    enabled boolean NOT NULL DEFAULT true
);

DO $$
BEGIN
    CREATE TYPE vehicle_state AS ENUM ('offline', 'available', 'pickup', 'occupied');
EXCEPTION WHEN duplicate_object THEN
    NULL;
END;
$$;

CREATE TABLE IF NOT EXISTS vehicle_positions (
    vehicle_id integer PRIMARY KEY REFERENCES vehicles(id),
    road_id integer NOT NULL REFERENCES roads(id),
    position numeric NOT NULL CHECK (position BETWEEN 0 AND 1),
    direction smallint NOT NULL CHECK (direction IN (-1, 1)),
    state vehicle_state NOT NULL DEFAULT 'offline',
    point geometry(Point, 32654) NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE OR REPLACE FUNCTION ozago.sync_vehicle_point() RETURNS trigger
LANGUAGE plpgsql SET search_path = ozago, public AS $$
BEGIN
    SELECT ST_LineInterpolatePoint(line, NEW.position::double precision)
    INTO NEW.point
    FROM road_geometry
    WHERE id = NEW.road_id AND retired_at IS NULL;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Vehicle position must be on an active road';
    END IF;

    NEW.updated_at := clock_timestamp();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER vehicle_position_point
BEFORE INSERT OR UPDATE ON vehicle_positions
FOR EACH ROW EXECUTE FUNCTION ozago.sync_vehicle_point();

INSERT INTO vehicles (code)
VALUES ('V01'), ('V02')
ON CONFLICT (code) DO NOTHING;

-- 再実行時に走行済みの車両位置を初期位置へ戻さない。
WITH initial_positions(code, first_code, second_code) AS (
    VALUES ('V01', 'A', 'B'), ('V02', 'RING-01', 'RING-02')
)
INSERT INTO vehicle_positions (vehicle_id, road_id, position, direction)
SELECT v.id,
       (SELECT r.id
        FROM roads AS r
        JOIN junctions AS a ON a.code = seed.first_code
        JOIN junctions AS b ON b.code = seed.second_code
        WHERE r.start_id = LEAST(a.id, b.id) AND r.end_id = GREATEST(a.id, b.id)
          AND r.retired_at IS NULL),
       0.25, 1
FROM initial_positions AS seed
JOIN vehicles AS v ON v.code = seed.code
WHERE NOT EXISTS (SELECT 1 FROM vehicle_positions AS p WHERE p.vehicle_id = v.id)
ON CONFLICT (vehicle_id) DO NOTHING;

COMMIT;
