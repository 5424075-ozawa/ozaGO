\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

CREATE TABLE trips (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    offer_id integer NOT NULL UNIQUE REFERENCES dispatch_offers(id),
    state text NOT NULL DEFAULT 'pickup'
        CHECK (state IN ('pickup', 'at_pickup', 'occupied', 'at_destination', 'completed', 'cancelled')),
    pickup_route geometry(LineString, 32654) NOT NULL,
    occupied_route geometry(LineString, 32654) NOT NULL,
    pickup_segments jsonb NOT NULL CHECK (jsonb_typeof(pickup_segments) = 'array'),
    occupied_segments jsonb NOT NULL CHECK (jsonb_typeof(occupied_segments) = 'array'),
    assigned_virtual_at timestamptz NOT NULL,
    pickup_arrived_virtual_at timestamptz,
    boarded_virtual_at timestamptz,
    destination_arrived_virtual_at timestamptz,
    ended_virtual_at timestamptz,
    pickup_m numeric NOT NULL DEFAULT 0 CHECK (pickup_m >= 0),
    occupied_m numeric NOT NULL DEFAULT 0 CHECK (occupied_m >= 0)
);

-- 順序付きの道路上の地点から、履歴用の線を構成する。
CREATE FUNCTION ozago.route_line(points jsonb) RETURNS geometry
LANGUAGE sql STABLE SET search_path = ozago, public AS $$
    SELECT ST_MakeLine(ST_LineInterpolatePoint(g.line, (point->>'fraction')::double precision)
                       ORDER BY ordinal)
    FROM jsonb_array_elements(points) WITH ORDINALITY AS route(point, ordinal)
    JOIN road_geometry AS g ON g.id = (point->>'road_id')::integer
    WHERE g.retired_at IS NULL;
$$;

COMMIT;
