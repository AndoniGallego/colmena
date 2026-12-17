/// <reference types="vite/client" />
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, unknown>
  export default component
}

declare module 'node:fs' {
  export function readFileSync(path: string, enc: 'utf8'): string
  export function writeFileSync(path: string, data: string): void
  export function readdirSync(path: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[]
  export function existsSync(path: string): boolean
  export function mkdirSync(path: string, o?: { recursive?: boolean }): void
  export function mkdtempSync(prefix: string): string
  export function cpSync(src: string, dest: string): void
  export function rmSync(path: string, o?: { recursive?: boolean; force?: boolean }): void
}

declare module 'node:os' {
  export function tmpdir(): string
}

declare module 'node:child_process' {
  export function spawnSync(cmd: string, args: string[], o?: { encoding: 'utf8' }): { status: number | null; stdout: string; stderr: string }
}

declare module 'node:path' {
  export function join(...parts: string[]): string
  export function resolve(...parts: string[]): string
}

declare const __APP_BUILD__: string

interface ImportMetaEnv {
  readonly VITE_DEMO?: string
  readonly VITE_BASE?: string
}
