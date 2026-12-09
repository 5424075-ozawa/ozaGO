\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

CREATE TYPE user_role AS ENUM ('passenger', 'driver', 'management', 'developer');

CREATE TABLE users (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code text NOT NULL UNIQUE CHECK (btrim(code) <> ''),
    name text NOT NULL CHECK (btrim(name) <> ''),
    role user_role NOT NULL,
    enabled boolean NOT NULL DEFAULT true
);

CREATE UNIQUE INDEX users_one_developer ON users (role) WHERE role = 'developer';

CREATE TABLE driver_assignments (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    driver_id integer NOT NULL REFERENCES users(id),
    vehicle_id integer NOT NULL REFERENCES vehicles(id),
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ended_at timestamptz,
    CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE UNIQUE INDEX assignments_active_driver ON driver_assignments (driver_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX assignments_active_vehicle ON driver_assignments (vehicle_id) WHERE ended_at IS NULL;

INSERT INTO users (code, name, role) VALUES
    ('P01', '乗客 1', 'passenger'),
    ('P02', '乗客 2', 'passenger'),
    ('D01', 'ドライバー 1', 'driver'),
    ('D02', 'ドライバー 2', 'driver'),
    ('M01', '運行管理者', 'management'),
    ('DEV', '開発者', 'developer');

INSERT INTO driver_assignments (driver_id, vehicle_id)
SELECT u.id, v.id
FROM (VALUES ('D01', 'V01'), ('D02', 'V02')) AS seed(driver_code, vehicle_code)
JOIN users AS u ON u.code = seed.driver_code
JOIN vehicles AS v ON v.code = seed.vehicle_code;

COMMIT;
