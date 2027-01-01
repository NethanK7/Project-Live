// Where a fixture's light goes, worked out the same way for the 3D view and the 2D plan, so both show
// exactly what the DMX asks for: the fixture's own turn ("rot"), the head's resting pitch for its model,
// and for moving heads pan over 540° and tilt over 270° (0.5 = straight down), with zoom widening the cone.
import * as THREE from 'three';

export const PAN_DEG = 540, TILT_DEG = 270;
const DEG = Math.PI / 180;

/** How far a fixed (non-moving) head is pitched by default: 0 hangs straight down. */
export function headPitch(model: string, f: { y: number; rot: number[] | null }): number {
  if (model === 'strobe') return 0.9;
  if (model === 'cyc') return Math.PI * 0.86;                  // a cyc flood on the floor, washing up the wall
  if (f.rot) return 0;                                         // turned by hand: the turn says it all
  return ({ blinder: 1.1, matrix: 1.15, laser: 1.35 } as Record<string, number>)[model]
    ?? (model === 'fresnel' ? (f.y > 0.5 ? 0.45 : -0.45) : model === 'profile' || model === 'follow' ? (f.y > 0.5 ? 0.55 : -0.55) : model === 'par' ? (f.y > 0.5 ? 0.3 : -0.3) : 0);
}

/** The head's rotation: pan and tilt for a moving head, else its resting pitch. */
export function headEuler(mover: boolean, model: string, f: { y: number; rot: number[] | null }, pan: number, tilt: number, e = new THREE.Euler()) {
  return mover ? e.set(-(tilt - 0.5) * TILT_DEG * DEG, (pan - 0.5) * PAN_DEG * DEG, 0, 'YXZ') : e.set(headPitch(model, f), 0, 0, 'YXZ');
}

/** The beam in world space: its direction (unit), and the cone's half-angle given the model's angle and zoom. */
export function beamDir(rot: number[] | null, mover: boolean, model: string, f: { y: number; rot: number[] | null }, pan: number, tilt: number) {
  const q = new THREE.Quaternion().setFromEuler(headEuler(mover, model, f, pan, tilt));
  if (rot) q.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * DEG, rot[1] * DEG, 0, 'YXZ')));
  return new THREE.Vector3(0, -1, 0).applyQuaternion(q);
}
export const coneAngle = (angle: number, mover: boolean, zoom: number) => mover ? Math.atan(Math.tan(angle) * (0.45 + 1.1 * zoom)) : angle;
