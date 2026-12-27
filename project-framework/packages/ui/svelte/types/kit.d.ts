// Types for the plain-JS framework file served at /framework/kit.js (loaded at runtime, never bundled).
export function patch(el: Element, html: string): void;
export function mmss(t: number): string;
export const prefs: { get<T>(k: string, d: T): T; set(k: string, v: unknown): void };
