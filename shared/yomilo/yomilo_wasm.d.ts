/* tslint:disable */
/* eslint-disable */

export function checkCanonical(source: string): string;

export function defaultPreparationInputs(): string;

export function formatSource(source: string): string;

export function interpretTweetResult(id: string, json: string): string;

export function interpretUrlCardPage(html: string): string;

export function prepareSegment(segment_json: string, inputs_json: string): string;

export function requiredInputs(segment_json: string): string;

export function segment(source: string, cursor_json: string, input: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly checkCanonical: (a: number, b: number) => [number, number, number, number];
    readonly defaultPreparationInputs: () => [number, number, number, number];
    readonly formatSource: (a: number, b: number) => [number, number, number, number];
    readonly interpretTweetResult: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly interpretUrlCardPage: (a: number, b: number) => [number, number, number, number];
    readonly prepareSegment: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly requiredInputs: (a: number, b: number) => [number, number, number, number];
    readonly segment: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
