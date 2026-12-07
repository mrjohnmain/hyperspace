/** Pure VR input logic: thumbstick handling, independent of any headset. */

const DEADZONE = 0.2;
const TURN_THRESHOLD = 0.7;
const TURN_RELEASE = 0.3;
export const SNAP_ANGLE = Math.PI / 6;

/** Removes stick drift, rescaling so that movement still starts smoothly from zero. */
export function applyDeadzone(value: number, deadzone = DEADZONE): number {
  const magnitude = Math.abs(value);
  if (magnitude < deadzone) return 0;
  return (Math.sign(value) * (magnitude - deadzone)) / (1 - deadzone);
}

/** The thumbstick axes on a gamepad. xr-standard puts them at 2,3; some devices use 0,1. */
export function thumbstick(axes: readonly number[]): { x: number; y: number } {
  if (axes.length >= 4) return { x: axes[2], y: axes[3] };
  if (axes.length >= 2) return { x: axes[0], y: axes[1] };
  return { x: 0, y: 0 };
}

/**
 * Snap turning, which is more comfortable than smooth rotation. One flick gives one turn;
 * the stick must return toward centre before the next.
 */
export class SnapTurn {
  private armed = true;

  /** Returns the yaw change for this frame. Stick right turns clockwise, i.e. negative yaw. */
  update(x: number): number {
    if (Math.abs(x) < TURN_RELEASE) this.armed = true;
    if (this.armed && Math.abs(x) > TURN_THRESHOLD) {
      this.armed = false;
      return -Math.sign(x) * SNAP_ANGLE;
    }
    return 0;
  }
}

/** World-space movement for a stick reading and head yaw. Stick forward is y < 0. */
export function stickToMovement(x: number, y: number, headYaw: number, speed: number, dt: number): { dx: number; dz: number } {
  const sx = applyDeadzone(x);
  const sy = applyDeadzone(y);
  const cos = Math.cos(headYaw);
  const sin = Math.sin(headYaw);
  return {
    dx: (sx * cos + sy * sin) * speed * dt,
    dz: (-sx * sin + sy * cos) * speed * dt,
  };
}

/** Detects a button's press edge across frames. */
export class ButtonEdge {
  private down = false;

  update(pressed: boolean): boolean {
    const edge = pressed && !this.down;
    this.down = pressed;
    return edge;
  }
}
