-- Add compressed telemetry array column [elapsedSec, distanceKm, speedKmh, altitudeM] to trips
ALTER TABLE trips ADD COLUMN telemetry_json TEXT;
