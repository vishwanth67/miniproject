// Calculates the great-circle distance between two GPS coordinates.
const EARTH_RADIUS_METERS = 6371000;

function haversineDistanceMeters(latitudeA, longitudeA, latitudeB, longitudeB) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const latA = toRadians(latitudeA);
  const latB = toRadians(latitudeB);
  const deltaLat = toRadians(latitudeB - latitudeA);
  const deltaLng = toRadians(longitudeB - longitudeA);
  const rawValue = Math.sin(deltaLat / 2) ** 2
    + Math.cos(latA) * Math.cos(latB) * Math.sin(deltaLng / 2) ** 2;
  const value = Math.min(1, Math.max(0, rawValue));

  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

module.exports = { haversineDistanceMeters };
