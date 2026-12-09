\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

DO $$
BEGIN
    IF (SELECT count(*) FROM junctions WHERE code IN ('A', 'B', 'C', 'D', 'E')) <> 5 THEN
        RAISE EXCEPTION 'Apply 01_map.sql and 02_demo_roads.sql first';
    END IF;
END;
$$;

ALTER TABLE roads ADD COLUMN IF NOT EXISTS road_kind text NOT NULL DEFAULT 'local'
    CHECK (road_kind IN ('local', 'arterial'));

-- 旧デモの格子だけを廃止する。元のA〜Eと道路履歴は保持する。
UPDATE roads AS r
SET retired_at = CURRENT_TIMESTAMP
FROM junctions AS a, junctions AS b
WHERE a.id = r.start_id AND b.id = r.end_id AND r.retired_at IS NULL
  AND (a.code ~ '^(GRID|WEST|EAST|NORTH|SOUTH)-[0-9]+-[0-9]+$'
    OR b.code ~ '^(GRID|WEST|EAST|NORTH|SOUTH)-[0-9]+-[0-9]+$');

INSERT INTO junctions (code, point)
SELECT code, ST_SetSRID(ST_MakePoint(500000 + x, 3900000 + y), 32654)
FROM (VALUES
    ('TOWN-W1', -4300, -1250),
    ('TOWN-W2', -3650, -1440),
    ('TOWN-W3', -2850, -1000),
    ('TOWN-W4', -3340, -370),
    ('TOWN-W5', -2420, -220),
    ('TOWN-W6', -1770, 400),
    ('TOWN-N1', -2500, 2400),
    ('TOWN-N2', -1350, 2780),
    ('TOWN-N3', -300, 2580),
    ('TOWN-N4', 880, 2960),
    ('TOWN-N5', 2050, 2550),
    ('TOWN-N6', 2950, 2180),
    ('TOWN-N7', 750, 1810),
    ('TOWN-N8', 1890, 1350),
    ('TOWN-N9', -550, 1450),
    ('TOWN-E1', 2450, 240),
    ('TOWN-E2', 3450, 100),
    ('TOWN-E3', 4680, 500),
    ('TOWN-E4', 5830, 930),
    ('TOWN-E5', 7040, 570),
    ('TOWN-E6', 5470, -530),
    ('TOWN-E7', 4070, -840),
    ('TOWN-E8', 3050, -1040),
    ('TOWN-E9', 4460, 1650),
    ('TOWN-E10', 5690, 1980),
    ('TOWN-E11', 6860, 1610),
    ('TOWN-S1', -1450, -1530),
    ('TOWN-S2', -1200, -2790),
    ('TOWN-S3', -100, -3280),
    ('TOWN-S4', 1180, -2860),
    ('TOWN-S5', 2290, -2140),
    ('TOWN-S6', 600, -1390),
    ('TOWN-S7', -570, -740),
    ('TOWN-S8', 1290, -550),
    ('TOWN-S9', 2190, -930)
) AS locations(code, x, y)
ON CONFLICT (code) DO NOTHING;

-- 幹線と生活道路を連続した経路で記述し、隣接する交差点ごとに登録する。
WITH routes(kind, stops) AS (
    VALUES
        ('arterial', ARRAY['TOWN-W1', 'TOWN-W2', 'TOWN-W3', 'TOWN-W5', 'TOWN-W6', 'D', 'C', 'E', 'TOWN-E1', 'TOWN-E2', 'TOWN-E3', 'TOWN-E4', 'TOWN-E5']),
        ('arterial', ARRAY['TOWN-W3', 'TOWN-S1', 'TOWN-S2', 'TOWN-S3', 'TOWN-S4', 'TOWN-S5', 'TOWN-E8', 'TOWN-E2']),
        ('arterial', ARRAY['TOWN-W6', 'TOWN-N1', 'TOWN-N2', 'TOWN-N3', 'TOWN-N4', 'TOWN-N5', 'TOWN-N6', 'TOWN-E9', 'TOWN-E10', 'TOWN-E11', 'TOWN-E5']),
        ('arterial', ARRAY['TOWN-N4', 'TOWN-N7', 'TOWN-N8', 'TOWN-E1', 'TOWN-S9', 'TOWN-S5']),
        ('local', ARRAY['TOWN-W1', 'TOWN-W4', 'TOWN-W3']),
        ('local', ARRAY['TOWN-W4', 'TOWN-W5']),
        ('local', ARRAY['TOWN-W5', 'TOWN-S1']),
        ('local', ARRAY['TOWN-N2', 'TOWN-N9', 'TOWN-N3']),
        ('local', ARRAY['TOWN-N9', 'D']),
        ('local', ARRAY['TOWN-N9', 'TOWN-N7']),
        ('local', ARRAY['TOWN-N5', 'TOWN-N8']),
        ('local', ARRAY['TOWN-E2', 'TOWN-E9', 'TOWN-E3', 'TOWN-E10', 'TOWN-E4', 'TOWN-E6', 'TOWN-E7', 'TOWN-E8']),
        ('local', ARRAY['TOWN-E7', 'TOWN-E3']),
        ('local', ARRAY['TOWN-E11', 'TOWN-E4']),
        ('local', ARRAY['TOWN-S1', 'TOWN-S7', 'A']),
        ('local', ARRAY['TOWN-S7', 'TOWN-S6', 'B']),
        ('local', ARRAY['TOWN-S7', 'TOWN-S2']),
        ('local', ARRAY['TOWN-S6', 'TOWN-S3']),
        ('local', ARRAY['TOWN-S6', 'TOWN-S4']),
        ('local', ARRAY['TOWN-S6', 'TOWN-S8', 'B']),
        ('local', ARRAY['TOWN-S8', 'TOWN-S9']),
        ('local', ARRAY['TOWN-S8', 'E']),
        ('local', ARRAY['TOWN-S9', 'TOWN-E8'])
), segments AS (
    SELECT kind, stops[i] AS start_code, stops[i + 1] AS end_code
    FROM routes CROSS JOIN LATERAL generate_series(1, cardinality(stops) - 1) AS i
)
INSERT INTO roads (start_id, end_id, road_kind)
SELECT LEAST(a.id, b.id), GREATEST(a.id, b.id), kind
FROM segments
JOIN junctions AS a ON a.code = segments.start_code
JOIN junctions AS b ON b.code = segments.end_code
ON CONFLICT (start_id, end_id) WHERE retired_at IS NULL
DO UPDATE SET road_kind = EXCLUDED.road_kind;

COMMIT;
