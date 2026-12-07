/** Turns held keys and HUD buttons into movement. Pure, so it's easily tested. */
import type { HudButtonId } from './hud';

export interface Motion {
  /** +1 walks forward, -1 back. */
  forward: number;
  /** +1 steps right, -1 left. */
  strafe: number;
  /** +1 turns left, -1 right. */
  yaw: number;
  /** +1 looks up, -1 down. */
  pitch: number;
  run: boolean;
}

const clampUnit = (n: number) => Math.max(-1, Math.min(1, n));

/**
 * Left and right (arrows or A/D) turn, or step sideways with Shift. Up and down arrows walk, or
 * look up and down with Shift. W and S always walk, and run with Shift.
 */
export function readMotion(keys: ReadonlySet<string>, held: ReadonlySet<HudButtonId>): Motion {
  const has = (code: string) => (keys.has(code) ? 1 : 0);
  const on = (id: HudButtonId) => (held.has(id) ? 1 : 0);
  const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const sideways = clampUnit(has('ArrowRight') + has('KeyD') - has('ArrowLeft') - has('KeyA'));
  const upDown = has('ArrowUp') - has('ArrowDown');
  const forward = clampUnit(has('KeyW') - has('KeyS') + (shift ? 0 : upDown) + on('forward') - on('backward'));
  return {
    forward,
    strafe: clampUnit((shift ? sideways : 0) + on('strafeRight') - on('strafeLeft')),
    yaw: clampUnit((shift ? 0 : -sideways) + on('turnLeft') - on('turnRight')),
    pitch: clampUnit((shift ? upDown : 0) + on('lookUp') - on('lookDown')),
    // Shift means something else for the other keys, so stepping sideways stays at a walk.
    run: shift && forward !== 0,
  };
}
