/**
 * Shared browser geolocation helper with background watchPosition pre-warming.
 * Eliminates the 30-second stale GPS cache while keeping scan-click latency ~0ms.
 */

let _watchId = null;
let _prewarmRefCount = 0;
let _latestLiveFix = null; // { latitude, longitude, updatedAt }
const _fixWaiters = new Set();

function notifyFixWaiters(fix) {
  if (!_fixWaiters.size) return;
  const callbacks = Array.from(_fixWaiters);
  _fixWaiters.clear();
  callbacks.forEach((cb) => {
    try {
      cb(fix);
    } catch { /* ignore */ }
  });
}

/**
 * Start background live GPS tracking (e.g. while attendance camera is open).
 * Returns a cleanup function that stops watching when no camera views remain active.
 */
export function startGpsPrewarm() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return () => {};
  }

  _prewarmRefCount += 1;

  if (_watchId === null) {
    try {
      _watchId = navigator.geolocation.watchPosition(
        (pos) => {
          _latestLiveFix = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            updatedAt: Date.now(),
          };
          notifyFixWaiters(_latestLiveFix);
        },
        () => { /* ignore background transient errors; getCurrentCoordinates has fallback */ },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    } catch {
      _watchId = null;
    }
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    _prewarmRefCount = Math.max(0, _prewarmRefCount - 1);
    if (_prewarmRefCount === 0 && _watchId !== null) {
      try {
        navigator.geolocation.clearWatch(_watchId);
      } catch { /* ignore */ }
      _watchId = null;
      _latestLiveFix = null;
      _fixWaiters.clear();
    }
  };
}

/**
 * Fetch fresh browser GPS coordinates (no 30s stale cache).
 * Uses pre-warmed watchPosition fix instantaneously if <= 2.5s old,
 * otherwise acquires a fresh un-cached fix (maximumAge: 0).
 */
export function getCurrentCoordinates(timeoutMs = 6000, { maxFreshMs = 2500 } = {}) {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ latitude: null, longitude: null });
      return;
    }

    // 1. Instant hit (0ms) if background live tracker received a fix within <= 2.5s
    if (_latestLiveFix && (Date.now() - _latestLiveFix.updatedAt) <= maxFreshMs) {
      resolve({
        latitude: _latestLiveFix.latitude,
        longitude: _latestLiveFix.longitude,
      });
      return;
    }

    let settled = false;
    let waiterTimer = null;
    let onLiveFix = null;

    const finish = (coords) => {
      if (settled) return;
      settled = true;
      if (waiterTimer) clearTimeout(waiterTimer);
      if (onLiveFix) _fixWaiters.delete(onLiveFix);
      resolve(coords || { latitude: null, longitude: null });
    };

    const requestDirectFresh = () => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          _latestLiveFix = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            updatedAt: Date.now(),
          };
          finish({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
        },
        () => finish(null),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
      );
    };

    // 2. If live watchPosition is already warming up, wait up to 350ms (masked by camera burst)
    if (_watchId !== null) {
      onLiveFix = (fix) => {
        finish({ latitude: fix.latitude, longitude: fix.longitude });
      };
      _fixWaiters.add(onLiveFix);
      waiterTimer = setTimeout(() => {
        if (onLiveFix) _fixWaiters.delete(onLiveFix);
        onLiveFix = null;
        if (_latestLiveFix && (Date.now() - _latestLiveFix.updatedAt) <= 6000) {
          finish({
            latitude: _latestLiveFix.latitude,
            longitude: _latestLiveFix.longitude,
          });
        } else {
          requestDirectFresh();
        }
      }, 350);
      return;
    }

    // 3. Direct un-cached GPS read (maximumAge: 0)
    requestDirectFresh();
  });
}
