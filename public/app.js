/* ==========================================================================
   FlightRadar Lite — Frontend Application
   Vanilla JS + Leaflet 1.9.4 + AirLabs API (via Node/Express backend)
   ========================================================================== */

(() => {
  'use strict';

  // -------------------------------------------------------------------------
  // Constants & Configuration
  // -------------------------------------------------------------------------
  const MAX_TRAIL_POINTS = 25;
  const MAX_LIST_RENDERED = 180;
  const MOVE_DEBOUNCE_MS = 550;
  const MIN_ANIM_DURATION_MS = 1200;
  const MAX_ANIM_DURATION_MS = 8500;
  const SAME_BOUNDS_COOLDOWN_MS = 8000;
  const INITIAL_CENTER = [48.5, 8.5];
  const INITIAL_ZOOM = 5;

  const REGION_PRESETS = {
    europe: { center: [48.5, 8.5], zoom: 5 },
    uk: { center: [54.0, -2.5], zoom: 6 },
    north_america: { center: [39.0, -96.5], zoom: 4 },
    india: { center: [22.0, 79.0], zoom: 5 },
    east_asia: { center: [33.5, 118.0], zoom: 4 },
    middle_east: { center: [25.5, 49.0], zoom: 5 },
    global: { center: [22.0, 10.0], zoom: 2 }
  };

  // Top-down commercial twin-jet SVG pointing due North (0 deg), centered at (16,16)
  const AIRCRAFT_SVG_MARKUP =
    '<svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true">' +
    '<path d="M16 2.2 C17.05 2.2 17.75 3.7 17.85 5.8 L17.95 11.4 L21.05 13.45 L21.15 11.9 ' +
    'C21.15 11.55 21.45 11.35 21.8 11.35 C22.15 11.35 22.45 11.55 22.45 11.9 L22.55 14.4 ' +
    'L29.1 18.65 C29.45 18.9 29.6 19.3 29.48 19.7 L29.22 20.5 C29.12 20.8 28.8 20.95 28.48 20.85 ' +
    'L17.95 17.35 L17.75 23.85 L22.05 26.85 C22.3 27.02 22.4 27.32 22.32 27.62 L22.1 28.35 ' +
    'C22.02 28.6 21.74 28.72 21.48 28.62 L16.75 26.85 L16.45 29.25 C16.4 29.6 16.22 29.8 16 29.8 ' +
    'C15.78 29.8 15.6 29.6 15.55 29.25 L15.25 26.85 L10.52 28.62 C10.26 28.72 9.98 28.6 9.9 28.35 ' +
    'L9.68 27.62 C9.6 27.32 9.7 27.02 9.95 26.85 L14.25 23.85 L14.05 17.35 L3.52 20.85 ' +
    'C3.2 20.95 2.88 20.8 2.78 20.5 L2.52 19.7 C2.4 19.3 2.55 18.9 2.9 18.65 L9.45 14.4 ' +
    'L9.55 11.9 C9.55 11.55 9.85 11.35 10.2 11.35 C10.55 11.35 10.85 11.55 10.85 11.9 ' +
    'L10.95 13.45 L14.05 11.4 L14.15 5.8 C14.25 3.7 14.95 2.2 16 2.2 Z"/>' +
    '</svg>';

  // -------------------------------------------------------------------------
  // DOM References
  // -------------------------------------------------------------------------
  const dom = {
    statVisible: document.getElementById('statVisible'),
    statAirborne: document.getElementById('statAirborne'),
    statAirlines: document.getElementById('statAirlines'),
    statUpdated: document.getElementById('statUpdated'),

    connectionBadge: document.getElementById('connectionBadge'),
    connectionDot: document.getElementById('connectionDot'),
    connectionText: document.getElementById('connectionText'),

    refreshIntervalSelect: document.getElementById('refreshIntervalSelect'),
    refreshBtn: document.getElementById('refreshBtn'),
    toggleListBtn: document.getElementById('toggleListBtn'),
    toggleDetailsBtn: document.getElementById('toggleDetailsBtn'),

    flightListPanel: document.getElementById('flightListPanel'),
    listCount: document.getElementById('listCount'),
    closeListBtn: document.getElementById('closeListBtn'),
    searchInput: document.getElementById('searchInput'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    filterSummary: document.getElementById('filterSummary'),
    sortSelect: document.getElementById('sortSelect'),
    flightList: document.getElementById('flightList'),
    listEmptyState: document.getElementById('listEmptyState'),

    mapEl: document.getElementById('map'),
    statusBanner: document.getElementById('statusBanner'),
    bannerTitle: document.getElementById('bannerTitle'),
    bannerMessage: document.getElementById('bannerMessage'),
    dismissBannerBtn: document.getElementById('dismissBannerBtn'),
    regionPresetSelect: document.getElementById('regionPresetSelect'),
    mapStyleSelect: document.getElementById('mapStyleSelect'),
    toggleTrailsBtn: document.getElementById('toggleTrailsBtn'),
    toggleRouteBtn: document.getElementById('toggleRouteBtn'),
    toggleFollowBtn: document.getElementById('toggleFollowBtn'),
    mapBoundsReadout: document.getElementById('mapBoundsReadout'),
    motionStatusReadout: document.getElementById('motionStatusReadout'),
    cacheStatusReadout: document.getElementById('cacheStatusReadout'),
    tileWarning: document.getElementById('tileWarning'),

    flightDetailsPanel: document.getElementById('flightDetailsPanel'),
    clearSelectionBtn: document.getElementById('clearSelectionBtn'),
    closeDetailsBtn: document.getElementById('closeDetailsBtn'),
    inspectorEmpty: document.getElementById('inspectorEmpty'),
    inspectorContent: document.getElementById('inspectorContent'),

    detailCallsign: document.getElementById('detailCallsign'),
    detailFlightNumber: document.getElementById('detailFlightNumber'),
    detailAirline: document.getElementById('detailAirline'),
    detailStatusTag: document.getElementById('detailStatusTag'),
    detailAirlineCode: document.getElementById('detailAirlineCode'),
    detailPositionMode: document.getElementById('detailPositionMode'),
    detailDepCode: document.getElementById('detailDepCode'),
    detailDepIcao: document.getElementById('detailDepIcao'),
    detailDepName: document.getElementById('detailDepName'),
    detailArrCode: document.getElementById('detailArrCode'),
    detailArrIcao: document.getElementById('detailArrIcao'),
    detailArrName: document.getElementById('detailArrName'),
    detailRouteNote: document.getElementById('detailRouteNote'),
    centerOnAircraftBtn: document.getElementById('centerOnAircraftBtn'),
    enrichFlightBtn: document.getElementById('enrichFlightBtn'),
    detailAltitude: document.getElementById('detailAltitude'),
    detailAltitudeSub: document.getElementById('detailAltitudeSub'),
    detailSpeed: document.getElementById('detailSpeed'),
    detailSpeedSub: document.getElementById('detailSpeedSub'),
    detailHeading: document.getElementById('detailHeading'),
    detailHeadingSub: document.getElementById('detailHeadingSub'),
    detailVerticalSpeed: document.getElementById('detailVerticalSpeed'),
    detailVerticalSpeedSub: document.getElementById('detailVerticalSpeedSub'),
    detailLat: document.getElementById('detailLat'),
    detailLng: document.getElementById('detailLng'),
    detailAircraftType: document.getElementById('detailAircraftType'),
    detailRegistration: document.getElementById('detailRegistration'),
    detailHex: document.getElementById('detailHex'),
    detailSquawk: document.getElementById('detailSquawk'),
    detailFlag: document.getElementById('detailFlag'),
    detailFlightCodes: document.getElementById('detailFlightCodes'),
    detailLastUpdated: document.getElementById('detailLastUpdated'),
    detailUpdateAge: document.getElementById('detailUpdateAge'),
    detailTrailCount: document.getElementById('detailTrailCount'),
    detailInterpolationNote: document.getElementById('detailInterpolationNote'),

    drawerBackdrop: document.getElementById('drawerBackdrop')
  };

  // -------------------------------------------------------------------------
  // Application State
  // -------------------------------------------------------------------------
  const state = {
    map: null,
    activeTileLayers: [],
    markerLayer: null,
    trailLayer: null,
    routeLayer: null,
    selectedTrailLayer: null,

    aircraft: new Map(), // id -> TrackedAircraft
    enrichmentCache: new Map(), // id -> enriched metadata object
    airportCoordsCache: new Map(), // IATA -> { iata, icao, name, city, lat, lng }
    airlineNameCache: new Map(), // code -> name

    selectedId: null,
    searchQuery: '',
    activeFilter: 'all',
    sortBy: 'callsign',
    showTrails: true,
    showRoute: true,
    followSelected: false,

    refreshIntervalMs: Number.parseInt(dom.refreshIntervalSelect.value, 10) || 30000,
    refreshTimerId: null,
    moveDebounceId: null,
    ageTimerId: null,

    isFetching: false,
    pendingRefetch: false,
    activeAbortController: null,
    suppressNextMoveFetch: false,
    lastSuccessfulFetchMs: null,
    lastFetchedBoundsKey: null,
    lastFetchedBoundsAtMs: 0,
    apiConfigured: null,
    serverCacheTtlMs: 15000,

    rafId: null,
    activeAnimations: 0,
    lastMetaUiUpdateMs: 0,
    tileErrorCount: 0,
    routeLoadSeq: 0
  };

  // -------------------------------------------------------------------------
  // Utility Helpers
  // -------------------------------------------------------------------------
  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
    return value.toLocaleString('en-US');
  }

  function formatCoord(value, posLabel, negLabel) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
    const abs = Math.abs(value).toFixed(4);
    return `${abs}° ${value >= 0 ? posLabel : negLabel}`;
  }

  function compassDirection(deg) {
    if (typeof deg !== 'number' || !Number.isFinite(deg)) return '—';
    const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    return dirs[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
  }

  function formatRelativeAge(isoOrMs) {
    const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
    if (!Number.isFinite(ms)) return '—';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 5) return 'just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ${diffSec % 60}s ago`;
    const diffHr = Math.floor(diffMin / 60);
    return `${diffHr}h ${diffMin % 60}m ago`;
  }

  function formatClockTime(isoOrMs) {
    const date = new Date(isoOrMs);
    if (!Number.isFinite(date.getTime())) return '—';
    return date.toLocaleTimeString('en-GB', { hour12: false });
  }

  function formatUtcTimestamp(iso) {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '—';
    return `${date.toISOString().slice(11, 19)} UTC`;
  }

  function formatStatusLabel(status) {
    if (!status) return 'Unknown';
    const map = {
      'en-route': 'En-route',
      scheduled: 'Scheduled',
      landed: 'Landed',
      cancelled: 'Cancelled',
      diverted: 'Diverted',
      ground: 'Ground',
      unknown: 'Unknown'
    };
    return map[status] || status;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function lerpAngle(fromDeg, toDeg, t) {
    const delta = ((toDeg - fromDeg + 540) % 360) - 180;
    return ((fromDeg + delta * t) % 360 + 360) % 360;
  }

  function lerpLng(fromLng, toLng, t) {
    let delta = toLng - fromLng;
    if (delta > 180) delta -= 360;
    else if (delta < -180) delta += 360;
    let lng = fromLng + delta * t;
    if (lng > 180) lng -= 360;
    else if (lng < -180) lng += 360;
    return lng;
  }

  /**
   * Splits an array of [lat, lng] points into continuous polylines
   * so segments never stretch horizontally across the International Date Line.
   */
  function splitAtAntimeridian(points) {
    if (!points || points.length < 2) return [];
    const segments = [[points[0]]];
    for (let i = 1; i < points.length; i += 1) {
      const prev = points[i - 1];
      const curr = points[i];
      if (Math.abs(curr[1] - prev[1]) > 180) {
        segments.push([curr]);
      } else {
        segments[segments.length - 1].push(curr);
      }
    }
    return segments.filter((seg) => seg.length >= 2);
  }

  /**
   * Computes spherical great-circle sample points between two lat/lng coordinates.
   */
  function computeGreatCirclePoints(lat1, lng1, lat2, lng2, numPoints = 48) {
    const toRad = Math.PI / 180;
    const toDeg = 180 / Math.PI;
    const phi1 = lat1 * toRad;
    const lam1 = lng1 * toRad;
    const phi2 = lat2 * toRad;
    const lam2 = lng2 * toRad;

    const x1 = Math.cos(phi1) * Math.cos(lam1);
    const y1 = Math.cos(phi1) * Math.sin(lam1);
    const z1 = Math.sin(phi1);

    const x2 = Math.cos(phi2) * Math.cos(lam2);
    const y2 = Math.cos(phi2) * Math.sin(lam2);
    const z2 = Math.sin(phi2);

    const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
    const omega = Math.acos(dot);

    if (omega < 1e-6) {
      return [
        [lat1, lng1],
        [lat2, lng2]
      ];
    }

    const sinOmega = Math.sin(omega);
    const points = [];
    for (let i = 0; i <= numPoints; i += 1) {
      const f = i / numPoints;
      const a = Math.sin((1 - f) * omega) / sinOmega;
      const b = Math.sin(f * omega) / sinOmega;
      const x = a * x1 + b * x2;
      const y = a * y1 + b * y2;
      const z = a * z1 + b * z2;
      const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * toDeg;
      const lng = Math.atan2(y, x) * toDeg;
      points.push([lat, lng]);
    }
    return points;
  }

  // -------------------------------------------------------------------------
  // UI Notifications & Connection Status
  // -------------------------------------------------------------------------
  function setConnectionState(mode, label) {
    dom.connectionBadge.dataset.state = mode;
    dom.connectionText.textContent = label;
  }

  function showBanner(type, title, message) {
    dom.statusBanner.dataset.type = type;
    dom.bannerTitle.textContent = title;
    dom.bannerMessage.textContent = message;
    dom.statusBanner.hidden = false;
  }

  function hideBanner() {
    dom.statusBanner.hidden = true;
  }

  function updateMotionStatus() {
    if (state.activeAnimations > 0) {
      dom.motionStatusReadout.textContent = `Interpolating ${state.activeAnimations} real fixes`;
    } else if (state.aircraft.size > 0) {
      dom.motionStatusReadout.textContent = 'At real API coords';
    } else {
      dom.motionStatusReadout.textContent = 'Idle';
    }
  }

  // -------------------------------------------------------------------------
  // Leaflet Map Setup & Tile Providers (Keyless)
  // -------------------------------------------------------------------------
  function createTileLayerSet(styleKey) {
    if (styleKey === 'osm_dark') {
      dom.mapEl.classList.add('osm-dark-filter');
      return [
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
          maxZoom: 18
        })
      ];
    }

    if (styleKey === 'osm_standard') {
      dom.mapEl.classList.remove('osm-dark-filter');
      return [
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
          maxZoom: 18
        })
      ];
    }

    // Default: Esri World Dark Gray Base + Reference Labels (no API key, no watermark)
    dom.mapEl.classList.remove('osm-dark-filter');
    return [
      L.tileLayer(
        'https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
          maxZoom: 16,
          zIndex: 1
        }
      ),
      L.tileLayer(
        'https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Labels &copy; Esri',
          maxZoom: 16,
          pane: 'tilePane',
          zIndex: 2
        }
      )
    ];
  }

  function applyMapStyle(styleKey) {
    if (!state.map) return;
    state.tileErrorCount = 0;
    dom.tileWarning.hidden = true;

    for (const layer of state.activeTileLayers) {
      state.map.removeLayer(layer);
    }

    const nextLayers = createTileLayerSet(styleKey);
    nextLayers.forEach((layer) => {
      layer.on('tileerror', () => {
        state.tileErrorCount += 1;
        if (state.tileErrorCount >= 4) {
          dom.tileWarning.hidden = false;
        }
      });
      layer.on('tileload', () => {
        if (state.tileErrorCount > 0) {
          state.tileErrorCount = Math.max(0, state.tileErrorCount - 1);
          if (state.tileErrorCount === 0) {
            dom.tileWarning.hidden = true;
          }
        }
      });
      layer.addTo(state.map);
    });

    state.activeTileLayers = nextLayers;
  }

  function initMap() {
    if (typeof L === 'undefined') {
      showBanner(
        'error',
        'Map library unavailable',
        'Leaflet.js failed to load from the CDN. Check your internet connection and reload.'
      );
      setConnectionState('error', 'Map Error');
      return false;
    }

    state.map = L.map('map', {
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      minZoom: 2,
      maxZoom: 16,
      worldCopyJump: true,
      preferCanvas: true,
      zoomControl: true
    });

    // Separate panes/groups keep layering clean: routes < trails < selected trail < aircraft
    state.routeLayer = L.layerGroup().addTo(state.map);
    state.trailLayer = L.layerGroup().addTo(state.map);
    state.selectedTrailLayer = L.layerGroup().addTo(state.map);
    state.markerLayer = L.layerGroup().addTo(state.map);

    applyMapStyle(dom.mapStyleSelect.value);
    updateBoundsReadout();

    state.map.on('moveend zoomend', () => {
      updateBoundsReadout();
      if (state.suppressNextMoveFetch) {
        state.suppressNextMoveFetch = false;
        return;
      }
      scheduleMoveFetch();
    });

    // Clicking empty map area clears selection only if desired? Keep selection stable
    // so users inspecting a flight can pan freely without accidentally closing it.
    return true;
  }

  function getNormalizedBounds() {
    if (!state.map) return null;
    const bounds = state.map.getBounds();
    const south = Math.max(-85, Math.min(85, bounds.getSouth()));
    const north = Math.max(-85, Math.min(85, bounds.getNorth()));
    const west = bounds.getWest();
    const east = bounds.getEast();
    if (south >= north) return null;
    return {
      south: Math.round(south * 1000) / 1000,
      west: Math.round(west * 1000) / 1000,
      north: Math.round(north * 1000) / 1000,
      east: Math.round(east * 1000) / 1000
    };
  }

  function makeBoundsKey(bbox) {
    return `${bbox.south.toFixed(1)},${bbox.west.toFixed(1)},${bbox.north.toFixed(1)},${bbox.east.toFixed(1)}`;
  }

  function updateBoundsReadout() {
    const bbox = getNormalizedBounds();
    if (!bbox) {
      dom.mapBoundsReadout.textContent = '—';
      return;
    }
    dom.mapBoundsReadout.textContent =
      `BBOX ${bbox.south.toFixed(1)}°, ${bbox.west.toFixed(1)}° → ${bbox.north.toFixed(1)}°, ${bbox.east.toFixed(1)}°`;
  }

  // -------------------------------------------------------------------------
  // Aircraft Markers & Smooth Interpolation Engine (requestAnimationFrame)
  // -------------------------------------------------------------------------
  function createMarkerIcon(flight, heading, isSelected) {
    const classes = ['aircraft-marker'];
    if (!flight.isAirborne) classes.push('is-ground');
    if (isSelected) classes.push('is-selected');
    const rot = Number.isFinite(heading) ? heading : 0;

    return L.divIcon({
      className: 'aircraft-marker-wrapper',
      iconSize: [28, 28],
      iconAnchor: [14, 14],
      html:
        `<div class="${classes.join(' ')}">` +
        `<div class="aircraft-svg-rotator" style="transform: rotate(${rot.toFixed(1)}deg);">` +
        AIRCRAFT_SVG_MARKUP +
        '</div>' +
        `<span class="aircraft-label">${escapeHtml(flight.callsign)}</span>` +
        '</div>'
    });
  }

  function buildTooltipText(flight) {
    const altText = flight.altitudeFt !== null ? `${formatNumber(flight.altitudeFt)} ft` : '— ft';
    const spdText = flight.speedKt !== null ? `${formatNumber(flight.speedKt)} kt` : '— kt';
    const route = flight.depIata && flight.arrIata ? `${flight.depIata}→${flight.arrIata}` : '';
    return `${flight.callsign}${route ? ' · ' + route : ''}\n${altText} · ${spdText}`;
  }

  function applyMarkerVisualState(tracked) {
    const el = tracked.marker.getElement();
    if (!el) return;
    const markerDiv = el.querySelector('.aircraft-marker');
    const rotator = el.querySelector('.aircraft-svg-rotator');
    const label = el.querySelector('.aircraft-label');
    const isSelected = tracked.id === state.selectedId;

    if (markerDiv) {
      markerDiv.classList.toggle('is-ground', !tracked.data.isAirborne);
      markerDiv.classList.toggle('is-selected', isSelected);
    }
    if (rotator && Number.isFinite(tracked.renderHeading)) {
      rotator.style.transform = `rotate(${tracked.renderHeading.toFixed(1)}deg)`;
    }
    if (label) {
      label.textContent = tracked.data.callsign;
    }
    tracked.marker.setZIndexOffset(isSelected ? 1000 : tracked.data.isAirborne ? 100 : 0);
  }

  function createOrUpdateTrackedAircraft(flight, nowMs) {
    const existing = state.aircraft.get(flight.id);
    const enriched = state.enrichmentCache.get(flight.id);
    const mergedFlight = enriched ? mergeEnrichment(flight, enriched) : flight;

    if (!existing) {
      const heading = mergedFlight.heading !== null ? mergedFlight.heading : 0;
      const marker = L.marker([mergedFlight.lat, mergedFlight.lng], {
        icon: createMarkerIcon(mergedFlight, heading, mergedFlight.id === state.selectedId),
        zIndexOffset: mergedFlight.id === state.selectedId ? 1000 : mergedFlight.isAirborne ? 100 : 0
      });

      marker.bindTooltip(escapeHtml(buildTooltipText(mergedFlight)).replace(/\n/g, '<br>'), {
        direction: 'top',
        offset: [0, -12],
        className: 'fr-tooltip',
        opacity: 0.96
      });

      marker.on('click', () => {
        selectAircraft(mergedFlight.id, { openDrawer: true });
      });

      const tracked = {
        id: mergedFlight.id,
        data: mergedFlight,
        marker,
        visibleOnMap: false,
        prevLat: mergedFlight.lat,
        prevLng: mergedFlight.lng,
        prevHeading: heading,
        targetLat: mergedFlight.lat,
        targetLng: mergedFlight.lng,
        targetHeading: heading,
        renderLat: mergedFlight.lat,
        renderLng: mergedFlight.lng,
        renderHeading: heading,
        animStartMs: 0,
        animDurationMs: 0,
        isInterpolating: false,
        lastApiReceiveMs: nowMs,
        trail: [
          {
            lat: mergedFlight.lat,
            lng: mergedFlight.lng,
            altFt: mergedFlight.altitudeFt,
            ts: mergedFlight.updatedAt
          }
        ]
      };

      state.aircraft.set(mergedFlight.id, tracked);
      return tracked;
    }

    // Only move aircraft when a genuine new API coordinate or heading arrives.
    // Never project or fabricate future positions.
    const nextHeading = mergedFlight.heading !== null ? mergedFlight.heading : existing.targetHeading;
    const latDelta = Math.abs(mergedFlight.lat - existing.targetLat);
    const lngDeltaRaw = Math.abs(mergedFlight.lng - existing.targetLng);
    const lngDelta = lngDeltaRaw > 180 ? 360 - lngDeltaRaw : lngDeltaRaw;
    const headingDelta = Math.abs(((nextHeading - existing.targetHeading + 540) % 360) - 180);
    const positionMoved = latDelta > 0.00001 || lngDelta > 0.00001;
    const headingChanged = headingDelta > 0.3;

    // Record real API history point
    if (positionMoved) {
      const lastPoint = existing.trail[existing.trail.length - 1];
      const movedEnoughForTrail =
        !lastPoint ||
        Math.abs(mergedFlight.lat - lastPoint.lat) > 0.0004 ||
        Math.abs(mergedFlight.lng - lastPoint.lng) > 0.0004;

      if (movedEnoughForTrail) {
        existing.trail.push({
          lat: mergedFlight.lat,
          lng: mergedFlight.lng,
          altFt: mergedFlight.altitudeFt,
          ts: mergedFlight.updatedAt
        });
        if (existing.trail.length > MAX_TRAIL_POINTS) {
          existing.trail.shift();
        }
      }
    }

    // Smoothly interpolate strictly between previous real API fix and new real API fix.
    // Uses performance.now() clock to match requestAnimationFrame timestamps.
    if (positionMoved || headingChanged) {
      const elapsedSinceLast = nowMs - existing.lastApiReceiveMs;
      const targetWindow =
        state.refreshIntervalMs > 0
          ? Math.min(state.refreshIntervalMs * 0.7, Math.max(elapsedSinceLast * 0.7, MIN_ANIM_DURATION_MS))
          : 3000;
      const durationMs = Math.max(MIN_ANIM_DURATION_MS, Math.min(MAX_ANIM_DURATION_MS, targetWindow));

      existing.prevLat = existing.renderLat;
      existing.prevLng = existing.renderLng;
      existing.prevHeading = existing.renderHeading;
      existing.targetLat = mergedFlight.lat;
      existing.targetLng = mergedFlight.lng;
      existing.targetHeading = nextHeading;
      existing.animStartMs = nowMs;
      existing.animDurationMs = durationMs;
      existing.isInterpolating = true;
    }

    existing.data = mergedFlight;
    existing.lastApiReceiveMs = nowMs;
    existing.marker.setTooltipContent(escapeHtml(buildTooltipText(mergedFlight)).replace(/\n/g, '<br>'));
    applyMarkerVisualState(existing);

    return existing;
  }

  function startAnimationLoop() {
    if (state.rafId !== null) return;
    state.rafId = window.requestAnimationFrame(stepAnimations);
  }

  function stepAnimations(nowMs) {
    let active = 0;

    for (const tracked of state.aircraft.values()) {
      if (!tracked.isInterpolating) continue;

      const rawT = (nowMs - tracked.animStartMs) / tracked.animDurationMs;
      if (rawT >= 1) {
        tracked.renderLat = tracked.targetLat;
        tracked.renderLng = tracked.targetLng;
        tracked.renderHeading = tracked.targetHeading;
        tracked.isInterpolating = false;
      } else {
        const t = easeInOutCubic(Math.max(0, rawT));
        tracked.renderLat = tracked.prevLat + (tracked.targetLat - tracked.prevLat) * t;
        tracked.renderLng = lerpLng(tracked.prevLng, tracked.targetLng, t);
        tracked.renderHeading = lerpAngle(tracked.prevHeading, tracked.targetHeading, t);
        active += 1;
      }

      if (tracked.visibleOnMap) {
        tracked.marker.setLatLng([tracked.renderLat, tracked.renderLng]);
        const el = tracked.marker.getElement();
        const rotator = el ? el.querySelector('.aircraft-svg-rotator') : null;
        if (rotator) {
          rotator.style.transform = `rotate(${tracked.renderHeading.toFixed(1)}deg)`;
        }
      }
    }

    state.activeAnimations = active;

    if (nowMs - state.lastMetaUiUpdateMs >= 250 || active === 0) {
      state.lastMetaUiUpdateMs = nowMs;
      updateMotionStatus();
      if (state.selectedId) {
        const sel = state.aircraft.get(state.selectedId);
        if (sel) {
          updatePositionModeBadge(sel);
        }
      }
    }

    if (active > 0) {
      state.rafId = window.requestAnimationFrame(stepAnimations);
    } else {
      state.rafId = null;
    }
  }

  function syncMarkerVisibility(matchingIds) {
    if (!state.markerLayer) return;
    for (const tracked of state.aircraft.values()) {
      const shouldShow = matchingIds.has(tracked.id) || tracked.id === state.selectedId;
      if (shouldShow && !tracked.visibleOnMap) {
        tracked.marker.setLatLng([tracked.renderLat, tracked.renderLng]);
        tracked.marker.addTo(state.markerLayer);
        tracked.visibleOnMap = true;
        applyMarkerVisualState(tracked);
      } else if (!shouldShow && tracked.visibleOnMap) {
        state.markerLayer.removeLayer(tracked.marker);
        tracked.visibleOnMap = false;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Trails & Estimated Great-Circle Route Rendering
  // -------------------------------------------------------------------------
  function renderTrails() {
    if (!state.trailLayer || !state.selectedTrailLayer) return;
    state.trailLayer.clearLayers();
    state.selectedTrailLayer.clearLayers();

    if (!state.showTrails) return;

    for (const tracked of state.aircraft.values()) {
      if (tracked.trail.length < 2) continue;
      if (!tracked.visibleOnMap && tracked.id !== state.selectedId) continue;

      const isSelected = tracked.id === state.selectedId;
      const rawPoints = tracked.trail.map((p) => [p.lat, p.lng]);
      const segments = splitAtAntimeridian(rawPoints);

      for (const seg of segments) {
        L.polyline(seg, {
          color: isSelected ? '#6eb0eb' : '#4a7fa8',
          weight: isSelected ? 2.4 : 1.3,
          opacity: isSelected ? 0.9 : 0.36,
          interactive: false
        }).addTo(isSelected ? state.selectedTrailLayer : state.trailLayer);
      }

      if (isSelected) {
        for (const p of tracked.trail) {
          L.circleMarker([p.lat, p.lng], {
            radius: 2.3,
            color: '#0b0f14',
            weight: 0.8,
            fillColor: '#6eb0eb',
            fillOpacity: 0.9,
            interactive: false
          }).addTo(state.selectedTrailLayer);
        }
      }
    }
  }

  function renderSelectedRoute() {
    if (!state.routeLayer) return;
    state.routeLayer.clearLayers();

    if (!state.showRoute || !state.selectedId) {
      dom.detailRouteNote.hidden = true;
      return;
    }

    const tracked = state.aircraft.get(state.selectedId);
    if (!tracked) return;

    const f = tracked.data;
    const depAirport = f.depIata ? state.airportCoordsCache.get(f.depIata) : null;
    const arrAirport = f.arrIata ? state.airportCoordsCache.get(f.arrIata) : null;

    const depLat = f.depLat ?? depAirport?.lat ?? null;
    const depLng = f.depLng ?? depAirport?.lng ?? null;
    const arrLat = f.arrLat ?? arrAirport?.lat ?? null;
    const arrLng = f.arrLng ?? arrAirport?.lng ?? null;

    if (
      depLat === null ||
      depLng === null ||
      arrLat === null ||
      arrLng === null
    ) {
      return;
    }

    const gcPoints = computeGreatCirclePoints(depLat, depLng, arrLat, arrLng, 52);
    const segments = splitAtAntimeridian(gcPoints);

    for (const seg of segments) {
      L.polyline(seg, {
        color: '#d9a441',
        weight: 1.6,
        opacity: 0.7,
        dashArray: '5 6',
        interactive: false
      }).addTo(state.routeLayer);
    }

    const endpointIcon = L.divIcon({
      className: 'airport-dot-marker',
      iconSize: [8, 8],
      iconAnchor: [4, 4]
    });

    L.marker([depLat, depLng], { icon: endpointIcon, interactive: true })
      .bindTooltip(`${escapeHtml(f.depIata)}${f.depName ? ' — ' + escapeHtml(f.depName) : ''} (Departure)`, {
        className: 'fr-tooltip',
        direction: 'top',
        offset: [0, -6]
      })
      .addTo(state.routeLayer);

    L.marker([arrLat, arrLng], { icon: endpointIcon, interactive: true })
      .bindTooltip(`${escapeHtml(f.arrIata)}${f.arrName ? ' — ' + escapeHtml(f.arrName) : ''} (Arrival)`, {
        className: 'fr-tooltip',
        direction: 'top',
        offset: [0, -6]
      })
      .addTo(state.routeLayer);

    dom.detailRouteNote.textContent = 'Dashed amber line shows an estimated great-circle route between departure and destination airports.';
    dom.detailRouteNote.hidden = false;
  }

  // -------------------------------------------------------------------------
  // Data Enrichment (On-Demand & Heavily Cached on Backend)
  // -------------------------------------------------------------------------
  function mergeEnrichment(flight, enrich) {
    if (!enrich) return flight;
    return {
      ...flight,
      airlineName: flight.airlineName || enrich.airlineName || null,
      depName: flight.depName || enrich.depName || null,
      depLat: flight.depLat ?? enrich.depLat ?? null,
      depLng: flight.depLng ?? enrich.depLng ?? null,
      arrName: flight.arrName || enrich.arrName || null,
      arrLat: flight.arrLat ?? enrich.arrLat ?? null,
      arrLng: flight.arrLng ?? enrich.arrLng ?? null,
      registration: flight.registration || enrich.regNumber || null,
      aircraftIcao: flight.aircraftIcao || enrich.aircraftIcao || null,
      depTerminal: enrich.depTerminal || flight.depTerminal || null,
      arrTerminal: enrich.arrTerminal || flight.arrTerminal || null,
      depTime: enrich.depTime || flight.depTime || null,
      arrTime: enrich.arrTime || flight.arrTime || null
    };
  }

  async function enrichSelectedAircraft(id, { manual = false } = {}) {
    const tracked = state.aircraft.get(id);
    if (!tracked) return;
    const seq = ++state.routeLoadSeq;
    const f = tracked.data;

    if (manual) {
      dom.enrichFlightBtn.disabled = true;
      dom.enrichFlightBtn.textContent = 'Loading...';
    }

    try {
      const enrich = { ...(state.enrichmentCache.get(id) || {}) };

      // 1. Resolve airline name if missing and not cached locally
      const airlineCode = f.airlineIata || f.airlineIcao;
      if (!f.airlineName && airlineCode) {
        if (state.airlineNameCache.has(airlineCode)) {
          enrich.airlineName = state.airlineNameCache.get(airlineCode);
        } else {
          try {
            const resp = await fetch(`/api/airlines?code=${encodeURIComponent(airlineCode)}`);
            if (resp.ok) {
              const data = await resp.json();
              if (data.airline && data.airline.name) {
                state.airlineNameCache.set(airlineCode, data.airline.name);
                enrich.airlineName = data.airline.name;
              }
            }
          } catch (_err) {
            // Non-fatal: continue with airline code
          }
        }
      }

      // 2. Resolve departure/arrival airport names & coordinates if missing
      const airportCodesToFetch = [];
      if (f.depIata && (!f.depName || f.depLat === null)) {
        const cachedDep = state.airportCoordsCache.get(f.depIata);
        if (cachedDep) {
          enrich.depName = cachedDep.name;
          enrich.depLat = cachedDep.lat;
          enrich.depLng = cachedDep.lng;
        } else {
          airportCodesToFetch.push(f.depIata);
        }
      }
      if (f.arrIata && (!f.arrName || f.arrLat === null)) {
        const cachedArr = state.airportCoordsCache.get(f.arrIata);
        if (cachedArr) {
          enrich.arrName = cachedArr.name;
          enrich.arrLat = cachedArr.lat;
          enrich.arrLng = cachedArr.lng;
        } else {
          airportCodesToFetch.push(f.arrIata);
        }
      }

      if (airportCodesToFetch.length > 0) {
        try {
          const resp = await fetch(`/api/airports?codes=${encodeURIComponent(airportCodesToFetch.join(','))}`);
          if (resp.ok) {
            const data = await resp.json();
            const airports = data.airports || {};
            if (f.depIata && airports[f.depIata]) {
              state.airportCoordsCache.set(f.depIata, airports[f.depIata]);
              enrich.depName = airports[f.depIata].name;
              enrich.depLat = airports[f.depIata].lat;
              enrich.depLng = airports[f.depIata].lng;
            }
            if (f.arrIata && airports[f.arrIata]) {
              state.airportCoordsCache.set(f.arrIata, airports[f.arrIata]);
              enrich.arrName = airports[f.arrIata].name;
              enrich.arrLat = airports[f.arrIata].lat;
              enrich.arrLng = airports[f.arrIata].lng;
            }
          }
        } catch (_err) {
          // Non-fatal: codes remain displayed
        }
      }

      // 3. Optional /api/flight detail lookup on manual click (preserves free-tier quota)
      if (manual && (f.flightIcao || f.flightIata)) {
        const params = f.flightIcao
          ? `flight_icao=${encodeURIComponent(f.flightIcao)}`
          : `flight_iata=${encodeURIComponent(f.flightIata)}`;
        const resp = await fetch(`/api/flight?${params}`);
        if (resp.ok) {
          const data = await resp.json();
          if (data.flight) {
            Object.assign(enrich, data.flight);
          }
        }
      }

      if (seq !== state.routeLoadSeq) return;
      state.enrichmentCache.set(id, enrich);

      const current = state.aircraft.get(id);
      if (current) {
        current.data = mergeEnrichment(current.data, enrich);
        if (state.selectedId === id) {
          renderInspector(current);
          renderSelectedRoute();
        }
        renderFlightList();
      }
    } finally {
      if (manual) {
        dom.enrichFlightBtn.disabled = false;
        dom.enrichFlightBtn.textContent = 'Load Details';
      }
    }
  }

  // -------------------------------------------------------------------------
  // Search, Filter & Sort
  // -------------------------------------------------------------------------
  function matchesFilter(flight) {
    if (state.activeFilter === 'airborne') return flight.isAirborne;
    if (state.activeFilter === 'scheduled') return flight.status === 'scheduled';
    if (state.activeFilter === 'landed') return flight.status === 'landed';
    if (state.activeFilter === 'other') {
      return !flight.isAirborne && flight.status !== 'scheduled' && flight.status !== 'landed';
    }
    return true;
  }

  function matchesSearch(flight, query) {
    if (!query) return true;
    const haystack = [
      flight.callsign,
      flight.flightNumber,
      flight.flightIata,
      flight.flightIcao,
      flight.airlineName,
      flight.airlineIata,
      flight.airlineIcao,
      flight.depIata,
      flight.depIcao,
      flight.depName,
      flight.arrIata,
      flight.arrIcao,
      flight.arrName,
      flight.registration,
      flight.hex,
      flight.aircraftIcao
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  }

  function getFilteredFlights() {
    const query = state.searchQuery.trim().toLowerCase();
    const list = [];
    for (const tracked of state.aircraft.values()) {
      if (matchesFilter(tracked.data) && matchesSearch(tracked.data, query)) {
        list.push(tracked.data);
      }
    }

    list.sort((a, b) => {
      if (state.sortBy === 'altitude_desc') {
        return (b.altitudeFt ?? -1) - (a.altitudeFt ?? -1);
      }
      if (state.sortBy === 'speed_desc') {
        return (b.speedKt ?? -1) - (a.speedKt ?? -1);
      }
      if (state.sortBy === 'status') {
        return formatStatusLabel(a.status).localeCompare(formatStatusLabel(b.status)) || a.callsign.localeCompare(b.callsign);
      }
      return a.callsign.localeCompare(b.callsign);
    });

    return list;
  }

  function updateStatsAndViews() {
    const allFlights = Array.from(state.aircraft.values()).map((t) => t.data);
    const airborneCount = allFlights.filter((f) => f.isAirborne).length;
    const distinctAirlines = new Set(
      allFlights.map((f) => f.airlineIata || f.airlineIcao).filter(Boolean)
    );

    dom.statVisible.textContent = formatNumber(allFlights.length);
    dom.statAirborne.textContent = formatNumber(airborneCount);
    dom.statAirlines.textContent = formatNumber(distinctAirlines.size);
    if (state.lastSuccessfulFetchMs) {
      dom.statUpdated.textContent = formatClockTime(state.lastSuccessfulFetchMs);
    }

    const filtered = getFilteredFlights();
    const matchingIds = new Set(filtered.map((f) => f.id));

    syncMarkerVisibility(matchingIds);
    renderTrails();
    renderFlightList(filtered);

    if (state.selectedId) {
      const sel = state.aircraft.get(state.selectedId);
      if (sel) {
        renderInspector(sel);
        renderSelectedRoute();
      }
    }
  }

  function renderFlightList(precomputed) {
    const filtered = precomputed || getFilteredFlights();
    const total = state.aircraft.size;
    dom.listCount.textContent = String(filtered.length);

    if (state.searchQuery.trim() || state.activeFilter !== 'all') {
      dom.filterSummary.textContent = `Showing ${filtered.length} of ${total} aircraft`;
    } else {
      dom.filterSummary.textContent = total > 0 ? `Showing all ${total} aircraft` : 'Showing all aircraft';
    }

    if (filtered.length === 0) {
      const title = total === 0 ? 'No aircraft in this view' : 'No matching flights';
      const text =
        total === 0
          ? state.apiConfigured === false
            ? 'Configure AIRLABS_API_KEY in .env and restart the server to load live aircraft.'
            : 'Pan or zoom to another region, or click Refresh to query AirLabs.'
          : 'Try clearing the search term or switching status filters.';
      dom.flightList.innerHTML =
        `<div class="empty-state"><p class="empty-title">${escapeHtml(title)}</p>` +
        `<p class="empty-text">${escapeHtml(text)}</p></div>`;
      return;
    }

    const slice = filtered.slice(0, MAX_LIST_RENDERED);
    const htmlParts = slice.map((f) => {
      const selectedClass = f.id === state.selectedId ? ' selected' : '';
      const route =
        f.depIata && f.arrIata
          ? `${escapeHtml(f.depIata)}→${escapeHtml(f.arrIata)}`
          : f.depIata
            ? `${escapeHtml(f.depIata)}→—`
            : f.arrIata
              ? `—→${escapeHtml(f.arrIata)}`
              : '—';
      const airlineLabel = f.airlineName || f.airlineIata || f.airlineIcao || f.aircraftIcao || 'Airline unavailable';
      const alt = f.altitudeFt !== null ? `${formatNumber(f.altitudeFt)}ft` : '—';
      const spd = f.speedKt !== null ? `${formatNumber(f.speedKt)}kt` : '—';

      return (
        `<button type="button" class="flight-row${selectedClass}" role="option" aria-selected="${f.id === state.selectedId}" data-flight-id="${escapeHtml(f.id)}">` +
        `<div class="flight-row-top">` +
        `<span class="flight-row-id">` +
        `<span class="flight-status-pip" data-status="${escapeHtml(f.status)}"></span>` +
        `<span class="flight-row-callsign mono">${escapeHtml(f.callsign)}</span>` +
        `</span>` +
        `<span class="flight-row-route mono">${route}</span>` +
        `</div>` +
        `<div class="flight-row-bottom">` +
        `<span class="flight-row-airline">${escapeHtml(airlineLabel)}</span>` +
        `<span class="flight-row-metrics mono"><span>${escapeHtml(alt)}</span><span>${escapeHtml(spd)}</span></span>` +
        `</div>` +
        `</button>`
      );
    });

    if (filtered.length > MAX_LIST_RENDERED) {
      htmlParts.push(
        `<div class="list-truncated-note">Showing top ${MAX_LIST_RENDERED} of ${filtered.length} matches. Narrow your search or zoom in.</div>`
      );
    }

    dom.flightList.innerHTML = htmlParts.join('');
  }

  // -------------------------------------------------------------------------
  // Inspector Panel
  // -------------------------------------------------------------------------
  function updatePositionModeBadge(tracked) {
    if (tracked.isInterpolating) {
      dom.detailPositionMode.textContent = 'Interpolating';
      dom.detailPositionMode.dataset.mode = 'interpolating';
    } else {
      dom.detailPositionMode.textContent = 'API position';
      dom.detailPositionMode.dataset.mode = 'api';
    }
  }

  function renderInspector(tracked) {
    if (!tracked) {
      dom.inspectorEmpty.hidden = false;
      dom.inspectorContent.hidden = true;
      dom.clearSelectionBtn.hidden = true;
      return;
    }

    const f = tracked.data;
    dom.inspectorEmpty.hidden = true;
    dom.inspectorContent.hidden = false;
    dom.clearSelectionBtn.hidden = false;

    dom.detailCallsign.textContent = f.callsign;
    dom.detailFlightNumber.textContent = f.flightIata || f.flightNumber || 'No flight #';
    dom.detailAirline.textContent = f.airlineName || 'Airline name unavailable';
    dom.detailAirlineCode.textContent = [f.airlineIata, f.airlineIcao].filter(Boolean).join(' / ') || 'No airline code';

    dom.detailStatusTag.textContent = formatStatusLabel(f.status);
    dom.detailStatusTag.dataset.status = f.status || 'unknown';
    updatePositionModeBadge(tracked);

    dom.detailDepCode.textContent = f.depIata || '—';
    dom.detailDepIcao.textContent = f.depIcao || '—';
    dom.detailDepName.textContent = f.depName || (f.depIata ? 'Airport name unavailable' : 'Departure unavailable');

    dom.detailArrCode.textContent = f.arrIata || '—';
    dom.detailArrIcao.textContent = f.arrIcao || '—';
    dom.detailArrName.textContent = f.arrName || (f.arrIata ? 'Airport name unavailable' : 'Destination unavailable');

    dom.detailAltitude.textContent = f.altitudeFt !== null ? `${formatNumber(f.altitudeFt)} ft` : '—';
    dom.detailAltitudeSub.textContent = f.altitudeM !== null ? `${formatNumber(f.altitudeM)} m` : 'No altitude data';

    dom.detailSpeed.textContent = f.speedKt !== null ? `${formatNumber(f.speedKt)} kt` : '—';
    dom.detailSpeedSub.textContent = f.speedKmh !== null ? `${formatNumber(f.speedKmh)} km/h` : 'No speed data';

    dom.detailHeading.textContent = f.heading !== null ? `${f.heading.toFixed(0)}°` : '—';
    dom.detailHeadingSub.textContent = f.heading !== null ? compassDirection(f.heading) : 'No heading data';

    if (f.verticalSpeedFpm !== null) {
      const sign = f.verticalSpeedFpm > 0 ? '+' : '';
      dom.detailVerticalSpeed.textContent = `${sign}${formatNumber(f.verticalSpeedFpm)} fpm`;
      dom.detailVerticalSpeedSub.textContent = `${sign}${f.verticalSpeedMs} m/s`;
    } else {
      dom.detailVerticalSpeed.textContent = '—';
      dom.detailVerticalSpeedSub.textContent = 'No vertical rate';
    }

    dom.detailLat.textContent = formatCoord(f.lat, 'N', 'S');
    dom.detailLng.textContent = formatCoord(f.lng, 'E', 'W');

    dom.detailAircraftType.textContent = f.aircraftIcao || '—';
    dom.detailRegistration.textContent = f.registration || '—';
    dom.detailHex.textContent = f.hex || '—';
    dom.detailSquawk.textContent = f.squawk || '—';
    dom.detailFlag.textContent = f.flag || '—';
    dom.detailFlightCodes.textContent = [f.flightIcao, f.flightIata].filter(Boolean).join(' / ') || '—';

    dom.detailLastUpdated.textContent = formatUtcTimestamp(f.updatedAt);
    dom.detailUpdateAge.textContent = formatRelativeAge(f.updatedAt);
    dom.detailTrailCount.textContent = String(tracked.trail.length);

    if (tracked.isInterpolating) {
      dom.detailInterpolationNote.textContent =
        'Marker is smoothly transitioning between two real AirLabs fixes. No future position is ever fabricated; telemetry above always shows the exact latest provider fix.';
    } else {
      dom.detailInterpolationNote.textContent =
        'Marker sits at the exact latest AirLabs API coordinate. It moves only when a new genuine provider fix arrives.';
    }
  }

  function selectAircraft(id, { openDrawer = false, center = false } = {}) {
    const prevId = state.selectedId;
    state.selectedId = id;

    if (prevId && prevId !== id) {
      const prev = state.aircraft.get(prevId);
      if (prev) applyMarkerVisualState(prev);
    }

    const tracked = state.aircraft.get(id);
    if (!tracked) {
      clearSelection();
      return;
    }

    applyMarkerVisualState(tracked);
    renderInspector(tracked);
    renderFlightList();
    renderTrails();
    renderSelectedRoute();

    if (center && state.map) {
      state.suppressNextMoveFetch = true;
      state.map.panTo([tracked.renderLat, tracked.renderLng], { animate: true, duration: 0.45 });
    }

    if (openDrawer && window.innerWidth <= 1200) {
      openDrawerPanel('details');
    }

    // Fetch cached airport coordinates / airline name once if missing
    if (!tracked.data.depName || !tracked.data.arrName || !tracked.data.airlineName) {
      enrichSelectedAircraft(id, { manual: false });
    }
  }

  function clearSelection() {
    const prevId = state.selectedId;
    state.selectedId = null;
    state.followSelected = false;
    dom.toggleFollowBtn.classList.remove('active');
    dom.toggleFollowBtn.setAttribute('aria-pressed', 'false');

    if (prevId) {
      const prev = state.aircraft.get(prevId);
      if (prev) applyMarkerVisualState(prev);
    }

    if (state.routeLayer) state.routeLayer.clearLayers();
    dom.detailRouteNote.hidden = true;
    renderInspector(null);
    updateStatsAndViews();
  }

  // -------------------------------------------------------------------------
  // Mobile / Tablet Drawers
  // -------------------------------------------------------------------------
  function openDrawerPanel(which) {
    if (which === 'list') {
      dom.flightListPanel.classList.add('is-open');
      dom.flightDetailsPanel.classList.remove('is-open');
      dom.toggleListBtn.setAttribute('aria-expanded', 'true');
      dom.toggleDetailsBtn.setAttribute('aria-expanded', 'false');
    } else if (which === 'details') {
      dom.flightDetailsPanel.classList.add('is-open');
      dom.flightListPanel.classList.remove('is-open');
      dom.toggleDetailsBtn.setAttribute('aria-expanded', 'true');
      dom.toggleListBtn.setAttribute('aria-expanded', 'false');
    }
    dom.drawerBackdrop.hidden = false;
  }

  function closeDrawers() {
    dom.flightListPanel.classList.remove('is-open');
    dom.flightDetailsPanel.classList.remove('is-open');
    dom.toggleListBtn.setAttribute('aria-expanded', 'false');
    dom.toggleDetailsBtn.setAttribute('aria-expanded', 'false');
    dom.drawerBackdrop.hidden = true;
  }

  // -------------------------------------------------------------------------
  // Backend Communication & Auto Refresh
  // -------------------------------------------------------------------------
  async function checkHealth() {
    try {
      const resp = await fetch('/api/health', { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      state.apiConfigured = Boolean(data.apiConfigured);
      if (Number.isFinite(data.cacheTtlMs) && data.cacheTtlMs > 0) {
        state.serverCacheTtlMs = data.cacheTtlMs;
      }

      if (!state.apiConfigured) {
        setConnectionState('error', 'API Key Missing');
        showBanner(
          'error',
          'AirLabs API key required',
          'Open the .env file in the project folder, set AIRLABS_API_KEY to your AirLabs key, and restart the server (npm start).'
        );
        dom.cacheStatusReadout.textContent = 'Key not configured';
        renderFlightList([]);
        return false;
      }

      return true;
    } catch (err) {
      console.error('[Health Check] Failed:', err);
      setConnectionState('error', 'Server Offline');
      showBanner(
        'error',
        'Backend unreachable',
        'Could not reach /api/health. Ensure the Node.js server is running with "npm start".'
      );
      return false;
    }
  }

  async function fetchFlights({ force = false, reason = 'auto' } = {}) {
    const bbox = getNormalizedBounds();
    if (!bbox) return;

    const boundsKey = makeBoundsKey(bbox);
    const nowMs = Date.now();

    // Prevent redundant identical boundary queries during quick pans
    if (
      !force &&
      reason === 'move' &&
      boundsKey === state.lastFetchedBoundsKey &&
      nowMs - state.lastFetchedBoundsAtMs < SAME_BOUNDS_COOLDOWN_MS
    ) {
      return;
    }

    if (state.isFetching) {
      if (force || reason === 'move') {
        state.pendingRefetch = true;
      }
      return;
    }

    state.isFetching = true;
    dom.refreshBtn.classList.add('is-loading');

    const controller = new AbortController();
    state.activeAbortController = controller;

    try {
      const query = new URLSearchParams({
        south: String(bbox.south),
        west: String(bbox.west),
        north: String(bbox.north),
        east: String(bbox.east)
      });
      const bypassCache =
        force ||
        (reason === 'interval' && state.refreshIntervalMs > 0 && state.refreshIntervalMs < state.serverCacheTtlMs);
      if (bypassCache) query.set('force', '1');

      const resp = await fetch(`/api/flights?${query.toString()}`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store'
      });

      const payload = await resp.json().catch(() => null);

      if (!resp.ok) {
        const errCode = payload?.error?.code || `http_${resp.status}`;
        const errMsg = payload?.error?.message || `Failed to load live flights (HTTP ${resp.status}).`;

        if (errCode === 'missing_api_key') {
          state.apiConfigured = false;
          setConnectionState('error', 'API Key Missing');
          showBanner('error', 'AirLabs API key required', errMsg);
        } else if (errCode === 'unknown_api_key' || errCode === 'expired_api_key' || resp.status === 401) {
          setConnectionState('error', 'Auth Failed');
          showBanner('error', 'AirLabs authentication failed', errMsg);
        } else if (resp.status === 429) {
          setConnectionState('stale', 'Rate Limited');
          showBanner('warning', 'AirLabs rate limit reached', errMsg);
        } else {
          setConnectionState(state.lastSuccessfulFetchMs ? 'stale' : 'error', state.lastSuccessfulFetchMs ? 'Stale Data' : 'Feed Error');
          showBanner('error', 'Flight feed error', errMsg);
        }
        dom.cacheStatusReadout.textContent = 'Update failed';
        return;
      }

      if (!payload || !Array.isArray(payload.flights)) {
        throw new Error('Server returned an invalid flight payload.');
      }

      state.apiConfigured = true;
      const receivedAtMs = Date.now();
      const animNowMs = performance.now();
      state.lastSuccessfulFetchMs = receivedAtMs;
      state.lastFetchedBoundsKey = boundsKey;
      state.lastFetchedBoundsAtMs = receivedAtMs;

      const latestIds = new Set();
      for (const flight of payload.flights) {
        latestIds.add(flight.id);
        createOrUpdateTrackedAircraft(flight, animNowMs);
      }

      // Clean up aircraft markers & trails no longer present in latest valid response
      for (const [id, tracked] of state.aircraft.entries()) {
        if (!latestIds.has(id)) {
          if (tracked.visibleOnMap && state.markerLayer) {
            state.markerLayer.removeLayer(tracked.marker);
          }
          state.aircraft.delete(id);
        }
      }

      // Preserve selection when still present; otherwise notify clearly
      if (state.selectedId && !state.aircraft.has(state.selectedId)) {
        const lostId = state.selectedId;
        clearSelection();
        showBanner(
          'info',
          'Aircraft left view',
          `Selected aircraft (${lostId}) is no longer present in the current map bounds.`
        );
      } else if (payload.meta && Array.isArray(payload.meta.warnings) && payload.meta.warnings.length > 0) {
        showBanner('warning', 'Viewport notice', payload.meta.warnings[0]);
      } else {
        hideBanner();
      }

      setConnectionState('online', 'Live');

      const meta = payload.meta || {};
      if (meta.cached) {
        const ageSec = Math.round((meta.cacheAgeMs || 0) / 1000);
        dom.cacheStatusReadout.textContent = `Cached (${ageSec}s)`;
      } else {
        dom.cacheStatusReadout.textContent = `Updated ${formatClockTime(receivedAtMs)}`;
      }

      updateStatsAndViews();
      startAnimationLoop();

      // Follow mode smoothly keeps the selected aircraft centered after genuine API updates
      if (state.followSelected && state.selectedId && state.map) {
        const sel = state.aircraft.get(state.selectedId);
        if (sel) {
          state.suppressNextMoveFetch = true;
          state.map.panTo([sel.targetLat, sel.targetLng], { animate: true, duration: 0.6 });
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      console.error('[Fetch /api/flights] Error:', err);
      setConnectionState(state.lastSuccessfulFetchMs ? 'stale' : 'error', state.lastSuccessfulFetchMs ? 'Stale Data' : 'Offline');
      showBanner(
        'error',
        'Network error',
        'Unable to reach the FlightRadar Lite backend. Existing aircraft positions remain on screen.'
      );
      dom.cacheStatusReadout.textContent = 'Connection error';
    } finally {
      state.isFetching = false;
      state.activeAbortController = null;
      dom.refreshBtn.classList.remove('is-loading');

      if (state.pendingRefetch) {
        state.pendingRefetch = false;
        fetchFlights({ force: false, reason: 'move' });
      }
    }
  }

  function scheduleMoveFetch() {
    if (state.moveDebounceId !== null) {
      window.clearTimeout(state.moveDebounceId);
    }
    state.moveDebounceId = window.setTimeout(() => {
      state.moveDebounceId = null;
      fetchFlights({ force: false, reason: 'move' });
    }, MOVE_DEBOUNCE_MS);
  }

  function configureAutoRefresh() {
    if (state.refreshTimerId !== null) {
      window.clearInterval(state.refreshTimerId);
      state.refreshTimerId = null;
    }

    if (state.refreshIntervalMs > 0) {
      state.refreshTimerId = window.setInterval(() => {
        if (document.hidden) return;
        fetchFlights({ force: false, reason: 'interval' });
      }, state.refreshIntervalMs);
    }
  }

  // -------------------------------------------------------------------------
  // Event Wiring
  // -------------------------------------------------------------------------
  function bindEvents() {
    dom.refreshBtn.addEventListener('click', () => {
      fetchFlights({ force: true, reason: 'manual' });
    });

    dom.refreshIntervalSelect.addEventListener('change', () => {
      state.refreshIntervalMs = Number.parseInt(dom.refreshIntervalSelect.value, 10) || 0;
      configureAutoRefresh();
    });

    dom.dismissBannerBtn.addEventListener('click', hideBanner);

    dom.searchInput.addEventListener('input', () => {
      state.searchQuery = dom.searchInput.value;
      dom.clearSearchBtn.hidden = state.searchQuery.length === 0;
      updateStatsAndViews();
    });

    dom.clearSearchBtn.addEventListener('click', () => {
      state.searchQuery = '';
      dom.searchInput.value = '';
      dom.clearSearchBtn.hidden = true;
      dom.searchInput.focus();
      updateStatsAndViews();
    });

    document.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-tab').forEach((other) => {
          other.classList.remove('active');
          other.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        state.activeFilter = btn.dataset.filter || 'all';
        updateStatsAndViews();
      });
    });

    dom.sortSelect.addEventListener('change', () => {
      state.sortBy = dom.sortSelect.value;
      renderFlightList();
    });

    // Event delegation for flight list clicks
    dom.flightList.addEventListener('click', (event) => {
      const row = event.target.closest('.flight-row');
      if (!row) return;
      const id = row.dataset.flightId;
      if (!id) return;
      selectAircraft(id, { openDrawer: true, center: true });
    });

    dom.regionPresetSelect.addEventListener('change', () => {
      const key = dom.regionPresetSelect.value;
      const preset = REGION_PRESETS[key];
      if (!preset || !state.map) return;
      state.map.setView(preset.center, preset.zoom, { animate: true });
      dom.regionPresetSelect.value = '';
    });

    dom.mapStyleSelect.addEventListener('change', () => {
      applyMapStyle(dom.mapStyleSelect.value);
    });

    dom.toggleTrailsBtn.addEventListener('click', () => {
      state.showTrails = !state.showTrails;
      dom.toggleTrailsBtn.classList.toggle('active', state.showTrails);
      dom.toggleTrailsBtn.setAttribute('aria-pressed', String(state.showTrails));
      renderTrails();
    });

    dom.toggleRouteBtn.addEventListener('click', () => {
      state.showRoute = !state.showRoute;
      dom.toggleRouteBtn.classList.toggle('active', state.showRoute);
      dom.toggleRouteBtn.setAttribute('aria-pressed', String(state.showRoute));
      renderSelectedRoute();
    });

    dom.toggleFollowBtn.addEventListener('click', () => {
      state.followSelected = !state.followSelected;
      dom.toggleFollowBtn.classList.toggle('active', state.followSelected);
      dom.toggleFollowBtn.setAttribute('aria-pressed', String(state.followSelected));
      if (state.followSelected && state.selectedId && state.map) {
        const sel = state.aircraft.get(state.selectedId);
        if (sel) {
          state.suppressNextMoveFetch = true;
          state.map.panTo([sel.renderLat, sel.renderLng], { animate: true });
        }
      }
    });

    dom.clearSelectionBtn.addEventListener('click', clearSelection);

    dom.centerOnAircraftBtn.addEventListener('click', () => {
      if (!state.selectedId || !state.map) return;
      const sel = state.aircraft.get(state.selectedId);
      if (!sel) return;
      state.suppressNextMoveFetch = true;
      state.map.setView([sel.renderLat, sel.renderLng], Math.max(state.map.getZoom(), 7), { animate: true });
    });

    dom.enrichFlightBtn.addEventListener('click', () => {
      if (!state.selectedId) return;
      enrichSelectedAircraft(state.selectedId, { manual: true });
    });

    // Responsive drawer controls
    dom.toggleListBtn.addEventListener('click', () => openDrawerPanel('list'));
    dom.toggleDetailsBtn.addEventListener('click', () => openDrawerPanel('details'));
    dom.closeListBtn.addEventListener('click', closeDrawers);
    dom.closeDetailsBtn.addEventListener('click', closeDrawers);
    dom.drawerBackdrop.addEventListener('click', closeDrawers);

    window.addEventListener('resize', () => {
      if (state.map) state.map.invalidateSize();
      if (window.innerWidth > 1200) closeDrawers();
    });

    // Refresh relative update ages every 5 seconds
    state.ageTimerId = window.setInterval(() => {
      if (state.selectedId) {
        const sel = state.aircraft.get(state.selectedId);
        if (sel) {
          dom.detailUpdateAge.textContent = formatRelativeAge(sel.data.updatedAt);
        }
      }
    }, 5000);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.refreshIntervalMs > 0) {
        fetchFlights({ force: false, reason: 'visibility' });
      }
    });
  }

  // -------------------------------------------------------------------------
  // Bootstrapping
  // -------------------------------------------------------------------------
  async function init() {
    bindEvents();
    const mapReady = initMap();
    if (!mapReady) return;

    const healthy = await checkHealth();
    if (healthy) {
      await fetchFlights({ force: true, reason: 'init' });
    }
    configureAutoRefresh();
  }

  init();
})();
