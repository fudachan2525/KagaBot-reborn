const ytdlp = require("yt-dlp-exec");

function normalizeEntry(entry) {
  return {
    title: entry.title || "不明",
    artist: entry.channel || entry.uploader || "YouTube",
    duration: entry.duration_string || "不明",
    url: entry.webpage_url || entry.url,
    thumbnail: entry.thumbnail || ""
  };
}

async function searchYouTubeWithYtDlp(query) {
  try {
    const result = await ytdlp(`ytsearch1:${query}`, {
      dumpSingleJson: true,
      noWarnings: true,
      noCallHome: true,
      skipDownload: true,
      defaultSearch: "ytsearch",
      flatPlaylist: false
    });

    const entry = Array.isArray(result?.entries) ? result.entries[0] : result;
    if (!entry) {
      return null;
    }

    return normalizeEntry(entry);
  } catch (error) {
    console.warn("yt-dlp 検索に失敗しました。play-dl にフォールバックします。", error.message);
    return null;
  }
}

async function getDirectAudioUrl(targetUrl) {
  try {
    const result = await ytdlp(targetUrl, {
      dumpSingleJson: true,
      noWarnings: true,
      noCallHome: true,
      skipDownload: true,
      format: "bestaudio/best"
    });

    if (Array.isArray(result?.requested_formats) && result.requested_formats[0]?.url) {
      return result.requested_formats[0].url;
    }

    if (result?.url) {
      return result.url;
    }

    return null;
  } catch (error) {
    console.warn("yt-dlp で直接音声URLを取得できませんでした。", error.message);
    return null;
  }
}

module.exports = {
  getDirectAudioUrl,
  searchYouTubeWithYtDlp
};
