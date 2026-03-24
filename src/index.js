require("dotenv/config");

const { startBot } = require("./bot");

startBot().catch((error) => {
  console.error("BOT の起動に失敗しました。", error);
  process.exit(1);
});
