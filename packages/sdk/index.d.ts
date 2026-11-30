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
export interface CatalogCategory {id:string; name:string; endpoints:number}
export interface CatalogOperation {operationId:string; productId:string; name:string; description:string; path:string; method:'GET'|'POST'; versionedPath:string; scope:string; credits:number; availability:'configured'; health:'unknown'; schemaStatus:'specific'|'generic'; parameters:unknown[]; responseTypes:string[]; requestBody:unknown; responseExample:unknown}
export interface CatalogProduct {id:string; name:string; description:string; icon:string; operations:string[]; endpoints:number; credits:{min:number;max:number}}
export interface Catalog {name:string; version:string; endpoints:number; products:CatalogProduct[]; categories:{id:string;name:string;items:CatalogOperation[]}[]}
export interface PlatformStatus {status:string;totalrequest:string;totalfitur:string;runtime:string;domain:string;baseUrl:string;load:Record<string,unknown>|null;resources:Record<string,unknown>}
export interface RequestHistory {coverage:'admitted-reservations';windowDays:30;items:{requestId:string|null;method:string|null;endpoint:string;projectId:string|null;state:'reserved'|'charged'|'released';status:number|null;durationMs:number|null;creditsUsed:number;creditsReserved:number;createdAt:string;settledAt:string|null}[]}
export interface FileOptions {filename?:string;signal?:AbortSignal}
export interface AIModel {id:string;capability:'chat'|'embeddings'|'transcribe'}
export interface AIText {model:string;text:string}
export interface LanguageDetection {language:string;confidence:number}
export interface SourceResult {source:string;url:string;attribution:string;data:Record<string,unknown>}
export type CodecMode = 'encode'|'decode';
export type HashAlgorithm = 'md5'|'sha1'|'sha224'|'sha256'|'sha384'|'sha512';
export type Voice = 'es'|'en-us'|'pt-br';
export type OcrLanguage = 'eng'|'spa'|'eng+spa';
export interface TextStatistics {characters:number;bytes:number;words:number;lines:number}
export interface ParsedUrl {protocol:string;host:string;port:string|null;path:string;query:[string,string][];fragment:string}
export interface ColorContrast {foreground:string;background:string;ratio:number;aaNormal:boolean;aaLarge:boolean;aaaNormal:boolean}
export interface HtmlInput {html:string;baseUrl?:string}
export interface FeedInput {xml:string;baseUrl?:string}
export interface HtmlMetadata {title:string|null;description:string|null;language:string|null;canonical:string|null;image:string|null;siteName:string|null;feed:string|null}
export interface HtmlLinks {items:{url:string;text:string|null}[]}
export interface HtmlTables {tables:{rows:(string|null)[][]}[]}
export interface ParsedFeed {format:'rss'|'atom';title:string|null;items:{title:string|null;url:string|null;published:string|null;id:string|null}[]}
export interface ImageConversionOptions {format?:'png'|'jpg';width?:number;height?:number}
export interface AudioConversionOptions {format?:'mp3'|'wav';start?:number;duration?:number}
export interface ImageTransformOptions {format?:'png'|'jpeg'|'webp'|'avif';width?:number;height?:number;fit?:'inside'|'cover'|'contain'|'fill';rotate?:0|90|180|270;quality?:number;grayscale?:0|1}
export interface ImageInfo {format:string;width:number;height:number;channels:number;hasAlpha:boolean;orientation:number|null;bytes:number}
export interface AudioMetadata {title:string|null;artist:string|null;artists:(string|null)[];album:string|null;albumArtist:string|null;year:number|null;genres:(string|null)[];track:{number:number|null;total:number|null};duration:number|null;bitrate:number|null;sampleRate:number|null;channels:number|null;codec:string|null;container:string|null}
export interface AudioFingerprint {algorithm:'chromaprint';duration:number;fingerprint:string}
export interface PdfInfo {pages:number;version:string|null;encrypted:boolean;pageSize:string|null;bytes:number}
export interface GraphicDimensions {width?:number;height?:number}
export interface TextCardInput extends GraphicDimensions {text:string;background?:string;foreground?:string}
export interface GradientInput extends GraphicDimensions {from?:string;to?:string;direction?:'horizontal'|'vertical'|'diagonal'}
export interface PaletteInput extends GraphicDimensions {colors:string[]}
export interface SpeechInput {text:string;voice?:Voice;speed?:number;pitch?:number}
export class MelodiaClient {
  constructor(options: { apiKey: string; baseUrl?: string; timeoutMs?: number; fetch?: typeof fetch });
  request<T = unknown>(path: string, options?: RequestOptions): Promise<ApiResponse<T>>;
  get<T = unknown>(path: string, query?: RequestOptions['query'], options?: RequestOptions): Promise<T>;
  post<T = unknown>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
  catalog(options?: RequestOptions & {category?:string}): Promise<Catalog>;
  categories(options?: RequestOptions): Promise<CatalogCategory[]>;
  status(options?: RequestOptions): Promise<PlatformStatus>;
  requestHistory(options?: {projectId?:string;limit?:number;signal?:AbortSignal}): Promise<RequestHistory>;
  models(options?: RequestOptions): Promise<AIModel[]>;
  chat(body:{model?:string;messages:{role:'system'|'user'|'assistant';content:string}[];maxTokens?:number}, options?: RequestOptions): Promise<AIText>;
  embeddings(body:{model?:string;text:string}, options?: RequestOptions): Promise<{model:string;dimensions:number;embedding:number[]}>;
  translate(body:{text:string;source?:string;target:string}, options?: RequestOptions): Promise<{provider:'libretranslate';text:string;detectedLanguage:LanguageDetection|null}>;
  detectLanguage(text:string, options?: RequestOptions): Promise<{provider:'libretranslate';languages:LanguageDetection[]}>;
  languages(options?: RequestOptions): Promise<{provider:'libretranslate';items:{code:string;name:string;targets:string[]}[]}>;
  scrapeSource(id:string, options?: RequestOptions): Promise<SourceResult>;
  transcribe(file:Blob, options?:FileOptions & {model?:string;language?:string}): Promise<AIText>;
  removeBackground(file:Blob, options?:FileOptions): Promise<ArrayBuffer>;
  officePdf(file:Blob, options?:FileOptions): Promise<ArrayBuffer>;
  compressPdf(file:Blob, options?:FileOptions & {level?:1|2|3}): Promise<ArrayBuffer>;
  extractPdfText(file:Blob, options?:FileOptions): Promise<{text:string}>;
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
  uuid(options?: RequestOptions): Promise<string>;
  base64(text: string, options?: RequestOptions & {mode?:CodecMode}): Promise<string>;
  hash(text: string, options?: RequestOptions & {algo?:HashAlgorithm}): Promise<{algorithm:HashAlgorithm;hash:string}>;
  slugify(text: string, options?: RequestOptions): Promise<{input:string;slug:string}>;
  urlCodec(text: string, options?: RequestOptions & {mode?:CodecMode}): Promise<{mode:CodecMode;input:string;output:string}>;
  textStats(text: string, options?: RequestOptions): Promise<TextStatistics>;
  formatJson(text: string, options?: RequestOptions): Promise<{text:string}>;
  parseUrl(url: string, options?: RequestOptions): Promise<ParsedUrl>;
  randomToken(options?: RequestOptions): Promise<{token:string;bits:256}>;
  colorContrast(foreground: string, background: string, options?: RequestOptions): Promise<ColorContrast>;
  qrCode(text: string, options?: RequestOptions): Promise<ArrayBuffer>;
  htmlMetadata(body: HtmlInput, options?: RequestOptions): Promise<HtmlMetadata>;
  htmlLinks(body: HtmlInput, options?: RequestOptions): Promise<HtmlLinks>;
  htmlTables(body: HtmlInput, options?: RequestOptions): Promise<HtmlTables>;
  parseFeed(body: FeedInput, options?: RequestOptions): Promise<ParsedFeed>;
  convertImage(file: Blob, options?: FileOptions & ImageConversionOptions): Promise<ArrayBuffer>;
  convertAudio(file: Blob, options?: FileOptions & AudioConversionOptions): Promise<ArrayBuffer>;
  videoThumbnail(file: Blob, options?: FileOptions & ImageConversionOptions & {at?:number}): Promise<ArrayBuffer>;
  imageInfo(file: Blob, options?: FileOptions): Promise<ImageInfo>;
  transformImage(file: Blob, options?: FileOptions & ImageTransformOptions): Promise<ArrayBuffer>;
  audioMetadata(file: Blob, options?: FileOptions): Promise<AudioMetadata>;
  audioCover(file: Blob, options?: FileOptions): Promise<ArrayBuffer>;
  audioFingerprint(file: Blob, options?: FileOptions): Promise<AudioFingerprint>;
  pdfInfo(file: Blob, options?: FileOptions): Promise<PdfInfo>;
  pdfText(file: Blob, options?: FileOptions & {pages?:number}): Promise<{text:string;maxPages:number}>;
  ocr(file: Blob, options?: FileOptions & {lang?:OcrLanguage}): Promise<{text:string;language:OcrLanguage}>;
  textCard(body: TextCardInput, options?: RequestOptions): Promise<ArrayBuffer>;
  gradient(body: GradientInput, options?: RequestOptions): Promise<ArrayBuffer>;
  colorPalette(body: PaletteInput, options?: RequestOptions): Promise<ArrayBuffer>;
  textToSpeech(body: SpeechInput, options?: RequestOptions): Promise<ArrayBuffer>;
  voices(options?: RequestOptions): Promise<{engine:'espeak-ng';voices:Voice[]}>;
  brat(text:string, options?:RequestOptions): Promise<ArrayBuffer>;
  sticker(file:Blob, options?:FileOptions & {fit?:'contain'|'cover'}): Promise<ArrayBuffer>;
  animatedBrat(text:string, options?:RequestOptions): Promise<ArrayBuffer>;
  animatedSticker(file:Blob, options?:FileOptions & {fit?:'contain'|'cover'}): Promise<ArrayBuffer>;
  searchYouTube(q: string, options?: RequestOptions): Promise<Array<Record<string, unknown>>>;
  searchAnime(query: string, options?: RequestOptions): Promise<Array<Record<string, unknown>>>;
  searchManga(q: string, options?: RequestOptions): Promise<Array<Record<string, unknown>>>;
  animeReaction(type: string, options?: RequestOptions): Promise<Array<{ id: string; title: string; mp4: string | null; gif: string }>>;
  animeWaifu(options?: RequestOptions): Promise<{ image: string }>;
  searchGifs(q: string, options?: RequestOptions): Promise<Array<{ id: string; title: string; mp4: string | null; gif: string }>>;
  searchBooru(q: string, options?: RequestOptions & { adult?: boolean }): Promise<Array<{ id: string; url: string; type: 'image' | 'gif' | 'video' }>>;
  searchPokemon(q: string, options?: RequestOptions): Promise<Record<string, unknown>>;
  searchItunesSongs(q: string, options?: SearchOptions & { country?: string }): Promise<Record<string, unknown>>;
  searchItunesAlbums(q: string, options?: SearchOptions & { country?: string }): Promise<Record<string, unknown>>;
  searchItunesArtists(q: string, options?: SearchOptions & { country?: string }): Promise<Record<string, unknown>>;
  lookupItunes(id: number | string, options?: RequestOptions & { country?: string }): Promise<Record<string, unknown>>;
  searchLyrics(q: string, options?: SearchOptions): Promise<Record<string, unknown>>;
  getLyrics(id: number | string, options?: RequestOptions): Promise<Record<string, unknown>>;
  createJob(kind: 'ocr' | 'screenshot' | 'tts' | 'youtube-audio', input: Record<string, string>, options?: RequestOptions): Promise<Job>;
  waitForJob(id: string, options?: { signal?: AbortSignal; intervalMs?: number; timeoutMs?: number }): Promise<Job>;
  download(signedUrl: string, options?: { signal?: AbortSignal }): Promise<Response>;
}
