export interface ApiResponse<T> { success: true; data: T; meta: { requestId: string; creditsUsed: number } }
export interface Job { id: string; kind: string; state: 'queued' | 'active' | 'completed' | 'failed' | 'canceled'; result?: unknown; fileUrl?: string; error?: string }
export class MelodiaError extends Error { status?: number; code?: string; requestId?: string; reason?: string; hint?: string; retryable?: boolean; param?: string; retryAfterSeconds?: number }
export interface RequestOptions { method?: string; query?: Record<string, string | number | boolean | undefined>; body?: unknown; signal?: AbortSignal; idempotencyKey?: string }
export class MelodiaClient {
  constructor(options: { apiKey: string; baseUrl?: string; timeoutMs?: number; fetch?: typeof fetch });
  request<T = unknown>(path: string, options?: RequestOptions): Promise<ApiResponse<T>>;
  get<T = unknown>(path: string, query?: RequestOptions['query'], options?: RequestOptions): Promise<T>;
  post<T = unknown>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
  catalog(options?: RequestOptions): Promise<unknown>;
  createJob(kind: 'ocr' | 'screenshot' | 'tts' | 'youtube-audio', input: Record<string, string>, options?: RequestOptions): Promise<Job>;
  waitForJob(id: string, options?: { signal?: AbortSignal; intervalMs?: number; timeoutMs?: number }): Promise<Job>;
  download(signedUrl: string, options?: { signal?: AbortSignal }): Promise<Response>;
}
