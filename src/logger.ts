import fs from "fs";
import path from "path";

const LOG_DIR = path.join(__dirname, "../logs");

export function writeLog(entry: {
  server: string;
  channel: string;
  user: string;
  question: string;
  answer: string;
  inputTokens: number;
  outputTokens: number;
}) {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

  const now = new Date();
  const date = now.toISOString().split("T")[0];
  const time = now.toTimeString().split(" ")[0];
  const file = path.join(LOG_DIR, `chat-${date}.md`);

  const log = `## ${time}

**Server**: ${entry.server}
**Channel**: ${entry.channel}
**User**: ${entry.user}
**Tokens**: input ${entry.inputTokens} / output ${entry.outputTokens}

> ${entry.question}

${entry.answer}

---

`;

  fs.appendFileSync(file, log);
}
