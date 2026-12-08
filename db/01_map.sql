\set ON_ERROR_STOP on
BEGIN;

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS ozago;
SET LOCAL search_path = ozago, public;

CREATE TABLE junctions (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code text NOT NULL UNIQUE CHECK (btrim(code) <> ''),
    point geometry(Point, 32654) NOT NULL UNIQUE CHECK (NOT ST_IsEmpty(point))
);

CREATE TABLE roads (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    start_id integer NOT NULL REFERENCES junctions(id),
    end_id integer NOT NULL REFERENCES junctions(id),
    retired_at timestamptz,
    CHECK (start_id < end_id)
);

-- 双方向の道路は、交差点IDの小さい側を始点として保存する。
CREATE UNIQUE INDEX roads_active_endpoints
    ON roads (start_id, end_id)
    WHERE retired_at IS NULL;

CREATE VIEW road_geometry AS
SELECT r.id, r.start_id, r.end_id, r.retired_at,
       ST_MakeLine(s.point, e.point) AS line,
       ST_Distance(s.point, e.point) AS length_m
FROM roads AS r
JOIN junctions AS s ON s.id = r.start_id
JOIN junctions AS e ON e.id = r.end_id;

-- 仕様書のA・Bを使い、地図に表示する最初の道路を作る。
INSERT INTO junctions (code, point)
VALUES
    ('A', ST_SetSRID(ST_MakePoint(500000, 3900000), 32654)),
    ('B', ST_SetSRID(ST_MakePoint(500400, 3900000), 32654));

INSERT INTO roads (start_id, end_id)
SELECT LEAST(a.id, b.id), GREATEST(a.id, b.id)
FROM junctions AS a
CROSS JOIN junctions AS b
WHERE a.code = 'A' AND b.code = 'B';

COMMIT;

-- APIで使う道路の端点座標と距離を確認する。
SELECT id,
       ST_X(ST_StartPoint(line)) AS start_x,
       ST_Y(ST_StartPoint(line)) AS start_y,
       ST_X(ST_EndPoint(line)) AS end_x,
       ST_Y(ST_EndPoint(line)) AS end_y,
       length_m
FROM ozago.road_geometry
WHERE retired_at IS NULL;
