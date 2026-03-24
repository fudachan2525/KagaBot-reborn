const fs = require("fs/promises");
const path = require("path");

async function ensureTempDir(tempDir) {
  await fs.mkdir(tempDir, { recursive: true });
}

function sanitizeFilename(name) {
  return name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80);
}

async function downloadPodcastPreview(previewUrl, tempDir, title) {
  await ensureTempDir(tempDir);
  const response = await fetch(previewUrl);

  if (!response.ok) {
    throw new Error(`プレビュー音声の取得に失敗しました: ${response.status}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  const filename = `${Date.now()}-${sanitizeFilename(title)}.mp3`;
  const filepath = path.join(tempDir, filename);
  await fs.writeFile(filepath, buffer);
  return filepath;
}

async function removeTempFile(filepath) {
  try {
    await fs.unlink(filepath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn("一時ファイルの削除に失敗しました。", error);
    }
  }
}

module.exports = {
  downloadPodcastPreview,
  removeTempFile
};
