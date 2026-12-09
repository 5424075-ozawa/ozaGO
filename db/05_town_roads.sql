\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

-- 中心街の四方に、外縁部の街区を作る。
WITH districts(code, origin_x, origin_y, y_step) AS (
    VALUES ('WEST', 493600, 3898000, 1000),
           ('EAST', 508400, 3898000, 1000),
           ('NORTH', 501600, 3903100, 1000),
           ('SOUTH', 501600, 3897500, -1000)
)
INSERT INTO junctions (code, point)
SELECT format('%s-%s-%s', code, col, row),
       ST_SetSRID(ST_MakePoint(
           origin_x + 1000 * col + (row % 3) * 110,
           origin_y + y_step * row + (col % 3) * 80
       ), 32654)
FROM districts
CROSS JOIN generate_series(0, 5) AS col
CROSS JOIN generate_series(0, 4) AS row
ORDER BY code, col, row
ON CONFLICT (code) DO NOTHING;

WITH pairs(from_code, to_code) AS (
    SELECT format('%s-%s-%s', code, col, row),
           format('%s-%s-%s', code, col + step.dx, row + step.dy)
    FROM (VALUES ('WEST'), ('EAST'), ('NORTH'), ('SOUTH')) AS districts(code)
    CROSS JOIN generate_series(0, 5) AS col
    CROSS JOIN generate_series(0, 4) AS row
    CROSS JOIN (VALUES (1, 0), (0, 1)) AS step(dx, dy)
    WHERE col + step.dx <= 5 AND row + step.dy <= 4
    UNION ALL
    SELECT * FROM (VALUES
        ('A', 'WEST-5-2'), ('D', 'WEST-5-3'),
        ('GRID-7-1', 'EAST-0-2'), ('GRID-7-3', 'EAST-0-3'),
        ('GRID-1-4', 'NORTH-1-0'), ('GRID-6-4', 'NORTH-5-0'),
        ('GRID-1-0', 'SOUTH-1-0'), ('GRID-6-0', 'SOUTH-5-0')
    ) AS links
)
INSERT INTO roads (start_id, end_id)
SELECT LEAST(a.id, b.id), GREATEST(a.id, b.id)
FROM pairs
JOIN junctions AS a ON a.code = pairs.from_code
JOIN junctions AS b ON b.code = pairs.to_code
ON CONFLICT (start_id, end_id) WHERE retired_at IS NULL DO NOTHING;

COMMIT;
