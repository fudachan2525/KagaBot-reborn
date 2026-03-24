const path = require("path");

function getEnv(name, fallback = "") {
  return process.env[name] || fallback;
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} が設定されていません。.env を確認してください。`);
  }
  return value;
}

const config = {
  discordToken: requireEnv("DISCORD_TOKEN"),
  prefix: getEnv("DISCORD_PREFIX", "!"),
  guildId: getEnv("DISCORD_GUILD_ID", ""),
  spotifyClientId: requireEnv("SPOTIFY_CLIENT_ID"),
  spotifyClientSecret: requireEnv("SPOTIFY_CLIENT_SECRET"),
  tempDir: path.join(process.cwd(), "tmp"),
  lockFile: path.join(process.cwd(), "tmp", "bot.lock")
};

module.exports = { config };
