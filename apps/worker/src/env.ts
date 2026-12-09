// Minimal zero-dependency Cloudflare Workers runtime bindings (keeps node_modules tiny).

export interface KVNamespacePutOptions {
  expiration?: number;
  expirationTtl?: number;
  metadata?: unknown;
}

export interface KVNamespace {
  get(key: string, type?: 'text'): Promise<string | null>;
  get<T = unknown>(key: string, type: 'json'): Promise<T | null>;
  put(key: string, value: string, options?: KVNamespacePutOptions): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface ScheduledController {
  cron: string;
  scheduledTime: number;
  noRetry(): void;
}

export interface Env {
  SHUTTERPULSE_KV: KVNamespace;
  ASSETS?: Fetcher;
  CANARY_INGEST_SECRET?: string;
  SHUTTERPULSE_VERSION?: string;
  GH_CANARY_DISPATCH_TOKEN?: string;
  GH_CANARY_REPO?: string;
}
