import "dotenv/config";
import fs from "fs";
import path from "path";
import { Client, GatewayIntentBits, Events, EmbedBuilder } from "discord.js";
import Anthropic from "@anthropic-ai/sdk";
import { writeLog } from "./logger";

const PID_FILE = path.join(__dirname, "../bot.pid");
const SYSTEM_PROMPT = fs.readFileSync(path.join(__dirname, "../src/system-prompt.txt"), "utf-8").trim();

if (fs.existsSync(PID_FILE)) {
  const pid = parseInt(fs.readFileSync(PID_FILE, "utf-8").trim());
  try {
    process.kill(pid, 0);
    console.error(`既に起動中です (PID: ${pid})`);
    process.exit(1);
  } catch {
    fs.unlinkSync(PID_FILE);
  }
}

fs.writeFileSync(PID_FILE, String(process.pid));

const cleanup = () => {
  if (fs.existsSync(PID_FILE)) fs.unlinkSync(PID_FILE);
  process.exit();
};
process.on("exit", cleanup);
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);

const discord = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const anthropic = new Anthropic();

discord.once(Events.ClientReady, (client) => {
  console.log(`Ready! Logged in as ${client.user.tag}`);
});

discord.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;
  if (!discord.user || !message.mentions.has(discord.user)) return;

  const content = message.content
    .replace(`<@${discord.user.id}>`, "")
    .trim();

  if (!content) return;

  await message.channel.sendTyping();

  try {
    const history = await message.channel.messages.fetch({ limit: 11 });
    const sorted = [...history.values()]
      .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
      .slice(0, -1);

    const messages: Anthropic.MessageParam[] = [];
    for (const msg of sorted) {
      const text = msg.content.replace(/<@!?\d+>/g, "").trim();
      if (!text) continue;
      const role = msg.author.id === discord.user!.id ? "assistant" as const : "user" as const;
      if (messages.length > 0 && messages[messages.length - 1].role === role) {
        messages[messages.length - 1].content += "\n" + text;
      } else {
        messages.push({ role, content: text });
      }
    }

    if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
      messages.push({ role: "user", content });
    }
    if (messages[0]?.role === "assistant") {
      messages.shift();
    }

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages,
      tools: [
        { type: "web_search_20250305", name: "web_search" },
        { type: "web_fetch_20250910", name: "web_fetch" },
      ],
    });

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");

    const urlPattern = /https?:\/\/[^\s)]+/g;
    const urls = text.match(urlPattern) || [];
    const body = text.replace(urlPattern, "").replace(/[→👉]\s*/g, "").trim();

    if (urls.length > 0) {
      const embed = new EmbedBuilder()
        .setDescription(urls.map((url) => `[${new URL(url).hostname}](${url})`).join("\n"));
      const reply = await message.reply({ content: body.slice(0, 2000), embeds: [embed] });
      await reply.suppressEmbeds(true);
    } else {
      await message.reply(body.slice(0, 2000));
    }

    writeLog({
      server: message.guild?.name ?? "DM",
      channel: "channel" in message && "name" in message.channel ? (message.channel as { name: string }).name : "unknown",
      user: message.author.displayName,
      question: content,
      answer: body,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    });
  } catch (error) {
    console.error(error);
    await message.reply("エラーが発生しました。");
  }
});

discord.login(process.env.DISCORD_BOT_TOKEN);
