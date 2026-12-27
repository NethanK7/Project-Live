// Pointer dragging with capture, as a Svelte attachment: onMove gets the distance from the press.
//   <div {@attach drag({ onStart, onMove: (dx, dy, e) => ..., onEnd })}>
export type DragOpts = {
  onStart?: (e: PointerEvent) => boolean | void;     // return false to ignore this press
  onMove: (dx: number, dy: number, e: PointerEvent) => void;
  onEnd?: (moved: boolean, e: PointerEvent) => void;
};
export const drag = (o: DragOpts) => (el: HTMLElement | SVGElement) => {
  let x0 = 0, y0 = 0, moved = false, id: number | null = null;
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || o.onStart?.(e) === false) return;
    e.preventDefault();
    x0 = e.clientX; y0 = e.clientY; moved = false; id = e.pointerId;
    el.setPointerCapture(id);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 2) moved = true;
    o.onMove(e.clientX - x0, e.clientY - y0, e);
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = null;
    o.onEnd?.(moved, e);
  };
  const on = el.addEventListener.bind(el) as (t: string, f: (e: PointerEvent) => void) => void;
  const off = el.removeEventListener.bind(el) as (t: string, f: (e: PointerEvent) => void) => void;
  on('pointerdown', down); on('pointermove', move); on('pointerup', up); on('pointercancel', up);
  return () => { off('pointerdown', down); off('pointermove', move); off('pointerup', up); off('pointercancel', up); };
};
