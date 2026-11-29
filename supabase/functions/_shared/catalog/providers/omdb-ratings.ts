import { z } from 'zod';
import type { CanonicalMediaDetail, SourceRating } from '../types.ts';
import { SingleFlightGroup } from '../single-flight.ts';
import type { FetchLike } from './tmdb.ts';
import type { PostgresCatalogCache } from '../persistent-cache.ts';

const CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;
const TIMEOUT_MS = 3500;
const OMDB_BASE_URL = 'https://www.omdbapi.com/';
const OMDB_ATTRIBUTION =
  'IMDb ratings supplied by OMDb API (https://www.omdbapi.com/), CC BY-NC 4.0.';
const imdbIdSchema = z.string().regex(/^tt\d{7,12}$/);
const positiveNumberString = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.number().int().positive().safe());
const seasonSchema = z.object({
  Response: z.literal('True'),
  Season: positiveNumberString,
  Episodes: z.array(
    z.object({
      Episode: positiveNumberString,
      imdbID: imdbIdSchema,
      imdbRating: z.union([z.literal('N/A'), z.string().regex(/^\d+(?:\.\d+)?$/)]),
      imdbVotes: z.string().optional(),
    }),
  ),
});

interface SeasonRatings {
  readonly ratings: ReadonlyMap<number, SourceRating | null>;
  readonly fetchedAt: string;
  readonly expiresAt: number;
}

export class OmdbEpisodeRatings {
  private readonly apiKey: string;
  private readonly fetchFn: FetchLike;
  private readonly now: () => number;
  private readonly cache = new Map<string, SeasonRatings>();
  private readonly requests = new SingleFlightGroup<SeasonRatings | null>();
  private blockedUntil = 0;
  private readonly persistentCache: PostgresCatalogCache | undefined;

  constructor(config: {
    readonly apiKey?: string;
    readonly fetchFn?: FetchLike;
    readonly now?: () => number;
    readonly persistentCache?: PostgresCatalogCache | undefined;
  }) {
    this.apiKey = config.apiKey?.trim() ?? '';
    this.fetchFn = config.fetchFn ?? fetch;
    this.now = config.now ?? Date.now;
    this.persistentCache = config.persistentCache;
  }

  async enrich(detail: CanonicalMediaDetail, signal?: AbortSignal): Promise<CanonicalMediaDetail> {
    const imdbId = detail.externalIds.find((ref) => ref.namespace === 'imdb')?.value;
    const loadedSeasons = new Set(
      detail.units.flatMap((unit) => {
        const match =
          !unit.isSpecial && unit.unitType === 'episode'
            ? /^S(\d+)E\d+$/.exec(unit.numberLabel)
            : null;
        return match !== null ? [Number(match[1])] : [];
      }),
    );
    const seasons = detail.seasons.filter(
      (season) =>
        !season.isSpecial && season.seasonNumber > 0 && loadedSeasons.has(season.seasonNumber),
    );
    const validId = imdbIdSchema.safeParse(imdbId);
    const results =
      validId.success && !signal?.aborted
        ? await Promise.all(
            seasons.map(async (season) => ({
              number: season.seasonNumber,
              data: await this.getSeason(validId.data, season.seasonNumber, detail),
            })),
          )
        : [];
    const bySeason = new Map(results.map((result) => [result.number, result.data]));
    let partial = results.some((result) => result.data === null);
    let matched = 0;
    const units = detail.units.map((unit) => {
      if (unit.unitType !== 'episode' || unit.isSpecial) return unit;
      const match = /^S(\d+)E(\d+)$/.exec(unit.numberLabel);
      const seasonNumber = Number(match?.[1]);
      const episodeNumber = Number(match?.[2]);
      const season = bySeason.get(seasonNumber);
      const found = season?.ratings.has(episodeNumber) === true;
      if (found) matched += 1;
      if (!found && unit.isReleased) partial = true;
      return {
        ...unit,
        sourceRating: signal?.aborted
          ? unit.sourceRating
          : found ? (season?.ratings.get(episodeNumber) ?? null) : unit.sourceRating,
      };
    });
    const timestamps = results
      .flatMap((result) => (result.data !== null ? [result.data.fetchedAt] : []))
      .sort();
    return {
      ...detail,
      units,
      episodeRatings: {
        source: 'imdb',
        via: 'omdb',
        status: matched === 0 || signal?.aborted ? 'unavailable' : partial ? 'partial' : 'ready',
        fetchedAt: timestamps[0] ?? new Date(this.now()).toISOString(),
        attribution: OMDB_ATTRIBUTION,
      },
    };
  }

  private async getSeason(imdbId: string, season: number, detail: CanonicalMediaDetail): Promise<SeasonRatings | null> {
    if (this.apiKey.length === 0) return null;
    const key = `omdb:season:v1:${imdbId}:${season}:policy:${detail.policyVersion}`;
    const cached = this.cache.get(key);
    if (cached !== undefined && cached.expiresAt > this.now()) return cached;
    return this.requests.run(key, async () => {
      const persisted = await this.persistentCache?.get(key, this.now());
      const stored = z.object({
        ratings: z.array(z.tuple([z.number().int().positive(), z.object({
          provider: z.literal('imdb'), score: z.number().min(0).max(10), scale: z.literal(10),
          voteCount: z.number().int().nonnegative().nullable(),
        }).nullable()])),
      }).safeParse(persisted?.value);
      if (persisted?.hit && persisted.metadata !== null && stored.success) {
        const result: SeasonRatings = {
          ratings: new Map(stored.data.ratings),
          fetchedAt: new Date(persisted.metadata.cachedAtMs).toISOString(),
          expiresAt: persisted.metadata.expiresAtMs,
        };
        this.remember(key, result);
        return result;
      }
      if (this.blockedUntil > this.now()) return null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let succeeded = false;
      try {
        const query = new URLSearchParams({
          apikey: this.apiKey,
          i: imdbId,
          Season: String(season),
          r: 'json',
        });
        const response = await this.fetchFn(`${OMDB_BASE_URL}?${query.toString()}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!response.ok) {
          if (response.status === 429 || response.status === 401)
            this.blockedUntil = this.now() + 60_000;
          return null;
        }
        const payload: unknown = await response.json();
        const parsed = seasonSchema.safeParse(payload);
        if (!parsed.success || parsed.data.Season !== season) {
          this.blockedUntil = this.now() + 60_000;
          return null;
        }
        const ratings = new Map<number, SourceRating | null>();
        for (const episode of parsed.data.Episodes) {
          if (ratings.has(episode.Episode)) return null;
          const score = Number(episode.imdbRating);
          if (episode.imdbRating !== 'N/A' && (!Number.isFinite(score) || score < 0 || score > 10))
            return null;
          const votes = episode.imdbVotes?.replaceAll(',', '');
          const voteCount =
            votes !== undefined && /^\d+$/.test(votes) && Number.isSafeInteger(Number(votes))
              ? Number(votes)
              : null;
          ratings.set(
            episode.Episode,
            episode.imdbRating === 'N/A' ? null : { provider: 'imdb', score, scale: 10, voteCount },
          );
        }
        const now = this.now();
        const result: SeasonRatings = {
          ratings,
          fetchedAt: new Date(now).toISOString(),
          expiresAt: now + CACHE_TTL_MS,
        };
        this.remember(key, result);
        await this.persistentCache?.set(key, { ratings: [...ratings.entries()] }, {
          provider: 'omdb', mediaId: detail.id, policyVersion: detail.policyVersion,
          fetchedAtMs: now, ttlSeconds: CACHE_TTL_MS / 1000,
        });
        succeeded = true;
        return result;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        if (!succeeded) {
          const now = this.now();
          this.remember(key, { ratings: new Map(), fetchedAt: new Date(now).toISOString(), expiresAt: now + 60_000 });
          await this.persistentCache?.set(key, { ratings: [] }, {
            provider: 'omdb', mediaId: detail.id, policyVersion: detail.policyVersion,
            fetchedAtMs: now, ttlSeconds: 60,
          });
        }
      }
    });
  }

  private remember(key: string, value: SeasonRatings): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, value);
  }
}
