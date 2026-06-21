import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  type Message,
} from "discord.js";
import { writeLog } from "./logger";

const PID_FILE = path.join(__dirname, "../bot.pid");
// __dirnameはdist/なので、../src/でソースツリーに到達する
const SYSTEM_PROMPT = fs.readFileSync(path.join(__dirname, "../src/system-prompt.txt"), "utf-8").trim();

const ensureSingleInstance = () => {
  if (fs.existsSync(PID_FILE)) {
    const pid = parseInt(fs.readFileSync(PID_FILE, "utf-8").trim(), 10);
    let alive = false;
    try {
      process.kill(pid, 0);
      // /procのcmdlineはNULL区切り
      const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf-8").replace(/\0/g, " ");
      alive = cmdline.includes("dist/index");
    } catch {}
    if (alive) {
      console.error(`既に起動中です (PID: ${pid})`);
      process.exit(1);
    }
    fs.unlinkSync(PID_FILE);
  }
  fs.writeFileSync(PID_FILE, String(process.pid));

  const cleanup = () => {
    if (fs.existsSync(PID_FILE)) fs.unlinkSync(PID_FILE);
  };
  process.on("exit", cleanup);
  process.on("SIGINT", () => {
    cleanup();
    process.exit();
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit();
  });
};

ensureSingleInstance();

const discord = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

const anthropic = new Anthropic();
const channelLocks = new Map<string, Promise<void>>();

discord.once(Events.ClientReady, (client) => {
  console.log(`Ready! Logged in as ${client.user.tag}`);
});

const buildMessages = async (message: Message, botId: string, userQuery: string): Promise<Anthropic.MessageParam[]> => {
  const history = await message.channel.messages.fetch({ limit: 11 });
  const recentMessages = [...history.values()]
    // トリガーメッセージ自体は除外（リクエストとして別途渡す）
    .filter((m) => m.id !== message.id)
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  const contextLines: string[] = [];
  for (const msg of recentMessages) {
    // メンションとBot脚注（Discord -# 小文字構文）を除去
    const text = msg.content
      .replace(/<@!?\d+>/g, "")
      .replace(/^-# ※.+$/gm, "")
      .trim();
    if (!text) continue;
    const name = msg.author.id === botId ? "Bot" : msg.author.displayName;
    contextLines.push(`${name}: ${text}`);
  }

  if (contextLines.length > 0) {
    return [
      { role: "user", content: `[直近の会話コンテキスト]\n${contextLines.join("\n")}\n\n[リクエスト]\n${userQuery}` },
    ];
  }
  return [{ role: "user", content: userQuery }];
};

const parseResponse = (content: Anthropic.ContentBlock[]) => {
  const text = content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");

  const URL_PATTERN = /https?:\/\/[^\s)]+/g;
  const urls = (text.match(URL_PATTERN) || []).filter((url) => URL.canParse(url));
  // ClaudeはURLの前に矢印絵文字を付けがち。URL抽出後に除去
  const body = text
    .replace(URL_PATTERN, "")
    .replace(/[→👉]\s*/gu, "")
    .trim();

  return { body, urls };
};

const sendReply = async (message: Message, body: string, urls: string[]) => {
  const feedbackRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`feedback_bad:${Date.now()}`).setEmoji("👎").setStyle(ButtonStyle.Secondary),
  );

  const options: { content: string; embeds?: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] } = {
    content: (body || "参考リンク:").slice(0, 2000),
    components: [feedbackRow],
  };

  if (urls.length > 0) {
    options.embeds = [
      new EmbedBuilder().setDescription(urls.map((url) => `[${new URL(url).hostname}](${url})`).join("\n")),
    ];
  }

  const reply = await message.reply(options);

  setTimeout(() => {
    reply.edit({ components: [] }).catch(() => {});
  }, 20_000);

  return reply;
};

discord.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;
  if (!discord.user || !message.mentions.has(discord.user)) return;

  const userQuery = message.content.replace(new RegExp(`<@!?${discord.user.id}>`, "g"), "").trim();

  if (!userQuery) return;

  const channelId = message.channelId;
  const prev = channelLocks.get(channelId) ?? Promise.resolve();
  const current = prev.then(async () => {
    const typingInterval = setInterval(() => message.channel.sendTyping().catch(() => {}), 8_000);
    await message.channel.sendTyping();

    try {
      // biome-ignore lint/style/noNonNullAssertion: 137行目のガードで確認済み
      const messages = await buildMessages(message, discord.user!.id, userQuery);

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        system: SYSTEM_PROMPT,
        messages,
        tools: [
          { type: "web_search_20250305", name: "web_search" },
          { type: "web_fetch_20250910", name: "web_fetch" },
        ],
      });

      const { body, urls } = parseResponse(response.content);
      await sendReply(message, body, urls);

      writeLog({
        server: message.guild?.name ?? "DM",
        user: message.author.displayName,
        question: userQuery,
        answer: body,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      });
    } catch (error) {
      console.error(error);
      await message.reply("エラーが発生しました。").catch(() => {});
    } finally {
      clearInterval(typingInterval);
    }
  });
  channelLocks.set(
    channelId,
    current.then(
      () => {},
      () => {},
    ),
  );
});

discord.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton()) return;
  if (!interaction.customId.startsWith("feedback_bad:")) return;

  await interaction.deferUpdate();

  const original = interaction.message;
  await original.edit({
    content: `${original.content}\n-# ※このやり取りはうるしに文句を言いました`,
    components: [],
  });

  writeLog({
    server: original.guild?.name ?? "DM",
    user: interaction.user.displayName,
    question: "(Bad feedback)",
    answer: original.content,
    inputTokens: 0,
    outputTokens: 0,
  });
});

discord.login(process.env.DISCORD_BOT_TOKEN).catch((err) => {
  console.error("Login failed:", err);
  process.exit(1);
});
