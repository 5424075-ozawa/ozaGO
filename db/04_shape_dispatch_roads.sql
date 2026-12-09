\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

-- 街区ごとに幅を変え、道路の列と行を少しずつずらす。
WITH columns(col, x, y_offset) AS (
    VALUES (0, 501500, 0), (1, 502080, 170), (2, 502980, 300),
           (3, 503570, 180), (4, 504680, -40), (5, 505470, -210),
           (6, 506080, -60), (7, 507200, 230)
), rows(row, y, x_offset) AS (
    VALUES (0, 3898920, 240), (1, 3899600, 0), (2, 3900400, -140),
           (3, 3901120, 40), (4, 3902060, 290)
)
UPDATE junctions AS j
SET point = ST_SetSRID(ST_MakePoint(x + x_offset, y + y_offset), 32654)
FROM columns CROSS JOIN rows
WHERE j.code = format('GRID-%s-%s', col, row);

-- 通りを一部途切れさせ、街区を横切る斜めの道を入れる。
WITH gaps(from_code, to_code) AS (
    VALUES ('GRID-0-0', 'GRID-0-1'), ('GRID-0-4', 'GRID-1-4'),
           ('GRID-2-1', 'GRID-2-2'), ('GRID-3-3', 'GRID-4-3'),
           ('GRID-4-0', 'GRID-5-0'), ('GRID-5-2', 'GRID-5-3'),
           ('GRID-6-4', 'GRID-7-4'), ('GRID-7-0', 'GRID-7-1')
)
UPDATE roads AS r
SET retired_at = CURRENT_TIMESTAMP
FROM gaps
JOIN junctions AS a ON a.code = gaps.from_code
JOIN junctions AS b ON b.code = gaps.to_code
WHERE r.start_id = LEAST(a.id, b.id) AND r.end_id = GREATEST(a.id, b.id)
  AND r.retired_at IS NULL;

WITH links(from_code, to_code) AS (
    VALUES ('D', 'GRID-0-3'), ('GRID-0-1', 'GRID-1-0'),
           ('GRID-1-3', 'GRID-2-4'), ('GRID-2-2', 'GRID-3-3'),
           ('GRID-4-2', 'GRID-5-1'), ('GRID-5-3', 'GRID-6-4'),
           ('GRID-6-1', 'GRID-7-2')
)
INSERT INTO roads (start_id, end_id)
SELECT LEAST(a.id, b.id), GREATEST(a.id, b.id)
FROM links
JOIN junctions AS a ON a.code = links.from_code
JOIN junctions AS b ON b.code = links.to_code
ON CONFLICT (start_id, end_id) WHERE retired_at IS NULL DO NOTHING;

COMMIT;
