import React from 'react';

interface IconProps {
  className?: string;
  size?: number;
}

/**
 * NATO APP-6 / MIL-STD-2525 inspired Hostile Target Diamond + Crosshair
 */
export const HostileTargetIcon: React.FC<IconProps> = ({ className = '', size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <polygon
      points="12,2 22,12 12,22 2,12"
      stroke="currentColor"
      strokeWidth="1.75"
      fill="currentColor"
      fillOpacity="0.14"
    />
    <line x1="12" y1="6" x2="12" y2="18" stroke="currentColor" strokeWidth="1.25" />
    <line x1="6" y1="12" x2="18" y2="12" stroke="currentColor" strokeWidth="1.25" />
    <circle cx="12" cy="12" r="2" fill="currentColor" />
  </svg>
);

/**
 * Tactical Strike Point / Target Lock Cross with CEP ring
 */
export const StrikePointIcon: React.FC<IconProps> = ({ className = '', size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <circle
      cx="12"
      cy="12"
      r="7.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeDasharray="3 2"
    />
    <line x1="12" y1="1.5" x2="12" y2="7" stroke="currentColor" strokeWidth="1.6" />
    <line x1="12" y1="17" x2="12" y2="22.5" stroke="currentColor" strokeWidth="1.6" />
    <line x1="1.5" y1="12" x2="7" y2="12" stroke="currentColor" strokeWidth="1.6" />
    <line x1="17" y1="12" x2="22.5" y2="12" stroke="currentColor" strokeWidth="1.6" />
    <circle cx="12" cy="12" r="1.8" fill="currentColor" />
  </svg>
);

/**
 * Recon UAV vector silhouette with forward scan cone
 */
export const ReconUavIcon: React.FC<IconProps> = ({ className = '', size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 2L14 9L22 12L14 14L13 20L16 22H8L11 20L10 14L2 12L10 9L12 2Z" fill="currentColor" />
  </svg>
);

/**
 * SIGINT Station & Bearing Sector icon
 */
export const SigintStationIcon: React.FC<IconProps> = ({ className = '', size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 12L5 4A11 11 0 0 1 19 4Z" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.2" />
    <line x1="12" y1="12" x2="12" y2="21" stroke="currentColor" strokeWidth="1.6" />
    <line x1="8" y1="21" x2="16" y2="21" stroke="currentColor" strokeWidth="1.6" />
    <circle cx="12" cy="12" r="2.2" fill="currentColor" />
  </svg>
);

/**
 * Waypoint (WP-01) tactical diamond-flag marker
 */
export const WaypointIcon: React.FC<IconProps> = ({ className = '', size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <polygon points="12,3 20,12 12,21 4,12" stroke="currentColor" strokeWidth="1.6" fill="currentColor" fillOpacity="0.14" />
    <rect x="10" y="10" width="4" height="4" fill="currentColor" />
  </svg>
);

/**
 * Previous Strike Crater (BDA-01) tactical marker
 */
export const BdaCraterIcon: React.FC<IconProps> = ({ className = '', size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2" />
    <line x1="7" y1="7" x2="17" y2="17" stroke="currentColor" strokeWidth="1.75" />
    <line x1="17" y1="7" x2="7" y2="17" stroke="currentColor" strokeWidth="1.75" />
  </svg>
);

// ============================================================================
// Leaflet L.divIcon HTML builders (NATO APP-6 / MIL-STD-2525, zero emojis)
// ============================================================================

const MONO_FONT = "'IBM Plex Mono', ui-monospace, monospace";

/**
 * Target Lock reticle with CEP ring (red signal accent #c93b3b)
 */
export function buildTargetLockMarkerHtml(): string {
  return `<div style="width:36px;height:36px;margin-left:-18px;margin-top:-18px;position:relative;pointer-events:none;">
    <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
      <circle cx="18" cy="18" r="12" stroke="#c93b3b" stroke-width="1.5" stroke-dasharray="4 3" fill="rgba(201,59,59,0.12)"/>
      <polygon points="18,4 32,18 18,32 4,18" stroke="#c93b3b" stroke-width="1.2" stroke-opacity="0.65"/>
      <line x1="18" y1="0" x2="18" y2="10" stroke="#c93b3b" stroke-width="1.8"/>
      <line x1="18" y1="26" x2="18" y2="36" stroke="#c93b3b" stroke-width="1.8"/>
      <line x1="0" y1="18" x2="10" y2="18" stroke="#c93b3b" stroke-width="1.8"/>
      <line x1="26" y1="18" x2="36" y2="18" stroke="#c93b3b" stroke-width="1.8"/>
      <circle cx="18" cy="18" r="2.2" fill="#c93b3b"/>
    </svg>
  </div>`;
}

/**
 * Hostile Contact / Verified Target Diamond (NATO APP-6)
 */
export function buildHostileTargetMarkerHtml(label: string, color = '#d49a2a'): string {
  return `<div style="transform:translate(-50%,-100%);display:inline-flex;align-items:center;gap:5px;padding:2px 6px;background:rgba(16,20,23,0.94);border:1px solid ${color};border-radius:2px;color:#dce3e8;font-family:${MONO_FONT};font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.75);">
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
      <polygon points="12,2 22,12 12,22 2,12" stroke="${color}" stroke-width="2" fill="${color}" fill-opacity="0.22"/>
      <circle cx="12" cy="12" r="2.5" fill="${color}"/>
    </svg>
    <span>${label}</span>
  </div>`;
}

/**
 * Hostile Air-Defense / EW Radar Site (MIL-STD-2525 red diamond + arc)
 */
export function buildRadarThreatMarkerHtml(label = 'SAM / EW'): string {
  return `<div style="transform:translate(-50%,-100%);display:inline-flex;align-items:center;gap:5px;padding:2px 6px;background:rgba(28,12,12,0.95);border:1px solid #c93b3b;border-radius:2px;color:#f3c6c6;font-family:${MONO_FONT};font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.75);">
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
      <polygon points="12,2 22,12 12,22 2,12" stroke="#c93b3b" stroke-width="2" fill="#c93b3b" fill-opacity="0.25"/>
      <path d="M8 14A4 4 0 0 1 16 14" stroke="#dce3e8" stroke-width="1.8"/>
      <line x1="12" y1="14" x2="12" y2="8" stroke="#dce3e8" stroke-width="1.5"/>
    </svg>
    <span>${label}</span>
  </div>`;
}

/**
 * Recon UAV Live Silhouette + Forward Scan Beam
 */
export function buildReconUavLiveHtml(bearingDeg: number): string {
  return `<div style="width:48px;height:48px;margin-left:-24px;margin-top:-24px;transform:rotate(${bearingDeg}deg);display:flex;align-items:center;justify-content:center;pointer-events:none;">
    <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
      <path d="M24 22 L10 2 L38 2 Z" fill="rgba(212,154,42,0.22)" stroke="rgba(212,154,42,0.75)" stroke-width="1"/>
      <path d="M24 14 L26 22 L38 26 L26 28 L25 35 L29 37 H19 L23 35 L22 28 L10 26 L22 22 Z" fill="#dce3e8" stroke="#090b0c" stroke-width="1"/>
    </svg>
  </div>`;
}

/**
 * Recon UAV Start Waypoint badge
 */
export function buildUavStartMarkerHtml(): string {
  return `<div style="transform:translate(-50%,-125%);display:inline-flex;align-items:center;gap:5px;padding:2px 6px;background:rgba(16,20,23,0.95);border:1px solid #d49a2a;border-radius:2px;color:#dce3e8;font-family:${MONO_FONT};font-size:10px;font-weight:600;white-space:nowrap;">
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
      <path d="M12 2L14 9L22 12L14 14L13 20L16 22H8L11 20L10 14L2 12L10 9L12 2Z" fill="#d49a2a"/>
    </svg>
    <span>UAV START (2-я точка ≤12 км)</span>
  </div>`;
}

/**
 * SIGINT Station marker
 */
export function buildSigintStationMarkerHtml(bearingDeg: number): string {
  return `<div style="transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:4px;padding:2px 6px;background:rgba(16,20,23,0.95);border:1px solid #d49a2a;border-radius:2px;color:#d49a2a;font-family:${MONO_FONT};font-size:9px;font-weight:600;white-space:nowrap;">
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none">
      <path d="M12 12L5 4A11 11 0 0 1 19 4Z" fill="#d49a2a" fill-opacity="0.28" stroke="#d49a2a" stroke-width="1.5"/>
      <line x1="12" y1="12" x2="12" y2="22" stroke="#d49a2a" stroke-width="2"/>
      <circle cx="12" cy="12" r="2.2" fill="#d49a2a"/>
    </svg>
    <span>SIGINT ${Math.round(bearingDeg)}°</span>
  </div>`;
}

/**
 * Temporary Waypoint marker (WP-01, WP-02)
 */
export function buildWaypointMarkerHtml(label: string): string {
  return `<div style="transform:translate(-50%,-100%);display:inline-flex;align-items:center;gap:4px;padding:2px 6px;background:rgba(16,20,23,0.94);border:1px solid #d49a2a;border-radius:2px;color:#dce3e8;font-family:${MONO_FONT};font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.65);">
    <svg width="10" height="10" viewBox="0 0 20 20" fill="none">
      <polygon points="10,2 18,10 10,18 2,10" stroke="#d49a2a" stroke-width="1.8" fill="#d49a2a" fill-opacity="0.2"/>
      <rect x="8.5" y="8.5" width="3" height="3" fill="#d49a2a"/>
    </svg>
    <span>${label}</span>
  </div>`;
}

/**
 * Previous Strike Crater marker (BDA-01, BDA-02)
 */
export function buildBdaCraterMarkerHtml(strikeIndex: number, customLabel?: string): string {
  const code = customLabel || `BDA-${String(strikeIndex).padStart(2, '0')}`;
  return `<div style="transform:translate(-50%,-100%);display:inline-flex;align-items:center;gap:4px;padding:2px 6px;background:rgba(28,12,12,0.94);border:1px solid #c93b3b;border-radius:2px;color:#f3c6c6;font-family:${MONO_FONT};font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.75);">
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="8" stroke="#c93b3b" stroke-width="1.8" stroke-dasharray="3 2"/>
      <line x1="7" y1="7" x2="17" y2="17" stroke="#c93b3b" stroke-width="2"/>
      <line x1="17" y1="7" x2="7" y2="17" stroke="#c93b3b" stroke-width="2"/>
    </svg>
    <span>${code}</span>
  </div>`;
}

/**
 * Approach Azimuth Vector Arrow
 */
export function buildApproachArrowHtml(headingDeg: number, color: string): string {
  return `<div style="width:18px;height:18px;margin-left:-9px;margin-top:-9px;transform:rotate(${headingDeg}deg);display:flex;align-items:center;justify-content:center;pointer-events:none;">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <polygon points="8,1 14,14 8,11 2,14" fill="${color}" stroke="#090b0c" stroke-width="1"/>
    </svg>
  </div>`;
}

/**
 * Street View / Ground Recon FOV Cone
 */
export function buildReconConeHtml(headingDeg: number): string {
  return `<div style="width:30px;height:30px;margin-left:-15px;margin-top:-15px;transform:rotate(${headingDeg}deg);display:flex;align-items:center;justify-content:center;pointer-events:none;">
    <svg width="30" height="30" viewBox="0 0 30 30" fill="none">
      <path d="M15 16 L4 2 L26 2 Z" fill="rgba(76,166,116,0.32)" stroke="#4ca674" stroke-width="1.2"/>
      <circle cx="15" cy="16" r="2.8" fill="#4ca674" stroke="#090b0c" stroke-width="1"/>
    </svg>
  </div>`;
}
