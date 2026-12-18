import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './GeofenceMapPicker.css';

const DEFAULT_LAT = 20.5937;
const DEFAULT_LON = 78.9629;

function parseCoord(val) {
  const num = parseFloat(val);
  return Number.isFinite(num) ? num : null;
}

function metersOffsetToLatLng(centerLat, centerLon, eastMeters, northMeters) {
  const latRad = (centerLat * Math.PI) / 180;
  const dLat = northMeters / 111320.0;
  const dLon = eastMeters / (111320.0 * Math.max(0.05, Math.cos(latRad)));
  return L.latLng(centerLat + dLat, centerLon + dLon);
}

function rotatePoint(x, y, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [x * cos - y * sin, x * sin + y * cos];
}

function createPinIcon() {
  return L.divIcon({
    className: 'geo-custom-pin-wrap',
    iconSize: [28, 36],
    iconAnchor: [14, 34],
    html: `
      <div class="geo-pin-pulse"></div>
      <svg width="28" height="36" viewBox="0 0 30 38" fill="none" xmlns="http://www.w3.org/2000/svg" class="geo-pin-svg">
        <path d="M15 1C7.8203 1 2 6.8203 2 14C2 23.75 15 36.5 15 36.5C15 36.5 28 23.75 28 14C28 6.8203 22.1797 1 15 1Z" fill="#6857DF" stroke="#FFFFFF" stroke-width="2.2"/>
        <circle cx="15" cy="14" r="5" fill="#FFFFFF"/>
      </svg>
    `,
  });
}

function createLabelIcon(text, extraClass = '') {
  return L.divIcon({
    className: `geo-room-label-wrap ${extraClass}`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `<span class="geo-room-label-pill ${extraClass}">${text}</span>`,
  });
}

function haversineApproxMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildLightRoomGrid(layerGroup, centerLat, centerLon, spanMeters = 40, stepMeters = 2, majorEvery = 10) {
  layerGroup.clearLayers();
  for (let m = -spanMeters; m <= spanMeters; m += stepMeters) {
    const isMajor = m % majorEvery === 0;
    const lineOpts = {
      color: isMajor ? '#CBD5E1' : '#E2E8F0',
      weight: isMajor ? 1.15 : 0.75,
      opacity: isMajor ? 0.95 : 0.75,
      interactive: false,
    };
    layerGroup.addLayer(
      L.polyline(
        [
          metersOffsetToLatLng(centerLat, centerLon, m, -spanMeters),
          metersOffsetToLatLng(centerLat, centerLon, m, spanMeters),
        ],
        lineOpts
      )
    );
    layerGroup.addLayer(
      L.polyline(
        [
          metersOffsetToLatLng(centerLat, centerLon, -spanMeters, m),
          metersOffsetToLatLng(centerLat, centerLon, spanMeters, m),
        ],
        lineOpts
      )
    );
  }
}

function buildRoomOverlay(layerGroup, centerLat, centerLon, roomConfig) {
  layerGroup.clearLayers();
  const w = Math.max(3, Math.min(80, Number(roomConfig?.width) || 10));
  const l = Math.max(3, Math.min(80, Number(roomConfig?.length) || 8));
  const rot = Number(roomConfig?.rotation) || 0;
  const doorSide = roomConfig?.doorSide || 'bottom';

  const hw = w / 2;
  const hl = l / 2;

  const rawCorners = [
    [-hw, hl],
    [hw, hl],
    [hw, -hl],
    [-hw, -hl],
  ];

  const latLngCorners = rawCorners.map(([x, y]) => {
    const [rx, ry] = rotatePoint(x, y, -rot);
    return metersOffsetToLatLng(centerLat, centerLon, rx, ry);
  });

  // Crisp White & Slate-Gray architectural room rectangle
  const roomPoly = L.polygon(latLngCorners, {
    color: '#64748B',
    weight: 2,
    dashArray: '5 4',
    fillColor: '#FFFFFF',
    fillOpacity: 0.92,
    interactive: false,
  });
  layerGroup.addLayer(roomPoly);

  // Dimension pills (Width on top wall, Length on right wall)
  const [topLabelX, topLabelY] = rotatePoint(0, hl + 0.9, -rot);
  layerGroup.addLayer(
    L.marker(metersOffsetToLatLng(centerLat, centerLon, topLabelX, topLabelY), {
      icon: createLabelIcon(`${w}m`, 'is-dim'),
      interactive: false,
    })
  );

  const [rightLabelX, rightLabelY] = rotatePoint(hw + 1.2, 0, -rot);
  layerGroup.addLayer(
    L.marker(metersOffsetToLatLng(centerLat, centerLon, rightLabelX, rightLabelY), {
      icon: createLabelIcon(`${l}m`, 'is-dim'),
      interactive: false,
    })
  );

  // Clean white-gray Door indicator on wall edge
  if (doorSide !== 'none') {
    const doorWidthHalf = Math.min(1.0, (doorSide === 'top' || doorSide === 'bottom' ? w : l) * 0.22);
    let doorLocalCenter = [0, -hl];
    let doorSegment = [
      [-doorWidthHalf, -hl],
      [doorWidthHalf, -hl],
    ];
    if (doorSide === 'top') {
      doorLocalCenter = [0, hl];
      doorSegment = [
        [-doorWidthHalf, hl],
        [doorWidthHalf, hl],
      ];
    } else if (doorSide === 'left') {
      doorLocalCenter = [-hw, 0];
      doorSegment = [
        [-hw, -doorWidthHalf],
        [-hw, doorWidthHalf],
      ];
    } else if (doorSide === 'right') {
      doorLocalCenter = [hw, 0];
      doorSegment = [
        [hw, -doorWidthHalf],
        [hw, doorWidthHalf],
      ];
    }

    const doorPts = doorSegment.map(([dx, dy]) => {
      const [rx, ry] = rotatePoint(dx, dy, -rot);
      return metersOffsetToLatLng(centerLat, centerLon, rx, ry);
    });
    layerGroup.addLayer(
      L.polyline(doorPts, {
        color: '#475569',
        weight: 4.5,
        opacity: 1,
        interactive: false,
      })
    );

    const [dcx, dcy] = rotatePoint(doorLocalCenter[0], doorLocalCenter[1], -rot);
    layerGroup.addLayer(
      L.marker(metersOffsetToLatLng(centerLat, centerLon, dcx, dcy), {
        icon: createLabelIcon('Door', 'is-door'),
        interactive: false,
      })
    );
  }

  return roomPoly;
}

/**
 * Clean Leaflet map visualizer with Satellite, Street, and White-Gray Inside Room meter grid layers,
 * draggable center pin, and live circular geofence radius boundary.
 */
export default function GeofenceMapPicker({
  latitude,
  longitude,
  radius = 25,
  accuracyMeters = null,
  onCoordinatesChange,
  variant = 'light',
  height = 320,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const accuracyCircleRef = useRef(null);
  const satLayerRef = useRef(null);
  const streetLayerRef = useRef(null);
  const roomGridRef = useRef(null);
  const roomOverlayRef = useRef(null);
  const lastFittedCenterRef = useRef(null);
  const onCoordsRef = useRef(onCoordinatesChange);

  const [mapStyle, setMapStyle] = useState('satellite');
  const [roomConfig, setRoomConfig] = useState({
    width: 10,
    length: 8,
    doorSide: 'bottom',
    rotation: 0,
  });

  const mapStyleRef = useRef(mapStyle);
  const roomConfigRef = useRef(roomConfig);

  useEffect(() => {
    onCoordsRef.current = onCoordinatesChange;
  }, [onCoordinatesChange]);

  useEffect(() => {
    mapStyleRef.current = mapStyle;
  }, [mapStyle]);

  useEffect(() => {
    roomConfigRef.current = roomConfig;
  }, [roomConfig]);

  const parsedLat = parseCoord(latitude);
  const parsedLon = parseCoord(longitude);
  const hasValidCoords =
    parsedLat !== null &&
    parsedLon !== null &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLon >= -180 &&
    parsedLon <= 180;

  const safeRadius = Math.max(3, Math.min(500, Number(radius) || 25));

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const initLat = hasValidCoords ? parsedLat : DEFAULT_LAT;
    const initLon = hasValidCoords ? parsedLon : DEFAULT_LON;

    const map = L.map(containerRef.current, {
      center: [initLat, initLon],
      zoom: hasValidCoords ? 18 : 5,
      maxZoom: 23,
      zoomControl: false,
      attributionControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const satLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 23, maxNativeZoom: 19 }
    );
    const streetLayer = L.tileLayer(
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 23, maxNativeZoom: 19 }
    );

    const roomGrid = L.layerGroup();
    const roomOverlay = L.layerGroup().addTo(map);

    satLayer.addTo(map);
    satLayerRef.current = satLayer;
    streetLayerRef.current = streetLayer;
    roomGridRef.current = roomGrid;
    roomOverlayRef.current = roomOverlay;

    const marker = L.marker([initLat, initLon], {
      draggable: Boolean(onCoordsRef.current),
      icon: createPinIcon(),
      autoPan: true,
    }).addTo(map);

    const circle = L.circle([initLat, initLon], {
      radius: safeRadius,
      color: '#6857DF',
      weight: 2.2,
      opacity: 0.95,
      fillColor: '#7C6CE6',
      fillOpacity: 0.22,
    }).addTo(map);

    const accCircle = L.circle([initLat, initLon], {
      radius: accuracyMeters && accuracyMeters > 0 ? accuracyMeters : 0,
      color: '#F59E0B',
      weight: 1.5,
      dashArray: '5 5',
      fillColor: '#FBBF24',
      fillOpacity: 0.05,
    });
    if (accuracyMeters && accuracyMeters > 0) {
      accCircle.addTo(map);
    }

    const syncOverlaysAtPos = (latlng) => {
      circle.setLatLng(latlng);
      accCircle.setLatLng(latlng);
      if (mapStyleRef.current === 'room') {
        buildLightRoomGrid(roomGrid, latlng.lat, latlng.lng);
        buildRoomOverlay(roomOverlay, latlng.lat, latlng.lng, roomConfigRef.current);
      }
    };

    const commitPosition = (latlng) => {
      syncOverlaysAtPos(latlng);
      if (onCoordsRef.current) {
        onCoordsRef.current(latlng.lat.toFixed(7), latlng.lng.toFixed(7));
      }
    };

    marker.on('drag', (e) => {
      syncOverlaysAtPos(e.target.getLatLng());
    });

    marker.on('dragend', (e) => {
      commitPosition(e.target.getLatLng());
    });

    map.on('click', (e) => {
      if (!onCoordsRef.current) return;
      marker.setLatLng(e.latlng);
      commitPosition(e.latlng);
    });

    if (hasValidCoords) {
      try {
        map.fitBounds(circle.getBounds(), { padding: [38, 38], maxZoom: 19 });
        lastFittedCenterRef.current = [initLat, initLon];
      } catch (e) { }
    }

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;
    accuracyCircleRef.current = accCircle;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(containerRef.current);

    const timerId = setTimeout(() => {
      map.invalidateSize({ animate: false });
      if (hasValidCoords) {
        try {
          map.fitBounds(circle.getBounds(), { padding: [38, 38], maxZoom: mapStyleRef.current === 'room' ? 21 : 19 });
        } catch (e) { }
      }
    }, 360);

    return () => {
      clearTimeout(timerId);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
      accuracyCircleRef.current = null;
      roomGridRef.current = null;
      roomOverlayRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const sat = satLayerRef.current;
    const street = streetLayerRef.current;
    const grid = roomGridRef.current;
    const roomOverlay = roomOverlayRef.current;
    const circle = circleRef.current;
    if (!map || !sat || !street || !grid || !roomOverlay) return;

    if (mapStyle === 'satellite') {
      if (map.hasLayer(street)) map.removeLayer(street);
      if (map.hasLayer(grid)) map.removeLayer(grid);
      if (!map.hasLayer(sat)) sat.addTo(map);
      roomOverlay.clearLayers();
      if (map.getZoom() > 19) map.setZoom(19);
    } else if (mapStyle === 'street') {
      if (map.hasLayer(sat)) map.removeLayer(sat);
      if (map.hasLayer(grid)) map.removeLayer(grid);
      if (!map.hasLayer(street)) street.addTo(map);
      roomOverlay.clearLayers();
      if (map.getZoom() > 19) map.setZoom(19);
    } else {
      if (map.hasLayer(sat)) map.removeLayer(sat);
      if (map.hasLayer(street)) map.removeLayer(street);
      if (!map.hasLayer(grid)) grid.addTo(map);
      if (hasValidCoords) {
        buildLightRoomGrid(grid, parsedLat, parsedLon);
        const roomPoly = buildRoomOverlay(roomOverlay, parsedLat, parsedLon, roomConfig);
        if (circle) {
          try {
            const bounds = roomPoly.getBounds().extend(circle.getBounds());
            map.fitBounds(bounds, { padding: [36, 36], maxZoom: 21 });
          } catch (e) { }
        }
      }
    }

    if (circle) {
      circle.bringToFront();
      circle.setStyle({
        color: '#6857DF',
        fillColor: '#7C6CE6',
        fillOpacity: mapStyle === 'room' ? 0.16 : 0.22,
      });
    }
    map.invalidateSize({ animate: false });
  }, [mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    const circle = circleRef.current;
    const accCircle = accuracyCircleRef.current;
    const grid = roomGridRef.current;
    const roomOverlay = roomOverlayRef.current;
    if (!map || !marker || !circle || !roomOverlay) return;

    circle.setRadius(safeRadius);

    if (hasValidCoords) {
      const nextLatLng = L.latLng(parsedLat, parsedLon);
      marker.setLatLng(nextLatLng);
      circle.setLatLng(nextLatLng);

      if (accCircle) {
        accCircle.setLatLng(nextLatLng);
        if (accuracyMeters && accuracyMeters > 0) {
          accCircle.setRadius(accuracyMeters);
          if (!map.hasLayer(accCircle)) accCircle.addTo(map);
        } else if (map.hasLayer(accCircle)) {
          map.removeLayer(accCircle);
        }
      }

      let roomPoly = null;
      if (mapStyle === 'room' && grid) {
        buildLightRoomGrid(grid, parsedLat, parsedLon);
        roomPoly = buildRoomOverlay(roomOverlay, parsedLat, parsedLon, roomConfig);
        circle.bringToFront();
      } else {
        roomOverlay.clearLayers();
      }

      const prev = lastFittedCenterRef.current;
      const movedFar =
        !prev || haversineApproxMeters(prev[0], prev[1], parsedLat, parsedLon) > 60;
      if (movedFar) {
        try {
          const targetBounds = roomPoly
            ? roomPoly.getBounds().extend(circle.getBounds())
            : circle.getBounds();
          map.fitBounds(targetBounds, { padding: [38, 38], maxZoom: mapStyle === 'room' ? 21 : 19 });
          lastFittedCenterRef.current = [parsedLat, parsedLon];
        } catch (e) { }
      }
    } else {
      roomOverlay.clearLayers();
    }
  }, [
    parsedLat,
    parsedLon,
    hasValidCoords,
    safeRadius,
    accuracyMeters,
    roomConfig.width,
    roomConfig.length,
    roomConfig.doorSide,
    roomConfig.rotation,
    mapStyle,
  ]);

  const handleFitBounds = () => {
    const map = mapRef.current;
    const circle = circleRef.current;
    if (!map || !circle || !hasValidCoords) return;
    map.invalidateSize({ animate: false });
    try {
      map.fitBounds(circle.getBounds(), { padding: [38, 38], maxZoom: mapStyle === 'room' ? 21 : 19 });
      lastFittedCenterRef.current = [parsedLat, parsedLon];
    } catch (e) { }
  };

  return (
    <div className={`geo-map-wrapper geo-map-${variant} ${mapStyle === 'room' ? 'is-room-mode' : ''}`}>
      <div className="geo-map-toolbar">
        <div className="geo-style-toggle" role="group" aria-label="Map layer mode">
          <button
            type="button"
            className={`geo-style-btn ${mapStyle === 'satellite' ? 'active' : ''}`}
            onClick={() => setMapStyle('satellite')}
          >
            Satellite
          </button>
          <button
            type="button"
            className={`geo-style-btn ${mapStyle === 'street' ? 'active' : ''}`}
            onClick={() => setMapStyle('street')}
          >
            Street
          </button>
          <button
            type="button"
            className={`geo-style-btn ${mapStyle === 'room' ? 'active' : ''}`}
            onClick={() => setMapStyle('room')}
          >
            Inside Room
          </button>
        </div>

        <button
          type="button"
          className="geo-recenter-btn"
          onClick={handleFitBounds}
          title="Fit boundary circle in view"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="2.5" />
            <line x1="12" y1="2" x2="12" y2="5" />
            <line x1="12" y1="19" x2="12" y2="22" />
            <line x1="2" y1="12" x2="5" y2="12" />
            <line x1="19" y1="12" x2="22" y2="12" />
          </svg>
          <span>Fit Circle</span>
        </button>
      </div>

      <div
        ref={containerRef}
        className="geo-map-canvas"
        style={{ height: typeof height === 'number' ? `${height}px` : height }}
      />

      {mapStyle === 'room' && (
        <div className="geo-room-inline-bar">
          <div className="geo-room-inline-field">
            <span>Width (m)</span>
            <input
              type="number"
              min={3}
              max={80}
              value={roomConfig.width}
              onChange={(e) =>
                setRoomConfig((prev) => ({
                  ...prev,
                  width: Math.max(3, Math.min(80, Number(e.target.value) || 3)),
                }))
              }
            />
          </div>
          <div className="geo-room-inline-field">
            <span>Length (m)</span>
            <input
              type="number"
              min={3}
              max={80}
              value={roomConfig.length}
              onChange={(e) =>
                setRoomConfig((prev) => ({
                  ...prev,
                  length: Math.max(3, Math.min(80, Number(e.target.value) || 3)),
                }))
              }
            />
          </div>
          <div className="geo-room-inline-field">
            <span>Door</span>
            <select
              value={roomConfig.doorSide}
              onChange={(e) => setRoomConfig((prev) => ({ ...prev, doorSide: e.target.value }))}
            >
              <option value="bottom">Bottom</option>
              <option value="top">Top</option>
              <option value="left">Left</option>
              <option value="right">Right</option>
              <option value="none">Hide</option>
            </select>
          </div>
          <div className="geo-room-inline-field geo-room-rot-field">
            <span>Rotate ({roomConfig.rotation}°)</span>
            <input
              type="range"
              min={0}
              max={355}
              step={5}
              value={roomConfig.rotation}
              onChange={(e) => setRoomConfig((prev) => ({ ...prev, rotation: Number(e.target.value) }))}
              className="geo-range-slider light"
            />
          </div>
        </div>
      )}

      <div className="geo-map-footer">
        <div className="geo-map-stats">
          <span className="geo-stat-pill">
            Radius: <strong>{safeRadius}m</strong> ({safeRadius * 2}m across)
          </span>
          {mapStyle === 'room' && (
            <span className="geo-stat-pill">
              Room: <strong>{roomConfig.width}m × {roomConfig.length}m</strong>
            </span>
          )}
          {accuracyMeters && accuracyMeters > 0 && (
            <span className="geo-stat-pill geo-stat-warn">
              GPS Drift: ±{accuracyMeters}m
            </span>
          )}
        </div>
        {onCoordinatesChange && (
          <p className="geo-map-hint">
            {mapStyle === 'room'
              ? 'Enter your classroom dimensions in meters above and resize the purple circle so it fits cleanly inside the room walls.'
              : 'Drag the purple pin onto your classroom/building roof and adjust radius so the circle stops before the door or road.'}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Reusable popup modal for Mobile Onboarding visualization & Admin Settings map adjustment.
 */
export function GeofenceMapModal({
  isOpen,
  onClose,
  title = 'Adjust Geofence Boundary on Map',
  subtitle = 'Drag the center pin onto the exact classroom or building roof and resize the radius.',
  latitude,
  longitude,
  radius,
  minRadius = 3,
  maxRadius = 200,
  accuracyMeters = null,
  presets = [
    { val: 10, label: '10m' },
    { val: 25, label: '25m' },
    { val: 50, label: '50m' },
    { val: 100, label: '100m' },
  ],
  onCoordinatesChange,
  onRadiusChange,
  variant = 'light',
}) {
  if (!isOpen) return null;

  const safeRadius = Math.max(minRadius, Math.min(maxRadius, Number(radius) || 25));

  return (
    <div
      className="geo-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`geo-modal-card geo-modal-${variant}`}>
        <div className="geo-modal-header">
          <div className="geo-modal-heading">
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="geo-modal-close-btn"
            onClick={onClose}
            aria-label="Close map visualization"
            title="Close"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="geo-modal-body">
          <GeofenceMapPicker
            latitude={latitude}
            longitude={longitude}
            radius={safeRadius}
            accuracyMeters={accuracyMeters}
            onCoordinatesChange={onCoordinatesChange}
            variant="light"
            height={290}
          />

          {onRadiusChange && (
            <div className="geo-modal-controls">
              <div className="geo-slider-head">
                <span>Boundary Radius</span>
                <strong>{safeRadius} meters</strong>
              </div>

              <input
                type="range"
                min={minRadius}
                max={maxRadius}
                step={1}
                value={safeRadius}
                onChange={(e) => onRadiusChange(Number(e.target.value))}
                className="geo-range-slider light"
              />

              <div className="geo-preset-row">
                {presets.map((p) => (
                  <button
                    key={p.val}
                    type="button"
                    className={`geo-preset-chip ${safeRadius === p.val ? 'active' : ''}`}
                    onClick={() => onRadiusChange(p.val)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="geo-modal-footer">
          <button type="button" className="geo-modal-apply-btn" onClick={onClose}>
            {onRadiusChange ? `Apply Boundary (${safeRadius}m)` : 'Close Preview'}
          </button>
        </div>
      </div>
    </div>
  );
}
