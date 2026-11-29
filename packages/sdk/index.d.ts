export interface ApiResponse<T> { success: true; data: T; meta: { requestId: string; creditsUsed: number } }
export interface Job { id: string; kind: string; state: 'queued' | 'active' | 'completed' | 'failed' | 'canceled'; result?: unknown; fileUrl?: string; error?: string }
export class MelodiaError extends Error { status?: number; code?: string; requestId?: string; reason?: string; hint?: string; retryable?: boolean; param?: string; retryAfterSeconds?: number }
export interface RequestOptions { method?: string; query?: Record<string, string | number | boolean | undefined>; body?: unknown; signal?: AbortSignal; idempotencyKey?: string }
export type MusicKind = 'track' | 'artist' | 'album';
export type WikiKind = 'anime' | 'manga' | 'film' | 'series' | 'book';
export type LocalKind = MusicKind | WikiKind;
export interface MusicRecord<K extends MusicKind = MusicKind> { id: string; kind: K; title: string; artists: string[]; durationMs: number | null; firstReleaseDate: string | null; isrcs: string[]; source: 'MusicBrainz'; license: 'CC0-1.0'; url: string }
export interface WikiRecord<K extends WikiKind = WikiKind> { id: string; kind: K; title: string; labels: Record<string,string>; aliases: string[]; source: 'Wikidata'; license: 'CC0-1.0'; url: string }
export interface GeoRecord { id: string; title: string; aliases: string[]; source: 'GeoNames'; license: 'CC-BY-4.0'; attribution: string; url: string }
export interface City extends GeoRecord { kind: 'city'; country: string; adminCode: string | null; latitude: number; longitude: number; population: number | null; timezone: string | null; modified: string | null }
export interface Country extends GeoRecord { kind: 'country'; iso3: string | null; capital: string | null; continent: string | null; currency: string | null; currencyName: string | null; languages: string[] }
export interface OfflineAnime { id: string; kind: 'anime-index'; title: string; aliases: string[]; externalIds: Partial<Record<'anilist'|'mal'|'anidb'|'kitsu',string>>; type: string | null; status: string | null; episodes: number | null; season: string | null; year: number | null; source: 'Anime Offline Database (cedya77 / manami-project)'; license: 'ODbL-1.0 + DbCL-1.0'; attribution: string }
export interface WikidataHit { id: string; label: string | null; description: string | null; url: string }
export interface WikidataEntity extends WikidataHit { aliases: (string | null)[]; properties: Record<string,string[]> }
export interface ScientificWork { doi: string | null; title: string | null; type: string | null; publisher: string | null; journal: string | null; year: number | null; authors: {name: string | null}[]; citations: number | null; url: string | null }
export interface RadioStation { id: string | null; name: string | null; country: string | null; language: string | null; tags: string | null; codec: string | null; bitrate: number | null; homepage: string | null; directoryUrl: string }
export interface LocalSearch<T> { provider: 'local-catalog'; items: T[] }
export interface LocalDetail<T> { provider: 'local-catalog'; item: T }
export interface LicensedSearch<T> { provider: string; license: string; items: T[] }
export interface LicensedDetail<T> { provider: string; license: string; item: T }
export type AnimeSearch = LocalSearch<OfflineAnime> & { license: 'ODbL-1.0 + DbCL-1.0'; attribution: string; derivedDatabase: string };
export type AnimeDetail = LocalDetail<OfflineAnime> & { license: 'ODbL-1.0 + DbCL-1.0'; attribution: string; derivedDatabase: string };
export interface SearchOptions { signal?: AbortSignal; limit?: number; lang?: 'es'|'en'|'pt' }
export class MelodiaClient {
  constructor(options: { apiKey: string; baseUrl?: string; timeoutMs?: number; fetch?: typeof fetch });
  request<T = unknown>(path: string, options?: RequestOptions): Promise<ApiResponse<T>>;
  get<T = unknown>(path: string, query?: RequestOptions['query'], options?: RequestOptions): Promise<T>;
  post<T = unknown>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
  catalog(options?: RequestOptions): Promise<unknown>;
  searchTracks(q: string, options?: SearchOptions): Promise<LocalSearch<MusicRecord<"track">>>;
  searchArtists(q: string, options?: SearchOptions): Promise<LocalSearch<MusicRecord<"artist">>>;
  searchAlbums(q: string, options?: SearchOptions): Promise<LocalSearch<MusicRecord<"album">>>;
  searchLocalAnime(q: string, options?: SearchOptions): Promise<LocalSearch<WikiRecord<"anime">>>;
  searchLocalManga(q: string, options?: SearchOptions): Promise<LocalSearch<WikiRecord<"manga">>>;
  searchFilms(q: string, options?: SearchOptions): Promise<LocalSearch<WikiRecord<"film">>>;
  searchSeries(q: string, options?: SearchOptions): Promise<LocalSearch<WikiRecord<"series">>>;
  searchBooks(q: string, options?: SearchOptions): Promise<LocalSearch<WikiRecord<"book">>>;
  getLocalEntity(kind: LocalKind, id: string, options?: SearchOptions): Promise<LocalDetail<MusicRecord | WikiRecord>>;
  searchCities(q: string, options?: SearchOptions): Promise<LocalSearch<City>>;
  getCity(id: string, options?: SearchOptions): Promise<LocalDetail<City>>;
  searchCountries(q: string, options?: SearchOptions): Promise<LocalSearch<Country>>;
  getCountry(id: string, options?: SearchOptions): Promise<LocalDetail<Country>>;
  searchOfflineAnime(q: string, options?: SearchOptions): Promise<AnimeSearch>;
  getOfflineAnime(id: string, options?: SearchOptions): Promise<AnimeDetail>;
  searchWikidata(q: string, options?: SearchOptions): Promise<LicensedSearch<WikidataHit>>;
  getWikidata(id: string, options?: SearchOptions): Promise<LicensedDetail<WikidataEntity>>;
  searchScientificWorks(q: string, options?: SearchOptions): Promise<LicensedSearch<ScientificWork>>;
  getDOI(id: string, options?: SearchOptions): Promise<LicensedDetail<ScientificWork>>;
  searchRadioStations(q: string, options?: SearchOptions): Promise<LicensedSearch<RadioStation>>;
  searchRadioCountry(country: string, options?: SearchOptions): Promise<LicensedSearch<RadioStation>>;
  getRadioStation(id: string, options?: SearchOptions): Promise<LicensedDetail<RadioStation>>;
  createJob(kind: 'ocr' | 'screenshot' | 'tts' | 'youtube-audio', input: Record<string, string>, options?: RequestOptions): Promise<Job>;
  waitForJob(id: string, options?: { signal?: AbortSignal; intervalMs?: number; timeoutMs?: number }): Promise<Job>;
  download(signedUrl: string, options?: { signal?: AbortSignal }): Promise<Response>;
}
