// Types for the plain-JS framework file served at /framework/core.js (loaded at runtime, never bundled).
type Topic = 'state' | 'library' | 'live' | 'lights' | 'page' | 'conn';
export const app: {
S: any; L: any; LV: any; lights: any; page: string | null;
send(msg: { type: string; [k: string]: unknown }): void;
subscribe(topic: Topic, fn: (...a: any[]) => void): void;
setPage(id: string): void;
song(id: string): any;
playlist(): any;
};
export function pickFiles(kind: 'audio' | 'media' | 'songs'): Promise<string[]>;
export function toast(text: string, kind?: string): void;
export function ask(o: { title: string; message?: string; value?: string; placeholder?: string; ok?: string; danger?: boolean; input?: boolean }): Promise<string | true | null>;
