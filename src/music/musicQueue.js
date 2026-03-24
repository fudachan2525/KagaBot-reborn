const {
  AudioPlayerStatus,
  StreamType,
  NoSubscriberBehavior,
  VoiceConnectionDisconnectReason,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel
} = require("@discordjs/voice");
const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");
const play = require("play-dl");
const { getDirectAudioUrl, searchYouTubeWithYtDlp } = require("../utils/ytdlp");

class MusicQueue {
  constructor(guild, options = {}) {
    this.guild = guild;
    this.onStateChange = options.onStateChange || (() => {});
    this.items = [];
    this.currentTrack = null;
    this.loop = false;
    this.textChannel = null;
    this.voiceChannel = null;
    this.connection = null;
    this.skipRequested = false;
    this.player = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Pause
      }
    });

    this.player.on(AudioPlayerStatus.Buffering, () => {
      console.log(`[${this.guild.id}] Player buffering: ${this.currentTrack?.title || "unknown"}`);
    });

    this.player.on(AudioPlayerStatus.Playing, async () => {
      console.log(`[${this.guild.id}] Player playing: ${this.currentTrack?.title || "unknown"}`);
      this.onStateChange();
      if (this.textChannel && this.currentTrack) {
        await this.textChannel.send({
          embeds: [
            {
              color: 0x1db954,
              title: "再生を開始しました",
              description: `**${this.currentTrack.title}**\n${this.currentTrack.artist || "不明"}`
            }
          ]
        }).catch(() => {});
      }
    });

    this.player.on(AudioPlayerStatus.Idle, async () => {
      if (this.loop && this.currentTrack && !this.skipRequested) {
        this.items.unshift(this.currentTrack);
      }

      this.skipRequested = false;
      this.currentTrack = null;
      this.onStateChange();
      await this.playNext();
    });

    this.player.on("error", async (error) => {
      console.error(`[${this.guild.id}] 再生エラー`, error);
      if (this.textChannel) {
        await this.textChannel.send({
          embeds: [
            {
              color: 0xe74c3c,
              title: "再生エラー",
              description: `再生中に問題が発生しました。\n${error.message}`
            }
          ]
        });
      }
      this.currentTrack = null;
      this.onStateChange();
      await this.playNext();
    });
  }

  async connect(voiceChannel) {
    this.voiceChannel = voiceChannel;
    this.connection?.destroy();
    this.connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: true
    });

    this.connection.on("stateChange", (_, newState) => {
      console.log(
        `[${this.guild.id}] Voice state: ${newState.status}`
      );
    });

    this.connection.on("error", (error) => {
      console.error(`[${this.guild.id}] Voice connection error`, error);
    });

    this.connection.on("debug", (message) => {
      console.log(`[${this.guild.id}] Voice debug: ${message}`);
    });

    this.connection.on(VoiceConnectionStatus.Disconnected, async (_, newState) => {
      const closeCode = newState.reason === VoiceConnectionDisconnectReason.WebSocketClose
        ? newState.closeCode
        : null;
      console.warn(
        `[${this.guild.id}] Voice disconnected. reason=${newState.reason} code=${closeCode}`
      );
    });

    this.connection.subscribe(this.player);

    try {
      await entersState(this.connection, VoiceConnectionStatus.Ready, 30_000);
    } catch (error) {
      const status = this.connection.state?.status || "unknown";
      this.connection.destroy();
      this.connection = null;
      throw new Error(
        `ボイスチャンネルへの接続に失敗しました。status=${status} reason=${error.code || error.name || "unknown"} message=${error.message || "unknown"}`
      );
    }
  }

  async enqueue(track) {
    this.items.push(track);
    if (!this.currentTrack) {
      await this.playNext();
    }
  }

  async playNext() {
    const next = this.items.shift();
    if (!next) {
      console.log(`[${this.guild.id}] Queue finished`);
      this.onStateChange();
      return;
    }

    this.currentTrack = next;
    this.onStateChange();
    console.log(`[${this.guild.id}] Attempting playback: ${next.title} (${next.url})`);

    try {
      const resource = await this.createPlaybackResource(next.url);
      this.player.play(resource);
      await entersState(this.player, AudioPlayerStatus.Playing, 20_000);
    } catch (error) {
      console.error(`[${this.guild.id}] Failed to play track`, error);
      if (this.textChannel) {
        await this.textChannel.send({
          embeds: [
            {
              color: 0xe74c3c,
              title: "再生に失敗しました",
              description: `**${next.title}** を再生できませんでした。\n${error.message}`
            }
          ]
        }).catch(() => {});
      }
      this.currentTrack = null;
      this.onStateChange();
      await this.playNext();
    }
  }

  skip() {
    if (!this.currentTrack) {
      return false;
    }
    this.skipRequested = true;
    this.player.stop(true);
    return true;
  }

  stop() {
    this.items = [];
    this.currentTrack = null;
    this.player.stop(true);
    this.connection?.destroy();
    this.connection = null;
    this.onStateChange();
  }

  pause() {
    return this.player.pause();
  }

  resume() {
    return this.player.unpause();
  }

  shuffle() {
    for (let i = this.items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.items[i], this.items[j]] = [this.items[j], this.items[i]];
    }
  }

  remove(index) {
    if (index < 0 || index >= this.items.length) {
      return null;
    }
    return this.items.splice(index, 1)[0];
  }

  clear() {
    this.items = [];
    this.onStateChange();
  }

  async createPlaybackResource(url) {
    try {
      const stream = await play.stream(url);
      const resource = createAudioResource(stream.stream, {
        inputType: stream.type,
        inlineVolume: true
      });
      resource.volume.setVolume(0.7);
      return resource;
    } catch (error) {
      if (error.code !== "ERR_INVALID_URL") {
        throw error;
      }

      const directAudioUrl = await getDirectAudioUrl(url);
      if (!directAudioUrl) {
        throw error;
      }

      if (!ffmpegPath) {
        throw new Error("ffmpeg が見つからないため、音声フォールバックを実行できません。");
      }

      const ffmpeg = spawn(ffmpegPath, [
        "-reconnect",
        "1",
        "-reconnect_streamed",
        "1",
        "-reconnect_delay_max",
        "5",
        "-i",
        directAudioUrl,
        "-analyzeduration",
        "0",
        "-loglevel",
        "0",
        "-f",
        "s16le",
        "-ar",
        "48000",
        "-ac",
        "2",
        "pipe:1"
      ], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });

      ffmpeg.stderr.on("data", (chunk) => {
        const message = chunk.toString().trim();
        if (message) {
          console.warn(`[${this.guild.id}] ffmpeg: ${message}`);
        }
      });

      const resource = createAudioResource(ffmpeg.stdout, {
        inputType: StreamType.Raw,
        inlineVolume: true
      });
      resource.volume.setVolume(0.7);
      return resource;
    }
  }
}

async function resolvePlaybackTarget(query) {
  const validated = play.yt_validate(query);

  if (validated === "video") {
    const info = await play.video_basic_info(query);
    const details = info.video_details;
    return {
      title: details.title,
      artist: details.channel?.name || "YouTube",
      duration: details.durationRaw || "不明",
      url: details.url,
      thumbnail: details.thumbnails?.[0]?.url || ""
    };
  }

  const ytdlpResult = await searchYouTubeWithYtDlp(query);
  if (ytdlpResult) {
    return ytdlpResult;
  }

  const results = await play.search(query, {
    limit: 1,
    source: { youtube: "video" }
  });
  const first = results[0];
  if (!first) {
    throw new Error("再生候補が見つかりませんでした。");
  }

  return {
    title: first.title,
    artist: first.channel?.name || "YouTube",
    duration: first.durationRaw || "不明",
    url: first.url,
    thumbnail: first.thumbnails?.[0]?.url || ""
  };
}

module.exports = {
  MusicQueue,
  resolvePlaybackTarget
};
