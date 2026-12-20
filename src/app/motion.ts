/** Turns held keys and HUD buttons into movement. Pure, so it's easily tested. */
import type { HudControlId } from './hud';

export interface Motion {
  /** +1 walks forward, -1 back. */
  forward: number;
  /** +1 steps right, -1 left. */
  strafe: number;
  /** +1 turns left, -1 right. */
  yaw: number;
  /** +1 looks up, -1 down. */
  pitch: number;
}

const clampUnit = (n: number) => Math.max(-1, Math.min(1, n));

/**
 * WASD moves and turns; the arrow keys do the same, with Shift changing the arrows to sideways
 * steps and looking up or down.
 */
export function readMotion(keys: ReadonlySet<string>, held: ReadonlySet<HudControlId>): Motion {
  const has = (code: string) => (keys.has(code) ? 1 : 0);
  const on = (id: HudControlId) => (held.has(id) ? 1 : 0);
  const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const sideways = clampUnit(has('ArrowRight') - has('ArrowLeft'));
  const upDown = has('ArrowUp') - has('ArrowDown');
  const forward = clampUnit((shift ? 0 : upDown) + has('KeyW') - has('KeyS') + on('forward') - on('backward'));
  return {
    forward,
    strafe: clampUnit((shift ? sideways : 0) + on('strafeRight') - on('strafeLeft')),
    yaw: clampUnit((shift ? 0 : -sideways) + has('KeyA') - has('KeyD') + on('turnLeft') - on('turnRight')),
    pitch: clampUnit((shift ? upDown : 0) + on('lookUp') - on('lookDown')),
  };
}
