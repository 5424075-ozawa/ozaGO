\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

INSERT INTO junctions (code, point)
VALUES
    ('C', ST_SetSRID(ST_MakePoint(500400, 3900400), 32654)),
    ('D', ST_SetSRID(ST_MakePoint(500000, 3900400), 32654)),
    ('E', ST_SetSRID(ST_MakePoint(501200, 3900400), 32654))
ON CONFLICT (code) DO NOTHING;

WITH endpoints AS (
    SELECT
        (SELECT id FROM junctions WHERE code = pair.first_code) AS first_id,
        (SELECT id FROM junctions WHERE code = pair.second_code) AS second_id
    FROM (VALUES ('B', 'C'), ('C', 'D'), ('A', 'D'), ('C', 'E'))
        AS pair(first_code, second_code)
)
INSERT INTO roads (start_id, end_id)
SELECT CASE WHEN first_id < second_id THEN first_id ELSE second_id END,
       CASE WHEN first_id < second_id THEN second_id ELSE first_id END
FROM endpoints
ON CONFLICT (start_id, end_id) WHERE retired_at IS NULL DO NOTHING;

COMMIT;
