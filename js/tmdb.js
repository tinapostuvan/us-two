// Movie and series info from TMDB (The Movie Database): search, posters, details.
// This product uses the TMDB API but is not endorsed or certified by TMDB.
import { TMDB_KEY } from './config.js';

export const enabled = !!TMDB_KEY;
const API = 'https://api.themoviedb.org/3';

async function get(path, params = {}) {
  const url = `${API}${path}?${new URLSearchParams({ api_key: TMDB_KEY, language: 'en-US', ...params })}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Movie info is not available right now (${res.status}).`);
  return res.json();
}

/** A poster picture. Sizes: w92, w185, w342. */
export const poster = (path, size = 'w185') => path ? `https://image.tmdb.org/t/p/${size}${path}` : '';

export const imdbUrl = imdbId => imdbId ? `https://www.imdb.com/title/${imdbId}/` : '';
export const tmdbUrl = (kind, id) => id ? `https://www.themoviedb.org/${kind === 'series' ? 'tv' : 'movie'}/${id}` : '';

/** Movies and series matching a name, best first. */
export async function search(text) {
  const { results } = await get('/search/multi', { query: text, include_adult: 'false' });
  return results
    .filter(r => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 8)
    .map(r => ({
      tmdb_id: r.id,
      kind: r.media_type === 'tv' ? 'series' : 'movie',
      title: r.title || r.name,
      year: Number((r.release_date || r.first_air_date || '').slice(0, 4)) || null,
      poster: r.poster_path || null,
    }));
}

/** Everything we save about one movie or series, as watchlist columns. */
export async function details(kind, id) {
  const d = await get(`/${kind === 'series' ? 'tv' : 'movie'}/${id}`, { append_to_response: 'external_ids' });
  return {
    tmdb_id: d.id,
    kind,
    title: d.title || d.name,
    year: Number((d.release_date || d.first_air_date || '').slice(0, 4)) || null,
    poster: d.poster_path || null,
    overview: d.overview || null,
    genres: (d.genres || []).map(g => g.name).slice(0, 3).join(', ') || null,
    imdb_id: d.external_ids?.imdb_id || d.imdb_id || null,
    tmdb_rating: d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
    runtime: kind === 'movie' ? d.runtime || null : null,
    // Episodes in each season, in order: [9, 10] = season 1 has 9, season 2 has 10. Specials (season 0) left out.
    seasons: kind === 'series'
      ? (d.seasons || []).filter(s => s.season_number > 0).sort((a, b) => a.season_number - b.season_number).map(s => s.episode_count)
      : null,
  };
}
