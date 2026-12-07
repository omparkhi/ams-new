/**
 * Shared browser geolocation helper for attendance verification.
 * Resolves to { latitude: null, longitude: null } without throwing if GPS is unavailable or denied.
 */
export function getCurrentCoordinates(timeoutMs = 6000) {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ latitude: null, longitude: null });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude
      }),
      () => resolve({ latitude: null, longitude: null }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 }
    );
  });
}
