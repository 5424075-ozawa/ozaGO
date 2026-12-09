\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM junctions WHERE code = 'RING-01') THEN
        RAISE EXCEPTION 'Apply 07_outer_districts.sql first';
    END IF;
END;
$$;

-- 中心街と住宅地の街区内に、既存の交差点同士を結ぶ生活道路を追加する。
INSERT INTO junctions (code, point)
SELECT code, ST_SetSRID(ST_MakePoint(500000 + x, 3900000 + y), 32654)
FROM (VALUES
    ('LANE-01A', 120, 120),
    ('LANE-01B', 272, 272),
    ('LANE-02A', -164, -616),
    ('LANE-02B', 213, -341),
    ('LANE-03A', 654, 38),
    ('LANE-03B', 958, 184),
    ('LANE-04A', 10046, 1104),
    ('LANE-04B', 10161, 757),
    ('LANE-05A', 10344, 141),
    ('LANE-05B', 10425, 382),
    ('LANE-06A', 10416, 1383),
    ('LANE-06B', 10640, 1274),
    ('LANE-07A', 10586, 741),
    ('LANE-07B', 10719, 977),
    ('LANE-08A', 10678, 467),
    ('LANE-08B', 10931, 339),
    ('LANE-09A', 10828, 1472),
    ('LANE-09B', 11060, 1337),
    ('LANE-10A', 11319, 568),
    ('LANE-10B', 11199, 897),
    ('LANE-11A', 1386, 5258),
    ('LANE-11B', 1775, 5190),
    ('LANE-12A', 2456, 5053),
    ('LANE-12B', 2263, 5230),
    ('LANE-13A', 1296, 5689),
    ('LANE-13B', 1508, 5821),
    ('LANE-14A', 2086, 5536),
    ('LANE-14B', 2459, 5477),
    ('LANE-15A', -5619, 2178),
    ('LANE-15B', -5610, 2482),
    ('LANE-16A', -5072, 3270),
    ('LANE-16B', -5296, 2924),
    ('LANE-17A', -6099, 3003),
    ('LANE-17B', -6088, 2714),
    ('LANE-18A', -5484, 3008),
    ('LANE-18B', -5762, 2937),
    ('LANE-19A', -5292, 3289),
    ('LANE-19B', -5315, 3589),
    ('LANE-20A', -5572, 3567),
    ('LANE-20B', -5613, 3842),
    ('LANE-21A', 2529, -5364),
    ('LANE-21B', 2059, -5434),
    ('LANE-22A', 1230, -5537),
    ('LANE-22B', 1517, -5660),
    ('LANE-23A', 2805, -5934),
    ('LANE-23B', 2834, -6276),
    ('LANE-24A', 1935, -5885),
    ('LANE-24B', 2202, -6060),
    ('LANE-25A', 1564, -5941),
    ('LANE-25B', 1339, -6188),
    ('LANE-26A', 1552, -6452),
    ('LANE-26B', 1983, -6557),
    ('LANE-27A', -3597, -4733),
    ('LANE-27B', -3964, -4650),
    ('LANE-28A', -4604, -4486),
    ('LANE-28B', -4433, -4681),
    ('LANE-29A', -3544, -5195),
    ('LANE-29B', -3756, -5330),
    ('LANE-30A', -4287, -5009),
    ('LANE-30B', -4639, -4936),
    ('LANE-31A', 1586, -346),
    ('LANE-31B', 2023, -48),
    ('LANE-32A', 2651, -148),
    ('LANE-32B', 2880, -635),
    ('LANE-33A', 3668, -152),
    ('LANE-33B', 3905, -507),
    ('LANE-34A', -3581, -1185),
    ('LANE-34B', -3465, -783)
) AS locations(code, x, y)
ON CONFLICT (code) DO NOTHING;

WITH routes(stops) AS (
    VALUES
        (ARRAY['A', 'LANE-01A', 'LANE-01B', 'C']),
        (ARRAY['TOWN-S7', 'LANE-02A', 'LANE-02B', 'B']),
        (ARRAY['B', 'LANE-03A', 'LANE-03B', 'E']),
        (ARRAY['DIST-E-01', 'LANE-04A', 'LANE-04B', 'DIST-E-03']),
        (ARRAY['DIST-E-04', 'LANE-05A', 'LANE-05B', 'DIST-E-13']),
        (ARRAY['DIST-E-11', 'LANE-06A', 'LANE-06B', 'DIST-E-22']),
        (ARRAY['DIST-E-13', 'LANE-07A', 'LANE-07B', 'DIST-E-22']),
        (ARRAY['DIST-E-13', 'LANE-08A', 'LANE-08B', 'DIST-E-24']),
        (ARRAY['DIST-E-21', 'LANE-09A', 'LANE-09B', 'DIST-E-32']),
        (ARRAY['DIST-E-34', 'LANE-10A', 'LANE-10B', 'DIST-E-32']),
        (ARRAY['DIST-N-01', 'LANE-11A', 'LANE-11B', 'DIST-N-03']),
        (ARRAY['DIST-N-04', 'LANE-12A', 'LANE-12B', 'DIST-N-13']),
        (ARRAY['DIST-N-11', 'LANE-13A', 'LANE-13B', 'DIST-N-22']),
        (ARRAY['DIST-N-12', 'LANE-14A', 'LANE-14B', 'DIST-N-14']),
        (ARRAY['DIST-NW-01', 'LANE-15A', 'LANE-15B', 'DIST-NW-12']),
        (ARRAY['DIST-NW-14', 'LANE-16A', 'LANE-16B', 'DIST-NW-12']),
        (ARRAY['DIST-NW-32', 'LANE-17A', 'LANE-17B', 'DIST-NW-21']),
        (ARRAY['DIST-NW-13', 'LANE-18A', 'LANE-18B', 'DIST-NW-22']),
        (ARRAY['DIST-NW-13', 'LANE-19A', 'LANE-19B', 'DIST-NW-24']),
        (ARRAY['DIST-NW-23', 'LANE-20A', 'LANE-20B', 'DIST-NW-34']),
        (ARRAY['DIST-S-01', 'LANE-21A', 'LANE-21B', 'DIST-S-03']),
        (ARRAY['DIST-S-04', 'LANE-22A', 'LANE-22B', 'DIST-S-13']),
        (ARRAY['DIST-S-11', 'LANE-23A', 'LANE-23B', 'DIST-S-31']),
        (ARRAY['DIST-S-13', 'LANE-24A', 'LANE-24B', 'DIST-S-22']),
        (ARRAY['DIST-S-13', 'LANE-25A', 'LANE-25B', 'DIST-S-24']),
        (ARRAY['DIST-S-24', 'LANE-26A', 'LANE-26B', 'DIST-S-32']),
        (ARRAY['DIST-SW-01', 'LANE-27A', 'LANE-27B', 'DIST-SW-03']),
        (ARRAY['DIST-SW-04', 'LANE-28A', 'LANE-28B', 'DIST-SW-13']),
        (ARRAY['DIST-SW-11', 'LANE-29A', 'LANE-29B', 'DIST-SW-22']),
        (ARRAY['DIST-SW-12', 'LANE-30A', 'LANE-30B', 'DIST-SW-14']),
        (ARRAY['TOWN-S8', 'LANE-31A', 'LANE-31B', 'TOWN-E1']),
        (ARRAY['TOWN-E1', 'LANE-32A', 'LANE-32B', 'TOWN-E8']),
        (ARRAY['TOWN-E2', 'LANE-33A', 'LANE-33B', 'TOWN-E7']),
        (ARRAY['TOWN-W2', 'LANE-34A', 'LANE-34B', 'TOWN-W4'])
), segments AS (
    SELECT stops[i] AS start_code, stops[i + 1] AS end_code
    FROM routes CROSS JOIN LATERAL generate_series(1, cardinality(stops) - 1) AS i
)
INSERT INTO roads (start_id, end_id, road_kind)
SELECT LEAST(a.id, b.id), GREATEST(a.id, b.id), 'local'
FROM segments
JOIN junctions AS a ON a.code = segments.start_code
JOIN junctions AS b ON b.code = segments.end_code
ON CONFLICT (start_id, end_id) WHERE retired_at IS NULL DO NOTHING;

COMMIT;
