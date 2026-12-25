// Raw Xtream Codes response shapes, as the generator writes them (research §2.3, XUI-style panel).
// These describe provider JSON, not the app's domain model: the core's adapter (CORE-04*) has its
// own types and must accept looser input (numbers as strings, [] for {}, …; QA-01 quirk fixtures).

export interface XtreamCategory {
  category_id: string;
  category_name: string;
  parent_id: number;
}

export interface XtreamLiveStream {
  num: number;
  name: string;
  stream_type: 'live';
  stream_id: number;
  stream_icon: string;
  epg_channel_id: string | null;
  added: string;
  category_id: string;
  category_ids: number[];
  custom_sid: string;
  tv_archive: number;
  direct_source: string;
  tv_archive_duration: number;
  thumbnail: string;
}

/** The title's number in TMDB, in the ways panels write it, and "none" in as many (CMP-06). */
export type XtreamTmdb = number | string | null;

export interface XtreamVodStream {
  num: number;
  name: string;
  title: string;
  year: string;
  stream_type: 'movie';
  stream_id: number;
  stream_icon: string;
  rating: string;
  rating_5based: number;
  added: string;
  category_id: string;
  category_ids: number[];
  container_extension: string;
  custom_sid: string;
  direct_source: string;
  tmdb: XtreamTmdb;
}

export interface XtreamSeries {
  num: number;
  name: string;
  title: string;
  year: string;
  stream_type: 'series';
  series_id: number;
  cover: string;
  plot: string;
  cast: string;
  director: string;
  genre: string;
  release_date: string;
  releaseDate: string;
  last_modified: string;
  rating: string;
  rating_5based: number;
  backdrop_path: string[];
  youtube_trailer: string;
  tmdb: XtreamTmdb;
  episode_run_time: string;
  category_id: string;
  category_ids: number[];
}

/** `get_vod_info`. No `audio`, `video` or `subtitles`: the provider sends none (OD-01). */
export interface XtreamVodInfo {
  info: {
    tmdb_id: string;
    name: string;
    o_name: string;
    cover_big: string;
    movie_image: string;
    release_date: string;
    releasedate: string;
    episode_run_time: string;
    youtube_trailer: string;
    director: string;
    actors: string;
    cast: string;
    description: string;
    plot: string;
    age: string;
    country: string;
    genre: string;
    backdrop_path: string[];
    duration_secs: number;
    duration: string;
    bitrate: number;
    rating: string;
  };
  movie_data: {
    stream_id: number;
    name: string;
    title: string;
    year: string;
    added: string;
    category_id: string;
    category_ids: number[];
    container_extension: string;
    custom_sid: string;
    direct_source: string;
  };
}

export interface XtreamSeason {
  id: number;
  season_number: number;
  name: string;
  episode_count: number;
  overview: string;
  air_date: string;
  cover: string;
  cover_big: string;
  vote_average: number;
}

export interface XtreamEpisode {
  /** The ID used in /series/USER/PASS/<id>.<ext>; a string, as panels send it. */
  id: string;
  episode_num: number;
  title: string;
  container_extension: string;
  info: {
    release_date: string;
    plot: string;
    duration_secs: number;
    duration: string;
    movie_image: string;
    bitrate: number;
    rating: number;
    season: number;
    tmdb_id: string;
  };
  custom_sid: string;
  added: string;
  season: number;
  direct_source: string;
}

/** `get_series_info`. `episodes` is keyed by the season number as a string. */
export interface XtreamSeriesInfo {
  seasons: XtreamSeason[];
  info: {
    name: string;
    cover: string;
    plot: string;
    cast: string;
    director: string;
    genre: string;
    release_date: string;
    releaseDate: string;
    last_modified: string;
    rating: string;
    rating_5based: number;
    backdrop_path: string[];
    youtube_trailer: string;
    tmdb: XtreamTmdb;
    episode_run_time: string;
    category_id: string;
    category_ids: number[];
  };
  episodes: Record<string, XtreamEpisode[]>;
}

export type XtreamListAction =
  | 'get_live_categories'
  | 'get_vod_categories'
  | 'get_series_categories'
  | 'get_live_streams'
  | 'get_vod_streams'
  | 'get_series';

export type XtreamDetailAction = 'get_vod_info' | 'get_series_info';
