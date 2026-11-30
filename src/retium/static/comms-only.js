const MAX_FIX_AGE_MS = 5 * 60 * 1000;

export function commsPositionEvent(fix, now = Date.now()) {
  if (!fix) return null;
  const {latitude, longitude, accuracy, timestamp} = fix;
  const age = now - timestamp;
  if (![latitude, longitude, accuracy, timestamp].every(Number.isFinite)
      || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy <= 0 || accuracy > 100_000
      || age < 0 || age > MAX_FIX_AGE_MS) return null;
  return {type: "position.updated", lat: latitude, lon: longitude, accuracy, created_at: Math.floor(timestamp / 1000)};
}

export async function locateForTransmission(cached, geolocation, permitted) {
  if (!permitted) return null;
  const recent = commsPositionEvent(cached);
  if (!geolocation || (recent && Date.now() - cached.timestamp <= 30_000)) return recent;
  const fix = await new Promise(resolve => geolocation.getCurrentPosition(
    ({coords, timestamp}) => resolve({latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy, timestamp}),
    () => resolve(null),
    {enableHighAccuracy: true, maximumAge: 30_000, timeout: 12_000},
  )).catch(() => null);
  return commsPositionEvent(fix) || commsPositionEvent(cached);
}
