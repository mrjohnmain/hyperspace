/**
 * The head-up display: compass, navigation buttons, status text and screen fade. It's all in
 * the 3D scene, attached to the camera, so it works identically on a monitor and in a headset.
 */
import * as THREE from 'three';
import { config } from '../config';
import { canvasTexture, context2d, createCanvas } from '../scene/canvas';

const HUD_PX_W = 1024;
const HUD_PX_H = 96;
const CRUMB_PX_W = 1536;
const CRUMB_PX_H = 64;
/** At the very top of the view. */
const CRUMB_TOP_FRACTION = 0.04;
/** Space kept above the compass for the app's name and logo, in CSS pixels, on a screen. */
export const BRAND_ROOM_PX = 46;
/** Smaller than this, in CSS pixels, a button is hard to hit with a finger or read on a small screen. */
export const MIN_BUTTON_PX = 44;
/** The control column, as a number of button heights: what has to fit down the view. */
const COLUMN_IN_BUTTONS = 15;
const CRUMB_MAX_CHARS = 30;
const CRUMB_SEPARATOR = '  ›  ';
const SLIDER_PX_W = 384;
const SLIDER_PX_H = 112;
const COMPASS_PX = 256;
const BUTTON_PX = 96;
const DISTANCE = 1;
/** How long the controls take to slide away or back, in seconds. */
const SLIDE_S = 0.28;
const STATUS_WIDTH = 0.8;
/** Controls need to be bigger in a headset, to be easy to hit with a controller ray. */
const IMMERSIVE_SCALE = 1.5;
/** A comfortable region of a headset's view, as the frame to anchor to. */
const IMMERSIVE_HALF_W = 0.62;
const IMMERSIVE_HALF_H = 0.46;

export type HudButtonId =
  | 'back'
  | 'open'
  | 'turnLeft'
  | 'forward'
  | 'turnRight'
  | 'strafeLeft'
  | 'backward'
  | 'strafeRight'
  | 'lookUp'
  | 'bookmarks'
  | 'lookDown'
  | 'places'
  | 'guide'
  | 'settings'
  | 'hide'
  | 'restore';

export interface HudButtonDef {
  id: HudButtonId;
  label: string;
  /** Held buttons act for as long as they're pressed; others act once on press. */
  hold: boolean;
  col: number;
  row: number;
  /** Words on a button the full width of the grid, in place of a symbol. */
  text?: string;
  /**
   * Where it goes: in the grid (by col and row, the default), the full width straight under the
   * compass ('top'), the full width under the grid ('text', for any with words), or in the bottom
   * corner beside Settings ('corner').
   */
  place?: 'grid' | 'top' | 'corner' | 'restore';
}

export const HUD_BUTTONS: HudButtonDef[] = [
  { id: 'back', label: 'Back (Backspace)', hold: false, col: 0, row: 0 },
  { id: 'open', label: 'Open what the ring is on (Space)', hold: false, col: 1, row: 0 },
  { id: 'turnLeft', label: 'Turn left (A / ←)', hold: true, col: 0, row: 1 },
  { id: 'forward', label: 'Walk forward (W / ↑)', hold: true, col: 1, row: 1 },
  { id: 'turnRight', label: 'Turn right (D / →)', hold: true, col: 2, row: 1 },
  { id: 'strafeLeft', label: 'Step left (Shift + ←)', hold: true, col: 0, row: 2 },
  { id: 'backward', label: 'Walk backward (S / ↓)', hold: true, col: 1, row: 2 },
  { id: 'strafeRight', label: 'Step right (Shift + →)', hold: true, col: 2, row: 2 },
  { id: 'lookUp', label: 'Look up (Shift + ↑)', hold: true, col: 0, row: 3 },
  { id: 'lookDown', label: 'Look down (Shift + ↓)', hold: true, col: 2, row: 3 },
  { id: 'bookmarks', label: 'Bookmarks (B)', hold: false, col: 0, row: 4, text: 'Bookmarks' },
  { id: 'places', label: 'Places: your feeds and friends (P)', hold: false, col: 0, row: 5, text: 'Places' },
  { id: 'hide', label: 'Hide the controls (U)', hold: false, col: 0, row: 0, place: 'corner' },
  { id: 'restore', label: 'Show the controls again (U)', hold: false, col: 0, row: 0, place: 'restore' },
  { id: 'guide', label: 'Show the guide (?)', hold: false, col: 1, row: 0, place: 'corner' },
  { id: 'settings', label: 'Settings: landscape, friends and feeds', hold: false, col: 2, row: 0, place: 'corner' },
];

/**
 * The development controls are icon-only and positioned under the breadcrumbs. Their visibility
 * is a saved in-app preference; each opens a DOM panel in the HUD.
 */
export type DevelopmentHudButtonId = 'originalPage' | 'decisions';
export type HudControlId = HudButtonId | DevelopmentHudButtonId;

export interface DevelopmentHudButtonDef {
  id: DevelopmentHudButtonId;
  /** The full action, used by assistive/debug seams and the status line. */
  label: string;
  /** Development controls are icon-only. */
  text?: never;
}

export const DEVELOPMENT_HUD_BUTTONS: readonly DevelopmentHudButtonDef[] = [
  { id: 'originalPage', label: 'Show the original page in the HUD (development)' },
  { id: 'decisions', label: 'Show the rendering decisions (development)' },
];

/** The development buttons in force, if the config asks for them. */
export function shownDevelopmentButtons(): readonly DevelopmentHudButtonDef[] {
  // Construct both controls once; the in-app setting only changes visibility, never the scene graph.
  return DEVELOPMENT_HUD_BUTTONS;
}

export function isDevelopmentHudButton(id: HudControlId): id is DevelopmentHudButtonId {
  return id === 'originalPage' || id === 'decisions';
}

/** The buttons the settings ask for. */
export function shownButtons(): HudButtonDef[] {
  const wanted = config().hud.buttons;
  return HUD_BUTTONS.filter((def) => wanted[def.id] !== false);
}

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;
/** Each end is the same number of doublings from normal, which is the slider's middle. */
const SPEED_RANGE = MAX_SPEED / MIN_SPEED;
/** The track stops short of the ends, so that the knob stays on the control. */
const SLIDER_INSET = 0.09;
/** Near the middle, it settles on exactly normal speed. */
const SLIDER_DETENT = 0.03;

/** Movement speed for a slider position from 0 to 1. */
export function speedAt(fraction: number): number {
  const f = Math.max(0, Math.min(1, fraction));
  if (Math.abs(f - 0.5) < SLIDER_DETENT) return 1;
  return Math.round(MIN_SPEED * SPEED_RANGE ** f * 100) / 100;
}

/** Slider position for a movement speed. */
export function sliderPosition(speed: number): number {
  const clamped = Math.max(MIN_SPEED, Math.min(MAX_SPEED, speed));
  return Math.log(clamped / MIN_SPEED) / Math.log(SPEED_RANGE);
}

export interface HudLayout {
  compass: { x: number; y: number; radius: number };
  buttons: Record<HudButtonId, { x: number; y: number; size: number; width: number }>;
  /** Development controls, below Places. Present only when development mode is on. */
  development?: Record<DevelopmentHudButtonId, { x: number; y: number; size: number; width: number }>;
  slider: { x: number; y: number; width: number; height: number };
  transparencySlider: { x: number; y: number; width: number; height: number };
  /** Under the name in the top-left corner, up to the compass. */
  crumbs: { x: number; y: number; width: number; height: number };
  statusY: number;
  /** Keeps the status text inside narrow windows. */
  statusScale: number;
}

/**
 * Anchors everything to the top-right of a view with these half-extents at the HUD's distance:
 * the compass, then the grid of controls, the buttons with words, the speed slider, and the guide
 * and settings in the corner below. Buttons left out, by the settings
 * or for now (`hidden`), close up the column.
 */
export function hudLayout(halfW: number, halfH: number, scale = 1, hidden: ReadonlySet<HudControlId> = new Set(), room: HudRoom = {}): HudLayout {
  const brandRoom = room.brandRoom ?? 0;
  // Development controls live below the breadcrumbs at top-left, not in the navigation column.
  const developmentButtons = shownDevelopmentButtons();
  const columnButtons = COLUMN_IN_BUTTONS;
  // Size the column to the view: honor an enlarged/headset scale and the least hit size, but if the
  // requested column (normal buttons plus any Development rows) cannot fit, give way rather than
  // pushing its bottom off the screen. Below the least hit size only when there is no other way.
  const fits = Math.max(0, (halfH * 2 - brandRoom) / columnButtons);
  const requested = Math.max(Math.min(halfH * 0.09, halfW * 0.07) * scale, room.minSize ?? 0);
  const size = Math.min(requested, fits);
  const gap = size * 0.12;
  const margin = size * 0.35;
  const gridW = size * 3 + gap * 2;
  const radius = gridW / 2;
  const left = halfW - margin - gridW;
  // The app's name and logo sit above the compass, when there's a name to show.
  const compass = { x: left + radius, y: halfH - margin - brandRoom - radius, radius };
  const buttons = {} as HudLayout['buttons'];
  const shown = new Set(shownButtons().map((def) => def.id).filter((id) => !hidden.has(id)));
  const placeOf = (def: HudButtonDef) => def.place ?? (def.text ? 'text' : 'grid');
  const wide = (y: number) => ({ x: left + gridW / 2, y, size, width: gridW });
  let cursor = compass.y - radius - gap * 2;
  // A button left out still has a place, where it would go, so that it can be shown again.
  for (const def of HUD_BUTTONS.filter((d) => placeOf(d) === 'top')) {
    buttons[def.id] = wide(cursor - size / 2);
    if (shown.has(def.id)) cursor -= size + gap * 2;
  }
  const grid = HUD_BUTTONS.filter((d) => placeOf(d) === 'grid');
  const gridTop = cursor;
  for (const def of grid) buttons[def.id] = { x: left + size / 2 + def.col * (size + gap), y: gridTop - size / 2 - def.row * (size + gap), size, width: size };
  // The rows of the grid there are, so that leaving out the bottom row closes the gap.
  const rows = Math.max(-1, ...grid.filter((def) => shown.has(def.id)).map((def) => def.row)) + 1;
  cursor = gridTop - rows * (size + gap);
  for (const def of HUD_BUTTONS.filter((d) => placeOf(d) === 'text')) {
    buttons[def.id] = wide(cursor - size / 2);
    if (shown.has(def.id)) cursor -= size + gap;
  }
  const development = developmentButtons.length
    ? ({} as Record<DevelopmentHudButtonId, { x: number; y: number; size: number; width: number }>)
    : undefined;
  const devSize = size * 0.72;
  const devGap = gap * 0.8;
  const crumbTop = halfH * (1 - CRUMB_TOP_FRACTION);
  const crumbHeightForDev = Math.min(size * 0.6, (Math.max(size, left - margin * 2 - (-halfW + margin)) * CRUMB_PX_H) / CRUMB_PX_W);
  const devY = crumbTop - crumbHeightForDev - devGap - devSize / 2;
  const devLeft = -halfW + margin;
  developmentButtons.forEach((def, index) => {
    const x = devLeft + devSize / 2 + index * (devSize + devGap);
    development![def.id] = { x, y: devY, size: devSize, width: devSize };
  });
  const sliderHeight = size * 0.8;
  const slider = { x: left + gridW / 2, y: cursor - gap - sliderHeight / 2, width: gridW, height: sliderHeight };
  const transparencySlider = { x: slider.x, y: slider.y - sliderHeight - gap * 0.65, width: slider.width, height: slider.height };
  cursor = transparencySlider.y - sliderHeight / 2 - gap * 2;
  // Alone in the top-right corner, small, while everything else is hidden.
  const small = size * 0.7;
  for (const def of HUD_BUTTONS.filter((d) => placeOf(d) === 'restore')) {
    buttons[def.id] = { x: halfW - margin - small / 2, y: halfH - margin - small / 2, size: small, width: small };
  }
  for (const def of HUD_BUTTONS.filter((d) => placeOf(d) === 'corner')) {
    buttons[def.id] = { x: left + size / 2 + def.col * (size + gap), y: cursor - size / 2, size, width: size };
  }
  const crumbsLeft = -halfW + margin;
  const crumbsRoom = Math.max(size, left - margin * 2 - crumbsLeft);
  const crumbsHeight = Math.min(size * 0.6, (crumbsRoom * CRUMB_PX_H) / CRUMB_PX_W);
  const crumbsWidth = (crumbsHeight * CRUMB_PX_W) / CRUMB_PX_H;
  const crumbs = { x: crumbsLeft + crumbsWidth / 2, y: halfH * (1 - CRUMB_TOP_FRACTION) - crumbsHeight / 2, width: crumbsWidth, height: crumbsHeight };
  return { compass, buttons, ...(development ? { development } : {}), slider, transparencySlider, crumbs, statusY: -halfH * 0.72, statusScale: Math.min(1, (halfW * 1.8) / STATUS_WIDTH) };
}

/** What's to be kept clear, in the HUD's units: room above the compass for the name, and the least a button may be. */
export interface HudRoom {
  brandRoom?: number;
  minSize?: number;
}

/** Half-extents of the view at the HUD's distance. */
export function viewExtents(aspect: number, fovDeg: number): { halfW: number; halfH: number } {
  const halfH = Math.tan((fovDeg * Math.PI) / 360) * DISTANCE;
  return { halfW: halfH * aspect, halfH };
}

/** Compass bearing in degrees, clockwise from north (-z), for a horizontal direction. */
export function headingFromDirection(x: number, z: number): number {
  const degrees = (Math.atan2(x, -z) * 180) / Math.PI;
  return (degrees + 360) % 360;
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function cardinal(degrees: number): string {
  return CARDINALS[Math.round(((degrees % 360) + 360) % 360 / 45) % 8];
}

type Ctx = CanvasRenderingContext2D;

/** The rotating card: north up in its own frame, degree ticks and cardinal letters. */
export function paintCompassCard(ctx: Ctx, size: number): void {
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(c, c, c - 2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8, 11, 24, 0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(223, 230, 255, 0.85)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let degrees = 0; degrees < 360; degrees += 15) {
    const angle = (degrees * Math.PI) / 180;
    const major = degrees % 90 === 0;
    const minor = degrees % 45 === 0;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const outer = c - 8;
    const inner = outer - (major ? 18 : minor ? 13 : 7);
    ctx.beginPath();
    ctx.moveTo(c + sin * inner, c - cos * inner);
    ctx.lineTo(c + sin * outer, c - cos * outer);
    ctx.lineWidth = major ? 4 : 2;
    ctx.strokeStyle = degrees === 0 ? '#ff5b4f' : 'rgba(223, 230, 255, 0.8)';
    ctx.stroke();
    if (major) {
      const letter = CARDINALS[degrees / 45];
      ctx.save();
      ctx.translate(c + sin * (c - 46), c - cos * (c - 46));
      ctx.rotate(angle);
      ctx.font = `700 ${size * 0.15}px system-ui, sans-serif`;
      ctx.fillStyle = degrees === 0 ? '#ff5b4f' : '#eef2ff';
      ctx.fillText(letter, 0, 0);
      ctx.restore();
    }
  }
}

/** The fixed marker at the top of the compass, showing which way you face. */
export function paintCompassMarker(ctx: Ctx, size: number): void {
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.moveTo(size / 2, 14);
  ctx.lineTo(size / 2 - 11, -6);
  ctx.lineTo(size / 2 + 11, -6);
  ctx.closePath();
  ctx.fill();
}

function paintCompassReadout(ctx: Ctx, size: number, text: string): void {
  ctx.clearRect(0, 0, size, size);
  ctx.font = `700 ${size * 0.5}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(text, size / 2, size / 2);
}

function arrow(ctx: Ctx, c: number, angle: number, length: number): void {
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -length);
  ctx.lineTo(length * 0.72, length * 0.45);
  ctx.lineTo(-length * 0.72, length * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** A button with words on it. */
export function paintWordButton(ctx: Ctx, width: number, height: number, text: string): void {
  ctx.clearRect(0, 0, width, height);
  ctx.beginPath();
  ctx.roundRect(2, 2, width - 4, height - 4, height * 0.2);
  ctx.fillStyle = 'rgba(8, 11, 24, 0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(223, 230, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Word buttons vary in width only by the grid; shrink a long word rather than paint past its face.
  let font = height * 0.42;
  ctx.font = `600 ${font}px system-ui, sans-serif`;
  const max = width - height * 0.3;
  if (ctx.measureText(text).width > max) {
    font = Math.max(height * 0.22, font * (max / ctx.measureText(text).width));
    ctx.font = `600 ${font}px system-ui, sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eef2ff';
  ctx.fillText(text, width / 2, height / 2 + 2, max);
}

/** Button faces are drawn as shapes, so they don't depend on what fonts exist. */
function paintDevelopmentButton(ctx: Ctx, size: number, id: DevelopmentHudButtonId): void {
  const c = size / 2;
  const u = size * 0.22;
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath(); ctx.roundRect(2, 2, size - 4, size - 4, size * 0.2);
  ctx.fillStyle = 'rgba(8, 11, 24, 0.82)'; ctx.fill();
  ctx.strokeStyle = 'rgba(223, 230, 255, 0.65)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#eef2ff'; ctx.fillStyle = '#eef2ff'; ctx.lineWidth = Math.max(2, size * 0.045); ctx.lineCap = 'round';
  if (id === 'originalPage') {
    ctx.strokeRect(c - u * 0.72, c - u, u * 1.44, u * 2);
    ctx.beginPath(); ctx.moveTo(c - u * 0.42, c - u * 0.35); ctx.lineTo(c + u * 0.42, c - u * 0.35); ctx.moveTo(c - u * 0.42, c + u * 0.05); ctx.lineTo(c + u * 0.42, c + u * 0.05); ctx.moveTo(c - u * 0.42, c + u * 0.45); ctx.lineTo(c + u * 0.2, c + u * 0.45); ctx.stroke();
  } else {
    for (let i = -1; i <= 1; i++) { const y = c + i * u * 0.72; ctx.beginPath(); ctx.arc(c - u * 0.72, y, u * 0.12, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.moveTo(c - u * 0.32, y); ctx.lineTo(c + u * 0.8, y); ctx.stroke(); }
  }
}

export function paintButton(ctx: Ctx, size: number, id: HudButtonId): void {
  const c = size / 2;
  const unit = size * 0.26;
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.roundRect(2, 2, size - 4, size - 4, size * 0.2);
  ctx.fillStyle = 'rgba(8, 11, 24, 0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(223, 230, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#eef2ff';
  ctx.strokeStyle = '#eef2ff';
  ctx.lineWidth = size * 0.07;
  ctx.lineCap = 'round';
  switch (id) {
    case 'forward':
      return arrow(ctx, c, 0, unit);
    case 'backward':
      return arrow(ctx, c, Math.PI, unit);
    case 'strafeLeft':
      return arrow(ctx, c, -Math.PI / 2, unit);
    case 'strafeRight':
      return arrow(ctx, c, Math.PI / 2, unit);
    case 'back':
      ctx.beginPath();
      ctx.moveTo(c + unit, c);
      ctx.lineTo(c - unit * 0.5, c);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(c - unit * 1.1, c);
      ctx.lineTo(c - unit * 0.3, c - unit * 0.65);
      ctx.lineTo(c - unit * 0.3, c + unit * 0.65);
      ctx.closePath();
      ctx.fill();
      return;
    case 'guide':
      ctx.font = `700 ${size * 0.62}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', c, c + size * 0.025);
      return;
    case 'hide':
    case 'restore': {
      // A chevron: up to put the controls away, down to bring them back.
      const dir = id === 'hide' ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(c - unit, c - dir * unit * 0.45);
      ctx.lineTo(c, c + dir * unit * 0.55);
      ctx.lineTo(c + unit, c - dir * unit * 0.45);
      ctx.stroke();
      return;
    }
    case 'settings': {
      // A cog: eight teeth round a ring.
      const teeth = 8;
      ctx.beginPath();
      for (let i = 0; i < teeth * 2; i++) {
        const r = i % 2 ? unit * 0.78 : unit * 1.05;
        const a0 = ((i - 0.5) * Math.PI) / teeth;
        const a1 = ((i + 0.5) * Math.PI) / teeth;
        ctx.lineTo(c + Math.cos(a0) * r, c + Math.sin(a0) * r);
        ctx.lineTo(c + Math.cos(a1) * r, c + Math.sin(a1) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(8, 11, 24, 0.9)';
      ctx.beginPath();
      ctx.arc(c, c, unit * 0.36, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    case 'open':
      ctx.beginPath();
      ctx.arc(c, c, unit * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c, c, unit * 0.22, 0, Math.PI * 2);
      ctx.fill();
      return;
    case 'turnLeft':
    case 'turnRight': {
      const left = id === 'turnLeft';
      ctx.beginPath();
      ctx.arc(c, c + unit * 0.2, unit * 0.85, left ? -Math.PI * 0.1 : -Math.PI * 0.9, left ? -Math.PI * 0.8 : -Math.PI * 0.2, left);
      ctx.stroke();
      const tipX = c + (left ? -1 : 1) * unit * 0.9;
      const tipY = c - unit * 0.1;
      ctx.beginPath();
      ctx.moveTo(tipX + (left ? -1 : 1) * unit * 0.35, tipY - unit * 0.1);
      ctx.lineTo(tipX - (left ? -1 : 1) * unit * 0.5, tipY - unit * 0.35);
      ctx.lineTo(tipX - (left ? -1 : 1) * unit * 0.25, tipY + unit * 0.45);
      ctx.closePath();
      ctx.fill();
      return;
    }
    case 'lookUp':
    case 'lookDown': {
      const dir = id === 'lookUp' ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(c - unit, c + dir * unit * 0.3);
      ctx.lineTo(c, c - dir * unit * 0.5);
      ctx.lineTo(c + unit, c + dir * unit * 0.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(c - unit, c + dir * unit);
      ctx.lineTo(c + unit, c + dir * unit);
      ctx.stroke();
      return;
    }
  }
}

/** The speed slider: its value in words, above a track with a knob. */
export function paintSlider(ctx: Ctx, width: number, height: number, speed: number): void {
  ctx.clearRect(0, 0, width, height);
  ctx.beginPath();
  ctx.roundRect(2, 2, width - 4, height - 4, height * 0.18);
  ctx.fillStyle = 'rgba(8, 11, 24, 0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(223, 230, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = `600 ${height * 0.34}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eef2ff';
  ctx.fillText(`Speed ${speed}×`, width / 2, height * 0.3);
  const y = height * 0.72;
  const from = width * SLIDER_INSET;
  const to = width * (1 - SLIDER_INSET);
  const knob = from + (to - from) * sliderPosition(speed);
  ctx.lineCap = 'round';
  ctx.lineWidth = height * 0.08;
  ctx.strokeStyle = 'rgba(223, 230, 255, 0.4)';
  ctx.beginPath();
  ctx.moveTo(from, y);
  ctx.lineTo(to, y);
  ctx.stroke();
  ctx.strokeStyle = '#ffd166';
  ctx.beginPath();
  ctx.moveTo(from, y);
  ctx.lineTo(knob, y);
  ctx.stroke();
  // A tick at normal speed, to find it again.
  ctx.fillStyle = 'rgba(223, 230, 255, 0.8)';
  ctx.fillRect((from + to) / 2 - 1.5, y - height * 0.11, 3, height * 0.22);
  ctx.beginPath();
  ctx.arc(knob, y, height * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd166';
  ctx.fill();
}

export interface CrumbRegion {
  /** Its place in the history, or null for the marker standing in for those that don't fit. */
  index: number | null;
  label: string;
  x: number;
  width: number;
}

const clampLabel = (label: string) => (label.length > CRUMB_MAX_CHARS ? `${label.slice(0, CRUMB_MAX_CHARS - 1).trimEnd()}…` : label);

/** Which crumbs fit, and where. When too many, the oldest give way, except where it all began. */
export function layoutCrumbs(labels: readonly string[], width: number, measure: (text: string) => number): CrumbRegion[] {
  const pad = 14;
  const separator = measure(CRUMB_SEPARATOR);
  const widthOf = (label: string) => measure(label) + pad * 2;
  const clamped = labels.map(clampLabel);
  const total = (indexes: number[]) => indexes.reduce((sum, i) => sum + widthOf(clamped[i]) + separator, -separator);
  let shown = clamped.map((_, i) => i);
  const gap = '…';
  let hasGap = false;
  while (shown.length > 2 && total(shown) + (hasGap ? widthOf(gap) + separator : 0) > width) {
    shown = [shown[0], ...shown.slice(2)];
    hasGap = true;
  }
  const regions: CrumbRegion[] = [];
  let x = 0;
  shown.forEach((index, i) => {
    regions.push({ index, label: clamped[index], x, width: widthOf(clamped[index]) });
    x += widthOf(clamped[index]) + separator;
    if (i === 0 && hasGap) {
      regions.push({ index: null, label: gap, x, width: widthOf(gap) });
      x += widthOf(gap) + separator;
    }
  });
  return regions;
}

function paintCrumbs(ctx: Ctx, regions: readonly CrumbRegion[]): void {
  ctx.clearRect(0, 0, CRUMB_PX_W, CRUMB_PX_H);
  ctx.font = CRUMB_FONT;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const last = regions[regions.length - 1];
  if (!last) return;
  ctx.fillStyle = 'rgba(8, 11, 24, 0.78)';
  ctx.beginPath();
  ctx.roundRect(0, 0, Math.min(CRUMB_PX_W, last.x + last.width), CRUMB_PX_H, CRUMB_PX_H * 0.25);
  ctx.fill();
  regions.forEach((region, i) => {
    // The last is where you are, and the others are links.
    ctx.fillStyle = region === last ? '#ffffff' : region.index === null ? '#a8b1d3' : '#ffd166';
    ctx.fillText(region.label, region.x + 14, CRUMB_PX_H / 2 + 2);
    if (i < regions.length - 1) {
      ctx.fillStyle = '#a8b1d3';
      ctx.fillText(CRUMB_SEPARATOR, region.x + region.width, CRUMB_PX_H / 2 + 2);
    }
  });
}

const CRUMB_FONT = '600 36px system-ui, sans-serif';

function hudMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
}

const NORMAL_OPACITY = 0.82;

/** Same footprint and typography as speed, with a plain centred label and 25–100% opacity. */
export function paintTransparencySlider(ctx: Ctx, width: number, height: number, opacity: number): void {
  ctx.clearRect(0, 0, width, height);
  ctx.beginPath(); ctx.roundRect(2, 2, width - 4, height - 4, height * 0.18);
  ctx.fillStyle = 'rgba(8, 11, 24, 0.78)'; ctx.fill();
  ctx.strokeStyle = 'rgba(223, 230, 255, 0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.font = `600 ${height * 0.34}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#eef2ff';
  ctx.fillText('Transparency', width / 2, height * 0.3);
  const y = height * 0.72; const from = width * SLIDER_INSET; const to = width * (1 - SLIDER_INSET);
  const fraction = (Math.max(25, Math.min(100, opacity)) - 25) / 75;
  const knob = from + (to - from) * fraction;
  ctx.lineCap = 'round'; ctx.lineWidth = height * 0.08; ctx.strokeStyle = 'rgba(223, 230, 255, 0.4)';
  ctx.beginPath(); ctx.moveTo(from, y); ctx.lineTo(to, y); ctx.stroke();
  ctx.strokeStyle = '#ffd166'; ctx.beginPath(); ctx.moveTo(from, y); ctx.lineTo(knob, y); ctx.stroke();
  ctx.fillStyle = 'rgba(223, 230, 255, 0.8)'; ctx.fillRect((from + to) / 2 - 1.5, y - height * 0.11, 3, height * 0.22);
}

export class Hud {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly panel: THREE.Mesh;
  /** Everything that's put away when the controls are hidden. */
  private readonly controlGroup = new THREE.Group();
  private collapsedValue = false;
  /** How far the controls have slid away: 0 in place, 1 out of sight. */
  private slide = 0;
  private lastUpdate: number | null = null;
  private lastLayout: HudLayout | null = null;
  private readonly veil: THREE.Mesh;
  private readonly veilMaterial: THREE.MeshBasicMaterial;
  readonly reticle: THREE.Mesh;
  private text = '';
  private transient = '';
  private transientUntil = 0;
  private shown = '';

  private readonly card: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly readout: THREE.Mesh;
  private readonly readoutCtx: CanvasRenderingContext2D;
  private readonly readoutTexture: THREE.CanvasTexture;
  private readoutText = '';
  private headingDegrees = 0;
  private readonly buttons = new Map<HudControlId, THREE.Mesh>();
  private readonly disabled = new Set<HudControlId>();
  /** Left out for now, such as Places with nowhere else to go: out of sight, and the column closes up. */
  private readonly hidden = new Set<HudControlId>();
  /** How the layout was last worked out, to work it out again when a button comes or goes. */
  private layoutFor: (hidden: ReadonlySet<HudControlId>) => HudLayout = (hidden) => hudLayout(1, 1, 1, hidden);
  private hovered: HudControlId | null = null;
  private readonly pressed = new Set<HudControlId>();
  private readonly slider: THREE.Mesh;
  private readonly sliderCtx: CanvasRenderingContext2D;
  private readonly sliderTexture: THREE.CanvasTexture;
  private readonly transparencySlider: THREE.Mesh;
  private readonly transparencySliderCtx: CanvasRenderingContext2D;
  private readonly transparencySliderTexture: THREE.CanvasTexture;
  private transparencyValue = 100;
  private readonly crumbs: THREE.Mesh;
  private readonly crumbsCtx: CanvasRenderingContext2D;
  private readonly crumbsTexture: THREE.CanvasTexture;
  private crumbRegions: CrumbRegion[] = [];
  private crumbKey = '';

  constructor(camera: THREE.Camera) {
    this.controlGroup.name = 'hud-controls';
    camera.add(this.controlGroup);
    const canvas = createCanvas(HUD_PX_W, HUD_PX_H);
    this.ctx = context2d(canvas);
    this.texture = canvasTexture(canvas, 1);
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(STATUS_WIDTH, 0.075), hudMaterial(this.texture));
    this.panel.renderOrder = 1000;
    this.panel.visible = false;
    camera.add(this.panel);

    this.veilMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false });
    this.veil = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), this.veilMaterial);
    this.veil.renderOrder = 999;
    this.veil.visible = false;
    camera.add(this.veil);

    this.reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.004, 0.0065, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false, fog: false }),
    );
    this.reticle.position.z = -0.6;
    this.reticle.renderOrder = 1000;
    camera.add(this.reticle);

    const square = () => new THREE.PlaneGeometry(1, 1);
    const cardCanvas = createCanvas(COMPASS_PX, COMPASS_PX);
    paintCompassCard(context2d(cardCanvas), COMPASS_PX);
    this.card = new THREE.Mesh(square(), hudMaterial(canvasTexture(cardCanvas, 4)));
    this.card.name = 'compass-card';
    this.card.renderOrder = 1001;
    this.controlGroup.add(this.card);
    const { hud } = config();

    const markerCanvas = createCanvas(COMPASS_PX, COMPASS_PX);
    paintCompassMarker(context2d(markerCanvas), COMPASS_PX);
    this.marker = new THREE.Mesh(square(), hudMaterial(canvasTexture(markerCanvas, 1)));
    this.marker.renderOrder = 1002;
    this.controlGroup.add(this.marker);

    const readoutCanvas = createCanvas(BUTTON_PX, BUTTON_PX);
    this.readoutCtx = context2d(readoutCanvas);
    this.readoutTexture = canvasTexture(readoutCanvas, 1);
    this.readout = new THREE.Mesh(square(), hudMaterial(this.readoutTexture));
    this.readout.renderOrder = 1003;
    this.controlGroup.add(this.readout);
    for (const part of [this.card, this.marker, this.readout]) part.visible = hud.compass;

    const addFace = (id: HudControlId, label: string | undefined, text: string | undefined, parent: THREE.Object3D): void => {
      const buttonCanvas = createCanvas(text ? BUTTON_PX * 3 : BUTTON_PX, BUTTON_PX);
      if (isDevelopmentHudButton(id)) paintDevelopmentButton(context2d(buttonCanvas), BUTTON_PX, id);
      else if (text) paintWordButton(context2d(buttonCanvas), BUTTON_PX * 3, BUTTON_PX, text);
      else paintButton(context2d(buttonCanvas), BUTTON_PX, id as HudButtonId);
      const material = hudMaterial(canvasTexture(buttonCanvas, 1));
      material.opacity = NORMAL_OPACITY;
      const mesh = new THREE.Mesh(square(), material);
      mesh.name = `hud-${id}`;
      if (label) mesh.userData.label = label;
      mesh.renderOrder = 1001;
      this.buttons.set(id, mesh);
      parent.add(mesh);
    };
    for (const def of shownButtons()) {
      // The way back stays out while the rest is put away, and only then.
      const restore = def.id === 'restore';
      addFace(def.id, def.label, def.text, restore ? camera : this.controlGroup);
      if (restore) this.buttons.get(def.id)!.visible = false;
    }
    for (const def of shownDevelopmentButtons()) {
      addFace(def.id, def.label, undefined, this.controlGroup);
      this.buttons.get(def.id)!.visible = false;
    }
    const sliderCanvas = createCanvas(SLIDER_PX_W, SLIDER_PX_H);
    this.sliderCtx = context2d(sliderCanvas);
    this.sliderTexture = canvasTexture(sliderCanvas, 1);
    const sliderMaterial = hudMaterial(this.sliderTexture);
    sliderMaterial.opacity = NORMAL_OPACITY;
    this.slider = new THREE.Mesh(square(), sliderMaterial);
    this.slider.name = 'hud-speed';
    this.slider.renderOrder = 1001;
    this.slider.visible = hud.speedSlider;
    this.controlGroup.add(this.slider);
    const transparencyCanvas = createCanvas(SLIDER_PX_W, SLIDER_PX_H);
    this.transparencySliderCtx = context2d(transparencyCanvas);
    this.transparencySliderTexture = canvasTexture(transparencyCanvas, 1);
    this.transparencySlider = new THREE.Mesh(square(), hudMaterial(this.transparencySliderTexture));
    this.transparencySlider.name = 'hud-transparency';
    this.transparencySlider.renderOrder = 1001;
    this.controlGroup.add(this.transparencySlider);
    const crumbCanvas = createCanvas(CRUMB_PX_W, CRUMB_PX_H);
    this.crumbsCtx = context2d(crumbCanvas);
    this.crumbsTexture = canvasTexture(crumbCanvas, 1);
    this.crumbs = new THREE.Mesh(square(), hudMaterial(this.crumbsTexture));
    this.crumbs.name = 'hud-breadcrumbs';
    this.crumbs.renderOrder = 1001;
    this.crumbs.visible = false;
    this.controlGroup.add(this.crumbs);
    this.setSpeed(1);
    this.setTransparency(100);
    this.setHeading(0);
    this.setViewport(16 / 9, 70);
  }

  /**
   * Re-anchors for a window of this shape, `heightPx` CSS pixels tall: buttons are kept large
   * enough to hit on a small screen, and room is left above the compass for the app's name.
   */
  setViewport(aspect: number, fovDeg: number, heightPx = 0): void {
    const { halfW, halfH } = viewExtents(aspect, fovDeg);
    const perPx = heightPx > 0 ? (halfH * 2) / heightPx : 0;
    const room: HudRoom = { minSize: MIN_BUTTON_PX * perPx, brandRoom: config().hud.brand ? BRAND_ROOM_PX * perPx : 0 };
    this.layoutFor = (hidden) => hudLayout(halfW, halfH, 1, hidden, room);
    this.applyLayout(this.layoutFor(this.hidden));
  }

  /** Where everything is, as last laid out. */
  get layout(): HudLayout {
    return this.layoutFor(this.hidden);
  }

  /** Re-anchors for a headset, whose edges aren't comfortable to look at. */
  setImmersive(): void {
    this.layoutFor = (hidden) => hudLayout(IMMERSIVE_HALF_W, IMMERSIVE_HALF_H, IMMERSIVE_SCALE, hidden);
    this.applyLayout(this.layoutFor(this.hidden));
  }

  private applyLayout(layout: HudLayout): void {
    this.lastLayout = layout;
    const { compass, buttons, statusY, statusScale } = layout;
    const diameter = compass.radius * 2;
    for (const [mesh, scale] of [[this.card, diameter], [this.marker, diameter], [this.readout, diameter * 0.42]] as const) {
      mesh.position.set(compass.x, compass.y, -DISTANCE);
      mesh.scale.setScalar(scale);
    }
    for (const [id, mesh] of this.buttons) {
      const place = isDevelopmentHudButton(id) ? layout.development?.[id] : buttons[id as HudButtonId];
      if (!place) continue;
      mesh.position.set(place.x, place.y, -DISTANCE);
      mesh.scale.set(place.width, place.size, 1);
    }
    this.crumbs.position.set(layout.crumbs.x, layout.crumbs.y, -DISTANCE);
    this.crumbs.scale.set(layout.crumbs.width, layout.crumbs.height, 1);
    this.slider.position.set(layout.slider.x, layout.slider.y, -DISTANCE);
    this.slider.scale.set(layout.slider.width, layout.slider.height, 1);
    this.transparencySlider.position.set(layout.transparencySlider.x, layout.transparencySlider.y, -DISTANCE);
    this.transparencySlider.scale.set(layout.transparencySlider.width, layout.transparencySlider.height, 1);
    this.panel.position.set(0, statusY, -DISTANCE);
    this.panel.scale.setScalar(statusScale);
  }

  /** Turns the card to a bearing. Facing east, the E comes round to the top. */
  setHeading(degrees: number): void {
    this.headingDegrees = degrees;
    this.card.rotation.z = (degrees * Math.PI) / 180;
    const text = cardinal(degrees);
    if (text !== this.readoutText) {
      this.readoutText = text;
      paintCompassReadout(this.readoutCtx, BUTTON_PX, text);
      this.readoutTexture.needsUpdate = true;
    }
  }

  get heading(): number {
    return this.headingDegrees;
  }

  get cardRotation(): number {
    return this.card.rotation.z;
  }

  get headingLabel(): string {
    return this.readoutText;
  }

  get hasCompass(): boolean {
    return this.card.visible;
  }

  /** The HUD button this ray is on, disabled or not (a disabled one still absorbs the click). */
  buttonAt(raycaster: THREE.Raycaster): HudControlId | null {
    // While they slide away they can no longer be pressed; the arrow can as soon as it's there.
    const shown = [...this.buttons.values()].filter((mesh) => mesh.visible && (mesh.parent !== this.controlGroup || !this.collapsedValue));
    const hit = raycaster.intersectObjects(shown, false)[0];
    if (!hit) return null;
    for (const [id, mesh] of this.buttons) if (mesh === hit.object) return id;
    return null;
  }

  /** Shows the trail from the valley, even when it is the only place in the history. */
  setCrumbs(labels: readonly string[]): void {
    const key = labels.join('\n');
    if (key === this.crumbKey) return;
    this.crumbKey = key;
    this.crumbs.visible = labels.length > 0 && config().hud.breadcrumbs;
    this.crumbsCtx.font = CRUMB_FONT;
    this.crumbRegions = layoutCrumbs(labels, CRUMB_PX_W, (text) => this.crumbsCtx.measureText(text).width);
    paintCrumbs(this.crumbsCtx, this.crumbRegions);
    this.crumbsTexture.needsUpdate = true;
  }

  /** The crumb this ray is on, if it's one that can be gone back to. */
  crumbAt(raycaster: THREE.Raycaster): CrumbRegion | null {
    if (!this.crumbs.visible) return null;
    const hit = raycaster.intersectObject(this.crumbs, false)[0];
    if (!hit?.uv) return null;
    const x = hit.uv.x * CRUMB_PX_W;
    const last = this.crumbRegions[this.crumbRegions.length - 1];
    return this.crumbRegions.find((region) => region !== last && region.index !== null && x >= region.x && x <= region.x + region.width) ?? null;
  }

  /** Where a crumb is on the HUD, in the plane of the crumbs, from -0.5 to 0.5 across. */
  crumbPosition(index: number): number | null {
    const region = this.crumbRegions.find((r) => r.index === index);
    return region ? (region.x + region.width / 2) / CRUMB_PX_W - 0.5 : null;
  }

  get crumbsMesh(): THREE.Mesh {
    return this.crumbs;
  }

  get crumbLabels(): string[] {
    return this.crumbs.visible ? this.crumbRegions.map((region) => region.label) : [];
  }

  /** Shows or hides the two review tools without rebuilding the HUD. */
  setDevelopmentEnabled(enabled: boolean): void {
    let changed = false;
    for (const id of ['originalPage', 'decisions'] as const) {
      const mesh = this.buttons.get(id);
      if (!mesh) continue;
      if (enabled) {
        if (this.hidden.delete(id)) changed = true;
        if (!mesh.visible) { mesh.visible = true; changed = true; }
      } else {
        if (!this.hidden.has(id)) { this.hidden.add(id); changed = true; }
        if (mesh.visible) { mesh.visible = false; changed = true; }
      }
    }
    if (changed) this.applyLayout(this.layoutFor(this.hidden));
  }

  /** Applies one opacity setting to every visible HUD element, including controls and navigation. */
  setTransparency(value: number): void {
    this.transparencyValue = Math.max(25, Math.min(100, Number.isFinite(value) ? value : 100));
    const opacity = this.transparencyValue / 100;
    for (const mesh of [this.card, this.marker, this.readout, this.slider, this.transparencySlider, this.crumbs, this.panel, this.reticle, ...this.buttons.values()]) {
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.transparent = true;
      material.opacity = opacity * (mesh === this.panel ? 1 : NORMAL_OPACITY);
      material.needsUpdate = true;
    }
    for (const id of this.buttons.keys()) this.refreshButton(id);
    paintTransparencySlider(this.transparencySliderCtx, SLIDER_PX_W, SLIDER_PX_H, this.transparencyValue);
    this.transparencySliderTexture.needsUpdate = true;
  }

  /** Shows a movement speed on the slider. */
  setSpeed(speed: number): void {
    paintSlider(this.sliderCtx, SLIDER_PX_W, SLIDER_PX_H, speed);
    this.sliderTexture.needsUpdate = true;
  }

  isOnSlider(raycaster: THREE.Raycaster): boolean {
    return this.slider.visible && raycaster.intersectObject(this.slider, false).length > 0;
  }

  isOnTransparencySlider(raycaster: THREE.Raycaster): boolean {
    return this.transparencySlider.visible && raycaster.intersectObject(this.transparencySlider, false).length > 0;
  }

  /** Where a ray points along the slider, from 0 to 1, even off its ends: it's being dragged. */
  sliderFractionFrom(ray: THREE.Ray, transparency = false): number | null {
    const mesh = transparency ? this.transparencySlider : this.slider;
    mesh.updateWorldMatrix(true, false);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      new THREE.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld),
      new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld),
    );
    const point = ray.intersectPlane(plane, new THREE.Vector3());
    if (!point) return null;
    const x = mesh.worldToLocal(point).x + 0.5;
    return Math.max(0, Math.min(1, (x - SLIDER_INSET) / (1 - SLIDER_INSET * 2)));
  }

  get sliderMesh(): THREE.Mesh { return this.slider; }
  get transparencySliderMesh(): THREE.Mesh { return this.transparencySlider; }

  /** Everything the mouse can see of the HUD, for checking how it fits the window. */
  get controls(): THREE.Mesh[] {
    return [this.card, ...this.buttons.values(), this.slider, this.transparencySlider].filter((mesh) => mesh.visible && (mesh.parent !== this.controlGroup || !this.collapsedValue));
  }

  /** Whether the settings put this button on the HUD. */
  hasButton(id: HudControlId): boolean {
    return this.buttons.has(id);
  }

  buttonMesh(id: HudControlId): THREE.Mesh {
    const mesh = this.buttons.get(id);
    if (!mesh) throw new Error(`The ${id} button is turned off in the settings`);
    return mesh;
  }

  isShown(id: HudControlId): boolean {
    const mesh = this.buttons.get(id);
    if (!mesh || this.hidden.has(id)) return false;
    return id === 'restore' ? mesh.visible : mesh.visible && !this.collapsedValue;
  }

  /** Whether the controls are put away, leaving only the small arrow to bring them back. */
  get collapsed(): boolean {
    return this.collapsedValue;
  }

  /** Puts the controls away, sliding them off to the right, or brings them back; the small arrow drops in while they're away. */
  setCollapsed(collapsed: boolean): void {
    this.collapsedValue = collapsed;
    const restore = this.buttons.get('restore');
    if (restore) restore.visible = collapsed;
    if (collapsed) this.controlGroup.visible = true;
    // A button hidden mid-press mustn't stay pressed.
    this.pressed.clear();
    for (const id of this.buttons.keys()) this.refreshButton(id);
  }

  /** Shows or leaves out a button for now, closing up the column round it. */
  setShown(id: HudButtonId, shown: boolean): void {
    if (shown === !this.hidden.has(id)) return;
    if (shown) this.hidden.delete(id);
    else this.hidden.add(id);
    const mesh = this.buttons.get(id);
    if (mesh) mesh.visible = shown;
    this.applyLayout(this.layoutFor(this.hidden));
  }

  isEnabled(id: HudControlId): boolean {
    return !this.disabled.has(id);
  }

  setEnabled(id: HudControlId, enabled: boolean): void {
    if (enabled === this.isEnabled(id)) return;
    if (enabled) this.disabled.delete(id);
    else this.disabled.add(id);
    this.refreshButton(id);
  }

  setHoveredButton(id: HudControlId | null): void {
    if (id === this.hovered) return;
    const previous = this.hovered;
    this.hovered = id;
    if (previous) this.refreshButton(previous);
    if (id) this.refreshButton(id);
  }

  setPressed(id: HudControlId, pressed: boolean): void {
    if (pressed) this.pressed.add(id);
    else this.pressed.delete(id);
    this.refreshButton(id);
  }

  private refreshButton(id: HudControlId): void {
    const mesh = this.buttons.get(id);
    if (!mesh) return;
    const material = mesh.material as THREE.MeshBasicMaterial;
    if (this.disabled.has(id)) {
      material.opacity = 0.28 * (this.transparencyValue / 100);
      material.color.setHex(0xffffff);
      return;
    }
    material.opacity = (this.hovered === id || this.pressed.has(id) ? 1 : NORMAL_OPACITY) * (this.transparencyValue / 100);
    material.color.setHex(this.pressed.has(id) ? 0xffd166 : 0xffffff);
  }

  private render(text: string): void {
    const { ctx } = this;
    ctx.clearRect(0, 0, HUD_PX_W, HUD_PX_H);
    this.panel.visible = !!text;
    if (text) {
      ctx.font = '36px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let shown = text;
      while (ctx.measureText(shown).width > HUD_PX_W - 60 && shown.length > 4) shown = `${shown.slice(0, -2).trimEnd()}…`;
      const width = Math.min(HUD_PX_W, ctx.measureText(shown).width + 56);
      ctx.fillStyle = 'rgba(5, 7, 15, 0.78)';
      ctx.fillRect((HUD_PX_W - width) / 2, 8, width, HUD_PX_H - 16);
      ctx.fillStyle = '#eef2ff';
      ctx.fillText(shown, HUD_PX_W / 2, HUD_PX_H / 2 + 2);
    }
    this.texture.needsUpdate = true;
  }

  /** Sets what's being aimed at. A transient message takes priority until it expires. */
  setStatus(text: string): void {
    this.text = text;
  }

  /** Shows a message for a while, such as a loading state or error. */
  flash(text: string, durationMs = 4000): void {
    this.transient = text;
    this.transientUntil = performance.now() + durationMs;
  }

  get currentMessage(): string {
    return this.shown;
  }

  /** Moves the controls along their slide, eased, and the arrow that brings them back with them. */
  private slideControls(seconds: number): void {
    const target = this.collapsedValue ? 1 : 0;
    if (this.slide === target && this.controlGroup.visible === !this.collapsedValue) return;
    this.slide = target > this.slide ? Math.min(target, this.slide + seconds / SLIDE_S) : Math.max(target, this.slide - seconds / SLIDE_S);
    const eased = this.slide * this.slide * (3 - 2 * this.slide);
    const layout = this.lastLayout;
    if (!layout) return;
    // Far enough right to clear the view: from the column's left edge past the right-hand side.
    const away = layout.compass.radius * 2 + (layout.compass.x - layout.compass.radius > 0 ? layout.compass.radius : 0) + 0.05;
    this.controlGroup.position.x = eased * away;
    this.controlGroup.visible = this.slide < 1;
    const restore = this.buttons.get('restore');
    if (restore) {
      const place = layout.buttons.restore;
      restore.position.y = place.y + (1 - eased) * place.size * 1.6;
      (restore.material as THREE.MeshBasicMaterial).opacity = NORMAL_OPACITY * eased;
    }
  }

  setFade(opacity: number): void {
    this.veilMaterial.opacity = opacity;
    this.veil.visible = opacity > 0;
  }

  update(now: number): void {
    const step = this.lastUpdate === null ? 0 : Math.min(0.1, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    this.slideControls(step);
    const wanted = now < this.transientUntil ? this.transient : this.text;
    if (wanted !== this.shown) {
      this.shown = wanted;
      this.render(wanted);
    }
  }
}
