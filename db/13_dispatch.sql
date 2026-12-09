\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ozago, public;

CREATE TABLE dispatch_policies (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    step_m integer NOT NULL CHECK (step_m > 0),
    max_m integer NOT NULL CHECK (max_m >= step_m AND max_m % step_m = 0),
    distance_scale_m integer NOT NULL CHECK (distance_scale_m > 0),
    time_scale_s integer NOT NULL CHECK (time_scale_s > 0),
    distance_weight numeric NOT NULL CHECK (distance_weight >= 0),
    time_weight numeric NOT NULL CHECK (time_weight >= 0),
    direction_weight numeric NOT NULL CHECK (direction_weight >= 0),
    CHECK (distance_weight + time_weight + direction_weight = 1)
);

CREATE TABLE simulation_runs (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    policy_id integer NOT NULL REFERENCES dispatch_policies(id),
    mode text NOT NULL CHECK (mode IN ('normal', 'validation')),
    state text NOT NULL CHECK (state IN ('running', 'paused', 'draining', 'stopped')),
    speed_kmh numeric NOT NULL CHECK (speed_kmh BETWEEN 1 AND 100),
    time_factor numeric NOT NULL CHECK (time_factor BETWEEN 1 AND 60),
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    virtual_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    stopped_at timestamptz
);
CREATE UNIQUE INDEX simulation_runs_one_active ON simulation_runs ((true)) WHERE state <> 'stopped';

CREATE TABLE ride_requests (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    passenger_id integer NOT NULL REFERENCES users(id),
    run_id integer NOT NULL REFERENCES simulation_runs(id),
    fare_rule_id integer NOT NULL REFERENCES fare_rules(id),
    receipt_token uuid NOT NULL,
    pickup_road_id integer NOT NULL REFERENCES roads(id),
    pickup_position numeric(3,2) NOT NULL CHECK (pickup_position BETWEEN 0 AND 1),
    destination_road_id integer NOT NULL REFERENCES roads(id),
    destination_position numeric(3,2) NOT NULL CHECK (destination_position BETWEEN 0 AND 1),
    estimate_m numeric NOT NULL CHECK (estimate_m > 0),
    requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    requested_virtual_at timestamptz NOT NULL,
    state text NOT NULL DEFAULT 'searching'
        CHECK (state IN ('searching', 'offering', 'assigned', 'completed', 'cancelled', 'failed')),
    UNIQUE (passenger_id, receipt_token)
);
CREATE UNIQUE INDEX ride_requests_active_passenger ON ride_requests (passenger_id)
WHERE state IN ('searching', 'offering', 'assigned');

CREATE TABLE dispatch_attempts (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id integer NOT NULL REFERENCES ride_requests(id),
    radius_m integer NOT NULL CHECK (radius_m > 0),
    evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE dispatch_candidates (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    attempt_id integer NOT NULL REFERENCES dispatch_attempts(id),
    assignment_id integer NOT NULL REFERENCES driver_assignments(id),
    road_id integer NOT NULL REFERENCES roads(id),
    position numeric NOT NULL CHECK (position BETWEEN 0 AND 1),
    direction smallint NOT NULL CHECK (direction IN (-1, 1)),
    straight_m numeric NOT NULL CHECK (straight_m >= 0),
    shortest_m numeric NOT NULL CHECK (shortest_m >= 0),
    directed_m numeric NOT NULL CHECK (directed_m >= 0),
    eta_seconds numeric NOT NULL CHECK (eta_seconds >= 0),
    score numeric NOT NULL CHECK (score >= 0),
    rank integer NOT NULL CHECK (rank > 0),
    route geometry(LineString, 32654) NOT NULL,
    UNIQUE (attempt_id, assignment_id),
    UNIQUE (attempt_id, rank)
);

CREATE TABLE dispatch_offers (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    candidate_id integer NOT NULL UNIQUE REFERENCES dispatch_candidates(id),
    request_id integer NOT NULL REFERENCES ride_requests(id),
    vehicle_id integer NOT NULL REFERENCES vehicles(id),
    offered_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > offered_at),
    resolved_at timestamptz,
    state text NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending', 'accepted', 'rejected', 'expired', 'cancelled'))
);
CREATE UNIQUE INDEX dispatch_offers_pending_request ON dispatch_offers (request_id) WHERE state = 'pending';
CREATE UNIQUE INDEX dispatch_offers_pending_vehicle ON dispatch_offers (vehicle_id) WHERE state = 'pending';
CREATE UNIQUE INDEX dispatch_offers_accepted_request ON dispatch_offers (request_id) WHERE state = 'accepted';
CREATE INDEX dispatch_offers_pending_deadline ON dispatch_offers (expires_at) WHERE state = 'pending';
CREATE INDEX vehicle_positions_available_point ON vehicle_positions USING gist (point) WHERE state = 'available';

CREATE FUNCTION lock_writes() RETURNS void LANGUAGE sql AS $$
    SELECT pg_advisory_xact_lock(4655, 1);
$$;

CREATE FUNCTION dispatch_score(
    p dispatch_policies, shortest_m numeric, directed_m numeric, eta numeric
) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
    SELECT round(
        (p).distance_weight * least(shortest_m / (p).distance_scale_m, 1)
        + (p).time_weight * least(eta / (p).time_scale_s, 1)
        + (p).direction_weight * coalesce(greatest(0, 1 - shortest_m / nullif(directed_m, 0)), 0),
        9
    );
$$;

INSERT INTO dispatch_policies (
    step_m, max_m, distance_scale_m, time_scale_s, distance_weight, time_weight, direction_weight
) VALUES (500, 5000, 5000, 600, 0.2, 0.6, 0.2);

INSERT INTO simulation_runs (policy_id, mode, state, speed_kmh, time_factor)
SELECT id, 'normal', 'running', 30, 8 FROM dispatch_policies;

COMMIT;
