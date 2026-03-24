const fs = require("fs/promises");
const {
  ActivityType,
  AttachmentBuilder,
  Client,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require("discord.js");
const { config } = require("./config");
const {
  errorEmbed,
  helpEmbed,
  infoEmbed,
  nowPlayingEmbed,
  queueEmbed
} = require("./utils/embeds");
const { MusicQueue, resolvePlaybackTarget } = require("./music/musicQueue");
const { SpotifyService } = require("./services/spotify");
const { downloadPodcastPreview, removeTempFile } = require("./utils/podcast");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.MessageContent
  ]
});

const spotify = new SpotifyService({
  clientId: config.spotifyClientId,
  clientSecret: config.spotifyClientSecret
});

const queues = new Map();
let releaseLock = null;
const slashCommands = [
  new SlashCommandBuilder()
    .setName("play")
    .setDescription("Spotify URLやキーワードから音楽を再生します")
    .addStringOption((option) =>
      option.setName("query").setDescription("URLまたは曲名").setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("podcast")
    .setDescription("Spotifyポッドキャストのプレビュー音声を送信します")
    .addStringOption((option) =>
      option.setName("query").setDescription("エピソードURLまたは検索語").setRequired(true)
    ),
  new SlashCommandBuilder().setName("skip").setDescription("現在の曲をスキップします"),
  new SlashCommandBuilder().setName("pause").setDescription("再生を一時停止します"),
  new SlashCommandBuilder().setName("resume").setDescription("再生を再開します"),
  new SlashCommandBuilder().setName("stop").setDescription("再生を停止して退出します"),
  new SlashCommandBuilder().setName("queue").setDescription("現在のキューを表示します"),
  new SlashCommandBuilder().setName("shuffle").setDescription("キューをシャッフルします"),
  new SlashCommandBuilder().setName("loop").setDescription("ループをオン/オフします"),
  new SlashCommandBuilder()
    .setName("remove")
    .setDescription("キューから指定番号の曲を削除します")
    .addIntegerOption((option) =>
      option.setName("number").setDescription("キュー番号").setRequired(true).setMinValue(1)
    ),
  new SlashCommandBuilder().setName("clear").setDescription("キューを空にします"),
  new SlashCommandBuilder().setName("np").setDescription("現在再生中の曲を表示します"),
  new SlashCommandBuilder().setName("help").setDescription("BOTの使い方を表示します")
].map((command) => command.toJSON());

function getQueue(guild) {
  if (!queues.has(guild.id)) {
    queues.set(guild.id, new MusicQueue(guild, {
      onStateChange: updatePresence
    }));
  }
  return queues.get(guild.id);
}

function updatePresence() {
  if (!client.user) {
    return;
  }

  const activeQueues = [...queues.values()].filter((queue) => queue.currentTrack);
  const activeQueue = activeQueues[0];
  if (!activeQueue?.currentTrack) {
    try {
      client.user.setPresence({
        activities: [
          {
            name: "Spotify / YouTube",
            type: ActivityType.Listening
          }
        ],
        status: "online"
      });
    } catch {}
    return;
  }

  const track = activeQueue.currentTrack;
  const baseName = `${track.artist || "Unknown"} - ${track.title}`.slice(0, 110);
  const suffix = activeQueues.length > 1 ? ` (+${activeQueues.length - 1})` : "";
  const name = `${baseName}${suffix}`.slice(0, 128);
  try {
    client.user.setPresence({
      activities: [
        {
          name,
          type: ActivityType.Listening
        }
      ],
      status: "online"
    });
  } catch {}
}

function createMessageContext(message) {
  return {
    guild: message.guild,
    member: message.member,
    channel: message.channel,
    user: message.author,
    reply: (payload) => message.reply(payload)
  };
}

function createInteractionContext(interaction) {
  return {
    guild: interaction.guild,
    member: interaction.member,
    channel: interaction.channel,
    user: interaction.user,
    reply: async (payload) => {
      if (interaction.deferred) {
        return interaction.editReply(payload);
      }
      if (interaction.replied) {
        return interaction.followUp(payload);
      }
      return interaction.reply(payload);
    }
  };
}

function isInteractionAlreadyHandledError(error) {
  return error?.code === 10062 || error?.code === 40060;
}

async function safeInteractionErrorReply(interaction, error) {
  if (isInteractionAlreadyHandledError(error)) {
    console.warn("Interaction response skipped:", error.message);
    return;
  }

  const payload = {
    embeds: [errorEmbed(`処理中にエラーが発生しました。\n${error.message}`)],
    flags: MessageFlags.Ephemeral
  };

  try {
    if (interaction.deferred) {
      await interaction.editReply(payload);
      return;
    }

    if (interaction.replied) {
      await interaction.followUp(payload);
      return;
    }

    await interaction.reply(payload);
  } catch (replyError) {
    if (!isInteractionAlreadyHandledError(replyError)) {
      console.error("インタラクションエラー返信に失敗しました", replyError);
    }
  }
}

function requireVoiceChannel(context) {
  const voiceChannel = context.member?.voice?.channel;
  if (!voiceChannel) {
    return {
      ok: false,
      response: {
        embeds: [errorEmbed("先にボイスチャンネルへ参加してください。")]
      }
    };
  }

  return { ok: true, voiceChannel };
}

function requireBotVoicePermissions(context, voiceChannel) {
  const me = context.guild.members.me;
  const permissions = voiceChannel.permissionsFor(me);

  if (!permissions?.has(PermissionFlagsBits.ViewChannel)) {
    return "BOTがそのボイスチャンネルを閲覧できません。";
  }

  if (!permissions.has(PermissionFlagsBits.Connect)) {
    return "BOTにボイスチャンネルへの接続権限がありません。";
  }

  if (!permissions.has(PermissionFlagsBits.Speak)) {
    return "BOTにボイスチャンネルでの発言権限がありません。";
  }

  return null;
}

async function handlePlay(context, input) {
  if (!input) {
    await context.reply({
      embeds: [errorEmbed("再生したいURLまたはキーワードを指定してください。")]
    });
    return;
  }

  const voiceCheck = requireVoiceChannel(context);
  if (!voiceCheck.ok) {
    await context.reply(voiceCheck.response);
    return;
  }

  const permissionError = requireBotVoicePermissions(context, voiceCheck.voiceChannel);
  if (permissionError) {
    await context.reply({
      embeds: [errorEmbed(permissionError)]
    });
    return;
  }

  const queue = getQueue(context.guild);
  queue.textChannel = context.channel;

  if (!queue.connection) {
    await queue.connect(voiceCheck.voiceChannel);
  }

  const spotifyItems = await spotify.resolvePlayable(input);
  if (!spotifyItems.length && spotify.isSpotifyInput(input)) {
    await context.reply({
      embeds: [
        errorEmbed(
          "Spotifyリンクを解析できませんでした。`open.spotify.com` の通常URL、`spotify.link` の共有URL、または `spotify:track:...` 形式を試してください。"
        )
      ]
    });
    return;
  }

  const sourceItems = spotifyItems.length
    ? spotifyItems.map((item) => ({
        ...item,
        requestedBy: context.user.username
      }))
    : [
        {
          query: input,
          requestedBy: context.user.username
        }
      ];

  const addedTracks = [];
  for (const item of sourceItems) {
    const playbackTarget = await resolvePlaybackTarget(item.query);
    const finalTrack = {
      ...playbackTarget,
      artist: item.artist || playbackTarget.artist,
      requestedBy: item.requestedBy,
      spotifyUrl: item.spotifyUrl || ""
    };
    await queue.enqueue(finalTrack);
    addedTracks.push(finalTrack);
  }

  const first = addedTracks[0];
  const embed = infoEmbed(
    "キューに追加しました",
    `追加件数: **${addedTracks.length}**\n先頭: **${first.title}**`
  );
  if (first.thumbnail) {
    embed.setThumbnail(first.thumbnail);
  }

  await context.reply({
    embeds: [embed]
  });
}

async function handlePodcast(context, input) {
  if (!input) {
    await context.reply({
      embeds: [errorEmbed("SpotifyのエピソードURLまたは検索語を指定してください。")]
    });
    return;
  }

  const episode = await spotify.resolveEpisode(input);
  if (!episode) {
    await context.reply({
      embeds: [errorEmbed("該当するSpotifyエピソードが見つかりませんでした。")]
    });
    return;
  }

  if (!episode.previewUrl) {
    await context.reply({
      embeds: [
        errorEmbed(
          "このエピソードには送信可能なプレビュー音声がありません。Spotifyポリシー上、音源本体のダウンロード送信には対応していません。"
        )
      ]
    });
    return;
  }

  const filepath = await downloadPodcastPreview(
    episode.previewUrl,
    config.tempDir,
    episode.title
  );

  try {
    const attachment = new AttachmentBuilder(filepath);
    const embed = infoEmbed(
      "ポッドキャストを送信しました",
      `**${episode.title}**\n番組: ${episode.show}\n公開日: ${episode.releaseDate}\n長さ: ${episode.duration}`
    );
    if (episode.thumbnail) {
      embed.setThumbnail(episode.thumbnail);
    }

    await context.reply({
      embeds: [embed],
      files: [attachment]
    });
  } finally {
    await removeTempFile(filepath);
  }
}

async function handleSkip(context) {
  const queue = getQueue(context.guild);
  await context.reply({
    embeds: [
      queue.skip()
        ? infoEmbed("スキップしました", "次の曲へ進みます。")
        : errorEmbed("現在再生中の曲がありません。")
    ]
  });
}

async function handlePause(context) {
  const queue = getQueue(context.guild);
  await context.reply({
    embeds: [
      queue.pause()
        ? infoEmbed("一時停止しました", "再開するには resume を使ってください。")
        : errorEmbed("一時停止できる曲がありません。")
    ]
  });
}

async function handleResume(context) {
  const queue = getQueue(context.guild);
  await context.reply({
    embeds: [
      queue.resume()
        ? infoEmbed("再開しました", "再生を続行します。")
        : errorEmbed("再開できる曲がありません。")
    ]
  });
}

async function handleStop(context) {
  const queue = getQueue(context.guild);
  queue.stop();
  await context.reply({
    embeds: [infoEmbed("停止しました", "再生を終了し、キューを空にしました。")]
  });
}

async function handleQueue(context) {
  const queue = getQueue(context.guild);
  await context.reply({
    embeds: [queueEmbed(context.guild.name, queue)]
  });
}

async function handleShuffle(context) {
  const queue = getQueue(context.guild);
  queue.shuffle();
  await context.reply({
    embeds: [infoEmbed("シャッフルしました", "キュー順をランダムに並べ替えました。")]
  });
}

async function handleLoop(context) {
  const queue = getQueue(context.guild);
  queue.loop = !queue.loop;
  await context.reply({
    embeds: [
      infoEmbed("ループ設定", `ループを **${queue.loop ? "オン" : "オフ"}** にしました。`)
    ]
  });
}

async function handleRemove(context, index) {
  if (!Number.isInteger(index) || index < 1) {
    await context.reply({
      embeds: [errorEmbed("削除する番号を指定してください。")]
    });
    return;
  }

  const queue = getQueue(context.guild);
  const removed = queue.remove(index - 1);
  await context.reply({
    embeds: [
      removed
        ? infoEmbed("キューから削除しました", `${removed.title}`)
        : errorEmbed("指定した番号の曲は見つかりませんでした。")
    ]
  });
}

async function handleClear(context) {
  const queue = getQueue(context.guild);
  queue.clear();
  await context.reply({
    embeds: [infoEmbed("キューを空にしました", "現在の再生中の曲はそのままです。")]
  });
}

async function handleNowPlaying(context) {
  const queue = getQueue(context.guild);
  await context.reply({
    embeds: [
      queue.currentTrack
        ? nowPlayingEmbed(queue.currentTrack, `${queue.items.length + 1} 曲中`)
        : errorEmbed("現在再生中の曲はありません。")
    ]
  });
}

async function handleHelp(context) {
  await context.reply({
    embeds: [helpEmbed(config.prefix)]
  });
}

async function dispatchCommand(name, context, options = {}) {
  switch (name) {
    case "play":
    case "p":
      await handlePlay(context, options.input || "");
      break;
    case "podcast":
      await handlePodcast(context, options.input || "");
      break;
    case "skip":
      await handleSkip(context);
      break;
    case "pause":
      await handlePause(context);
      break;
    case "resume":
      await handleResume(context);
      break;
    case "stop":
      await handleStop(context);
      break;
    case "queue":
    case "q":
      await handleQueue(context);
      break;
    case "shuffle":
      await handleShuffle(context);
      break;
    case "loop":
      await handleLoop(context);
      break;
    case "remove":
      await handleRemove(context, options.index);
      break;
    case "clear":
      await handleClear(context);
      break;
    case "np":
    case "nowplaying":
      await handleNowPlaying(context);
      break;
    case "help":
      await handleHelp(context);
      break;
    default:
      break;
  }
}

async function handleMessage(message) {
  if (message.author.bot || !message.guild) {
    return;
  }

  if (!message.content.startsWith(config.prefix)) {
    return;
  }

  const context = createMessageContext(message);
  const args = message.content.slice(config.prefix.length).trim().split(/\s+/);
  const command = (args.shift() || "").toLowerCase();
  const input = args.join(" ");

  try {
    await dispatchCommand(command, context, {
      input,
      index: Number.parseInt(args[0], 10)
    });
  } catch (error) {
    console.error("コマンド処理エラー", error);
    await context.reply({
      embeds: [errorEmbed(`処理中にエラーが発生しました。\n${error.message}`)]
    });
  }
}

async function handleInteraction(interaction) {
  if (!interaction.isChatInputCommand() || !interaction.guild) {
    return;
  }

  const context = createInteractionContext(interaction);

  try {
    await interaction.deferReply();
    await dispatchCommand(interaction.commandName, context, {
      input: interaction.options.getString("query"),
      index: interaction.options.getInteger("number")
    });
  } catch (error) {
    console.error("スラッシュコマンド処理エラー", error);
    await safeInteractionErrorReply(interaction, error);
  }
}

async function registerSlashCommands() {
  if (!client.application) {
    return;
  }

  if (config.guildId) {
    const guild = await client.guilds.fetch(config.guildId);
    await guild.commands.set(slashCommands);
    console.log(`ギルドコマンドを登録しました: ${guild.name}`);
    return;
  }

  await client.application.commands.set(slashCommands);
  console.log("グローバルコマンドを登録しました。");
}

async function acquireProcessLock() {
  await fs.mkdir(config.tempDir, { recursive: true });

  try {
    const handle = await fs.open(config.lockFile, "wx");
    await handle.writeFile(`${process.pid}`);
    releaseLock = async () => {
      try {
        await handle.close();
      } catch {}

      try {
        await fs.unlink(config.lockFile);
      } catch {}
    };
  } catch (error) {
    if (error.code === "EEXIST") {
      try {
        const existingPid = Number.parseInt(
          await fs.readFile(config.lockFile, "utf8"),
          10
        );

        if (existingPid && Number.isInteger(existingPid)) {
          try {
            process.kill(existingPid, 0);
          } catch (killError) {
            if (killError.code === "ESRCH") {
              await fs.unlink(config.lockFile);
              return acquireProcessLock();
            }
          }
        }
      } catch {}

      throw new Error(
        "BOT がすでに別プロセスで起動中です。ターミナルを複数開いていないか確認してください。"
      );
    }
    throw error;
  }
}

function registerShutdownHandlers() {
  const cleanup = async () => {
    if (releaseLock) {
      await releaseLock();
      releaseLock = null;
    }
  };

  process.on("SIGINT", async () => {
    await cleanup();
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    await cleanup();
    process.exit(0);
  });

  process.on("exit", () => {
    if (config.lockFile) {
      fs.unlink(config.lockFile).catch(() => {});
    }
  });
}

async function startBot() {
  await acquireProcessLock();
  registerShutdownHandlers();
  await fs.mkdir(config.tempDir, { recursive: true });

  client.once("clientReady", async () => {
    await registerSlashCommands();
    updatePresence();
    console.log(`${client.user.tag} として起動しました。`);
  });

  client.on("error", (error) => {
    console.error("Discord client error", error);
  });

  client.on("messageCreate", handleMessage);
  client.on("interactionCreate", handleInteraction);

  try {
    await client.login(config.discordToken);
  } catch (error) {
    if (releaseLock) {
      await releaseLock();
      releaseLock = null;
    }
    throw error;
  }
}

module.exports = { startBot };
