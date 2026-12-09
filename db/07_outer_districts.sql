\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM junctions WHERE code = 'TOWN-E5') THEN
        RAISE EXCEPTION 'Apply 06_town_network.sql first';
    END IF;
END;
$$;

-- 既存の町を囲む外周道路と、外側の住宅街を追加する。
INSERT INTO junctions (code, point)
SELECT code, ST_SetSRID(ST_MakePoint(500000 + x, 3900000 + y), 32654)
FROM (VALUES
    ('RING-01', -6500, -3000),
    ('RING-02', -6900, -1000),
    ('RING-03', -5950, 1500),
    ('RING-04', -4300, 3800),
    ('RING-05', -2150, 4850),
    ('RING-06', 550, 5300),
    ('RING-07', 3100, 4800),
    ('RING-08', 5550, 4200),
    ('RING-09', 8000, 3650),
    ('RING-10', 9700, 1800),
    ('RING-11', 10400, -500),
    ('RING-12', 8800, -2650),
    ('RING-13', 6500, -3850),
    ('RING-14', 3500, -5100),
    ('RING-15', 400, -5500),
    ('RING-16', -2800, -4800),
    ('RING-17', -5200, -4200),
    ('DIST-NW-01', -5620, 1960),
    ('DIST-NW-02', -5290, 2420),
    ('DIST-NW-03', -4960, 2880),
    ('DIST-NW-04', -4630, 3340),
    ('DIST-NW-11', -5967, 2146),
    ('DIST-NW-12', -5596, 2765),
    ('DIST-NW-13', -5295, 3023),
    ('DIST-NW-14', -4990, 3654),
    ('DIST-NW-21', -6224, 2456),
    ('DIST-NW-22', -6032, 2827),
    ('DIST-NW-23', -5519, 3379),
    ('DIST-NW-24', -5359, 3807),
    ('DIST-NW-31', -6600, 2601),
    ('DIST-NW-32', -6230, 3220),
    ('DIST-NW-33', -5928, 3477),
    ('DIST-NW-34', -5623, 4108),
    ('DIST-N-01', 1060, 5200),
    ('DIST-N-02', 1570, 5100),
    ('DIST-N-03', 2080, 5000),
    ('DIST-N-04', 2590, 4900),
    ('DIST-N-11', 1089, 5592),
    ('DIST-N-12', 1748, 5524),
    ('DIST-N-13', 2077, 5362),
    ('DIST-N-14', 2722, 5358),
    ('DIST-N-21', 1256, 5956),
    ('DIST-N-22', 1640, 5942),
    ('DIST-N-23', 2295, 5717),
    ('DIST-N-24', 2716, 5757),
    ('DIST-E-01', 9840, 1340),
    ('DIST-E-02', 9980, 880),
    ('DIST-E-03', 10120, 420),
    ('DIST-E-04', 10260, -40),
    ('DIST-E-11', 10229, 1504),
    ('DIST-E-12', 10464, 937),
    ('DIST-E-13', 10469, 596),
    ('DIST-E-14', 10754, 70),
    ('DIST-E-21', 10656, 1543),
    ('DIST-E-22', 10816, 1225),
    ('DIST-E-23', 10910, 590),
    ('DIST-E-24', 11134, 266),
    ('DIST-E-31', 11033, 1748),
    ('DIST-E-32', 11268, 1182),
    ('DIST-E-33', 11272, 841),
    ('DIST-E-34', 11558, 315),
    ('DIST-S-01', 2880, -5180),
    ('DIST-S-02', 2260, -5260),
    ('DIST-S-03', 1640, -5340),
    ('DIST-S-04', 1020, -5420),
    ('DIST-S-11', 2993, -5619),
    ('DIST-S-12', 2214, -5780),
    ('DIST-S-13', 1780, -5740),
    ('DIST-S-14', 1039, -5957),
    ('DIST-S-21', 2939, -6080),
    ('DIST-S-22', 2494, -6198),
    ('DIST-S-23', 1664, -6209),
    ('DIST-S-24', 1196, -6391),
    ('DIST-S-31', 3109, -6512),
    ('DIST-S-32', 2329, -6673),
    ('DIST-S-33', 1895, -6633),
    ('DIST-S-34', 1154, -6850),
    ('DIST-SW-01', -3280, -4680),
    ('DIST-SW-02', -3760, -4560),
    ('DIST-SW-03', -4240, -4440),
    ('DIST-SW-04', -4720, -4320),
    ('DIST-SW-11', -3339, -5098),
    ('DIST-SW-12', -3963, -5004),
    ('DIST-SW-13', -4266, -4830),
    ('DIST-SW-14', -4881, -4800),
    ('DIST-SW-21', -3527, -5484),
    ('DIST-SW-22', -3892, -5455),
    ('DIST-SW-23', -4502, -5204),
    ('DIST-SW-24', -4906, -5227)
) AS locations(code, x, y)
ON CONFLICT (code) DO NOTHING;

WITH routes(kind, stops) AS (
    VALUES
        ('arterial', ARRAY[
            'RING-01', 'RING-02', 'RING-03', 'DIST-NW-01', 'DIST-NW-02', 'DIST-NW-03', 'DIST-NW-04', 'RING-04',
            'RING-05', 'RING-06', 'DIST-N-01', 'DIST-N-02', 'DIST-N-03', 'DIST-N-04', 'RING-07', 'RING-08',
            'RING-09', 'RING-10', 'DIST-E-01', 'DIST-E-02', 'DIST-E-03', 'DIST-E-04', 'RING-11', 'RING-12',
            'RING-13', 'RING-14', 'DIST-S-01', 'DIST-S-02', 'DIST-S-03', 'DIST-S-04', 'RING-15', 'RING-16',
            'DIST-SW-01', 'DIST-SW-02', 'DIST-SW-03', 'DIST-SW-04', 'RING-17', 'RING-01'
        ]),
        ('local', ARRAY['DIST-NW-11', 'DIST-NW-12', 'DIST-NW-13', 'DIST-NW-14']),
        ('local', ARRAY['DIST-NW-22', 'DIST-NW-23', 'DIST-NW-24']),
        ('local', ARRAY['DIST-NW-31', 'DIST-NW-32', 'DIST-NW-33', 'DIST-NW-34']),
        ('arterial', ARRAY['DIST-NW-01', 'DIST-NW-11', 'DIST-NW-21', 'DIST-NW-31']),
        ('local', ARRAY['DIST-NW-02', 'DIST-NW-12', 'DIST-NW-22']),
        ('local', ARRAY['DIST-NW-13', 'DIST-NW-23', 'DIST-NW-33']),
        ('arterial', ARRAY['DIST-NW-04', 'DIST-NW-14', 'DIST-NW-24', 'DIST-NW-34']),
        ('local', ARRAY['DIST-N-11', 'DIST-N-12', 'DIST-N-13', 'DIST-N-14']),
        ('local', ARRAY['DIST-N-21', 'DIST-N-22', 'DIST-N-23', 'DIST-N-24']),
        ('arterial', ARRAY['DIST-N-01', 'DIST-N-11', 'DIST-N-21']),
        ('local', ARRAY['DIST-N-12', 'DIST-N-22']),
        ('local', ARRAY['DIST-N-03', 'DIST-N-13']),
        ('arterial', ARRAY['DIST-N-04', 'DIST-N-14', 'DIST-N-24']),
        ('local', ARRAY['DIST-N-12', 'DIST-N-23']),
        ('local', ARRAY['DIST-E-11', 'DIST-E-12', 'DIST-E-13', 'DIST-E-14']),
        ('local', ARRAY['DIST-E-21', 'DIST-E-22', 'DIST-E-23', 'DIST-E-24']),
        ('local', ARRAY['DIST-E-31', 'DIST-E-32', 'DIST-E-33', 'DIST-E-34']),
        ('arterial', ARRAY['DIST-E-01', 'DIST-E-11', 'DIST-E-21', 'DIST-E-31']),
        ('local', ARRAY['DIST-E-12', 'DIST-E-22', 'DIST-E-32']),
        ('local', ARRAY['DIST-E-03', 'DIST-E-13', 'DIST-E-23']),
        ('arterial', ARRAY['DIST-E-04', 'DIST-E-14', 'DIST-E-24', 'DIST-E-34']),
        ('local', ARRAY['DIST-S-11', 'DIST-S-12', 'DIST-S-13', 'DIST-S-14']),
        ('local', ARRAY['DIST-S-22', 'DIST-S-23', 'DIST-S-24']),
        ('local', ARRAY['DIST-S-31', 'DIST-S-32', 'DIST-S-33', 'DIST-S-34']),
        ('arterial', ARRAY['DIST-S-01', 'DIST-S-11', 'DIST-S-21', 'DIST-S-31']),
        ('local', ARRAY['DIST-S-12', 'DIST-S-22', 'DIST-S-32']),
        ('local', ARRAY['DIST-S-03', 'DIST-S-13', 'DIST-S-23']),
        ('arterial', ARRAY['DIST-S-04', 'DIST-S-14', 'DIST-S-24', 'DIST-S-34']),
        ('local', ARRAY['DIST-SW-11', 'DIST-SW-12', 'DIST-SW-13', 'DIST-SW-14']),
        ('local', ARRAY['DIST-SW-21', 'DIST-SW-22', 'DIST-SW-23', 'DIST-SW-24']),
        ('arterial', ARRAY['DIST-SW-01', 'DIST-SW-11', 'DIST-SW-21']),
        ('local', ARRAY['DIST-SW-12', 'DIST-SW-22']),
        ('local', ARRAY['DIST-SW-03', 'DIST-SW-13']),
        ('arterial', ARRAY['DIST-SW-04', 'DIST-SW-14', 'DIST-SW-24']),
        ('local', ARRAY['DIST-SW-12', 'DIST-SW-23']),
        ('arterial', ARRAY['TOWN-W1', 'RING-02']),
        ('arterial', ARRAY['TOWN-N1', 'RING-04']),
        ('arterial', ARRAY['TOWN-N4', 'RING-06']),
        ('arterial', ARRAY['TOWN-E10', 'RING-09']),
        ('arterial', ARRAY['TOWN-E5', 'RING-10']),
        ('arterial', ARRAY['TOWN-E6', 'RING-12']),
        ('arterial', ARRAY['TOWN-S5', 'RING-14']),
        ('arterial', ARRAY['TOWN-S3', 'RING-15']),
        ('arterial', ARRAY['TOWN-S2', 'RING-16']),
        ('arterial', ARRAY['TOWN-W2', 'RING-01'])
), segments AS (
    SELECT kind, stops[i] AS start_code, stops[i + 1] AS end_code
    FROM routes CROSS JOIN LATERAL generate_series(1, cardinality(stops) - 1) AS i
)
INSERT INTO roads (start_id, end_id, road_kind)
SELECT LEAST(a.id, b.id), GREATEST(a.id, b.id), kind
FROM segments
JOIN junctions AS a ON a.code = segments.start_code
JOIN junctions AS b ON b.code = segments.end_code
ON CONFLICT (start_id, end_id) WHERE retired_at IS NULL DO NOTHING;

COMMIT;
