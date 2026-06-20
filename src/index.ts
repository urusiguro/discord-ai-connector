import "dotenv/config";
import fs from "fs";
import path from "path";
import { Client, GatewayIntentBits, Events } from "discord.js";
import Anthropic from "@anthropic-ai/sdk";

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
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content }],
      tools: [
        { type: "web_search_20250305", name: "web_search" },
        { type: "web_fetch_20250910", name: "web_fetch" },
      ],
    });

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");

    await message.reply(text.slice(0, 2000));
  } catch (error) {
    console.error(error);
    await message.reply("エラーが発生しました。");
  }
});

discord.login(process.env.DISCORD_BOT_TOKEN);
