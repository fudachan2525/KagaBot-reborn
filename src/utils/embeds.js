const { EmbedBuilder } = require("discord.js");

function baseEmbed(color = 0x1db954) {
  return new EmbedBuilder().setColor(color).setTimestamp();
}

function infoEmbed(title, description) {
  return baseEmbed().setTitle(title).setDescription(description);
}

function errorEmbed(description) {
  return baseEmbed(0xe74c3c).setTitle("エラー").setDescription(description);
}

function queueEmbed(guildName, queue) {
  const lines = queue.items.slice(0, 10).map((item, index) => {
    return `\`${index + 1}.\` ${item.title} - ${item.artist}`;
  });

  return baseEmbed()
    .setTitle(`キュー一覧 - ${guildName}`)
    .setDescription(lines.length ? lines.join("\n") : "キューは空です。")
    .addFields(
      {
        name: "再生中",
        value: queue.currentTrack
          ? `${queue.currentTrack.title} - ${queue.currentTrack.artist}`
          : "なし"
      },
      {
        name: "ループ",
        value: queue.loop ? "オン" : "オフ",
        inline: true
      },
      {
        name: "件数",
        value: `${queue.items.length} 曲`,
        inline: true
      }
    );
}

function nowPlayingEmbed(track, position) {
  const embed = baseEmbed()
    .setTitle("再生中")
    .setDescription(`[${track.title}](${track.url})`)
    .addFields(
      { name: "アーティスト", value: track.artist || "不明", inline: true },
      { name: "長さ", value: track.duration || "不明", inline: true },
      { name: "キュー位置", value: position, inline: true },
      { name: "リクエスト", value: track.requestedBy || "不明", inline: true }
    );

  if (track.thumbnail) {
    embed.setThumbnail(track.thumbnail);
  }

  return embed;
}

function helpEmbed(prefix) {
  return baseEmbed()
    .setTitle("音楽BOT ヘルプ")
    .setDescription("スラッシュコマンドまたは通常コマンドで操作できます。")
    .addFields(
      {
        name: `/play または ${prefix}play <URL / 曲名>`,
        value: "Spotifyトラック・アルバム・プレイリスト、またはYouTube検索で再生します。"
      },
      {
        name: `/podcast または ${prefix}podcast <Spotify エピソードURL / 検索語>`,
        value: "Spotifyエピソードのプレビュー音声がある場合、チャットへ音声ファイルを送信します。"
      },
      {
        name: `/skip / /pause / /resume / /stop`,
        value: "再生制御を行います。"
      },
      {
        name: `/queue / /remove <番号> / /shuffle / /loop`,
        value: "キュー管理コマンドです。"
      },
      {
        name: `/np / /clear / /help`,
        value: "再生中表示、キュー全消去、ヘルプ表示です。"
      }
    )
    .setFooter({
      text: "注意: Spotify本体の楽曲データは取得せず、Spotifyメタデータを元に再生候補を探します。"
    });
}

module.exports = {
  errorEmbed,
  helpEmbed,
  infoEmbed,
  nowPlayingEmbed,
  queueEmbed
};
