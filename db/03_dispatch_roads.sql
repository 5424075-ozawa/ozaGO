\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

-- 既存のA〜Eに街区をつなぐ。間隔は800mで、東西に5kmを超える。
INSERT INTO junctions (code, point)
SELECT format('GRID-%s-%s', col, row),
       ST_SetSRID(ST_MakePoint(501600 + 800 * col, 3898800 + 800 * row), 32654)
FROM generate_series(0, 7) AS col
CROSS JOIN generate_series(0, 4) AS row
ORDER BY col, row
ON CONFLICT (code) DO NOTHING;

WITH pairs AS (
    SELECT format('GRID-%s-%s', col, row) AS from_code,
           format('GRID-%s-%s', col + step.dx, row + step.dy) AS to_code
    FROM generate_series(0, 7) AS col
    CROSS JOIN generate_series(0, 4) AS row
    CROSS JOIN (VALUES (1, 0), (0, 1)) AS step(dx, dy)
    WHERE col + step.dx <= 7 AND row + step.dy <= 4
    UNION ALL
    SELECT * FROM (VALUES ('E', 'GRID-0-2'), ('B', 'GRID-0-1')) AS links
)
INSERT INTO roads (start_id, end_id)
SELECT LEAST(a.id, b.id), GREATEST(a.id, b.id)
FROM pairs
JOIN junctions AS a ON a.code = pairs.from_code
JOIN junctions AS b ON b.code = pairs.to_code
ON CONFLICT (start_id, end_id) WHERE retired_at IS NULL DO NOTHING;

COMMIT;
