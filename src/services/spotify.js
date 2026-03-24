const SpotifyWebApi = require("spotify-web-api-node");

const SPOTIFY_URL_REGEX =
  /https?:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist|episode)\/([A-Za-z0-9]+)(?:\/)?(?:\?.*)?$/i;
const SPOTIFY_URI_REGEX = /^spotify:(track|album|playlist|episode):([A-Za-z0-9]+)$/i;
const SPOTIFY_SHORT_HOST_REGEX = /^https?:\/\/(?:spotify\.link|spotify\.app\.link)\//i;

class SpotifyService {
  constructor({ clientId, clientSecret }) {
    this.api = new SpotifyWebApi({
      clientId,
      clientSecret
    });
    this.tokenExpiresAt = 0;
  }

  async ensureAccessToken() {
    if (Date.now() < this.tokenExpiresAt - 60_000) {
      return;
    }

    const tokenResponse = await this.api.clientCredentialsGrant();
    this.api.setAccessToken(tokenResponse.body.access_token);
    this.tokenExpiresAt = Date.now() + tokenResponse.body.expires_in * 1000;
  }

  sanitizeInput(input) {
    return String(input || "")
      .trim()
      .replace(/^<(.+)>$/, "$1")
      .replace(/[)\]>"'、。]+$/g, "");
  }

  extractCandidate(input) {
    const normalized = this.sanitizeInput(input);
    const urlMatch = normalized.match(/https?:\/\/\S+/i);
    if (urlMatch) {
      return this.sanitizeInput(urlMatch[0]);
    }

    const uriMatch = normalized.match(/spotify:(?:track|album|playlist|episode):[A-Za-z0-9]+/i);
    if (uriMatch) {
      return uriMatch[0];
    }

    return normalized;
  }

  isSpotifyInput(input) {
    const normalized = this.extractCandidate(input);
    return (
      SPOTIFY_URL_REGEX.test(normalized) ||
      SPOTIFY_URI_REGEX.test(normalized) ||
      SPOTIFY_SHORT_HOST_REGEX.test(normalized)
    );
  }

  async expandShortUrl(input) {
    if (!SPOTIFY_SHORT_HOST_REGEX.test(input)) {
      return input;
    }

    try {
      const response = await fetch(input, {
        method: "GET",
        redirect: "follow"
      });
      return response.url || input;
    } catch (error) {
      throw new Error("Spotify共有リンクを展開できませんでした。通常のSpotify URLで試してください。");
    }
  }

  async parseUrl(input) {
    const sanitized = this.extractCandidate(input);
    const expanded = await this.expandShortUrl(sanitized);

    let matched = expanded.match(SPOTIFY_URL_REGEX);
    if (!matched) {
      matched = expanded.match(SPOTIFY_URI_REGEX);
    }

    if (!matched) {
      return null;
    }

    return {
      type: matched[1].toLowerCase(),
      id: matched[2]
    };
  }

  toTrackItem(track) {
    return {
      title: track.name,
      artist: track.artists?.map((artist) => artist.name).join(", ") || "不明",
      album: track.album?.name || "不明",
      duration: this.formatDuration(track.duration_ms),
      query: `${track.name} ${track.artists?.[0]?.name || ""}`.trim(),
      spotifyUrl: track.external_urls?.spotify || "",
      thumbnail: track.album?.images?.[0]?.url || ""
    };
  }

  isPlayableTrack(track) {
    return Boolean(track?.name && Array.isArray(track.artists) && track.artists.length > 0);
  }

  async fetchAllPlaylistTracks(playlistId) {
    const tracks = [];
    let offset = 0;
    const limit = 100;

    while (true) {
      const response = await this.api.getPlaylistTracks(playlistId, {
        limit,
        offset,
        market: "JP"
      });

      const items = response.body.items || [];
      tracks.push(...items);

      if (items.length < limit) {
        break;
      }

      offset += limit;
    }

    return tracks;
  }

  toEpisodeItem(episode) {
    return {
      title: episode.name,
      show: episode.show?.name || "不明",
      description: episode.description || "説明なし",
      releaseDate: episode.release_date || "不明",
      duration: this.formatDuration(episode.duration_ms),
      previewUrl: episode.audio_preview_url || "",
      spotifyUrl: episode.external_urls?.spotify || "",
      thumbnail: episode.images?.[0]?.url || ""
    };
  }

  formatDuration(durationMs) {
    const totalSeconds = Math.floor((durationMs || 0) / 1000);
    const minutes = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, "0");
    const seconds = (totalSeconds % 60).toString().padStart(2, "0");
    return `${minutes}:${seconds}`;
  }

  async resolvePlayable(input) {
    await this.ensureAccessToken();
    const parsed = await this.parseUrl(input);

    if (!parsed) {
      return [];
    }

    if (parsed.type === "track") {
      const track = await this.api.getTrack(parsed.id);
      return [this.toTrackItem(track.body)];
    }

    if (parsed.type === "album") {
      const album = await this.api.getAlbum(parsed.id);
      return album.body.tracks.items.map((track) =>
        this.toTrackItem({
          ...track,
          album: album.body
        })
      );
    }

    if (parsed.type === "playlist") {
      const playlistTracks = await this.fetchAllPlaylistTracks(parsed.id);
      return playlistTracks
        .map((item) => item.track)
        .filter((track) => this.isPlayableTrack(track))
        .map((track) => this.toTrackItem(track));
    }

    return [];
  }

  async resolveEpisode(input) {
    await this.ensureAccessToken();
    const parsed = await this.parseUrl(input);

    if (parsed?.type === "episode") {
      const episode = await this.api.getEpisode(parsed.id, { market: "JP" });
      return this.toEpisodeItem(episode.body);
    }

    const result = await this.api.search(input, ["episode"], { limit: 1, market: "JP" });
    const episode = result.body.episodes?.items?.[0];
    return episode ? this.toEpisodeItem(episode) : null;
  }
}

module.exports = { SpotifyService };
