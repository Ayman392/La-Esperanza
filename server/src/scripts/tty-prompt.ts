import { createInterface } from "node:readline/promises";

export async function promptText(label: string): Promise<string> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question(label);
    return answer.trim();
  } finally {
    rl.close();
  }
}

/**
 * Reads a password from an interactive TTY without echoing characters.
 * Refuses non-TTY stdin so passwords are never piped from shell history.
 */
export async function promptHiddenPassword(label: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error(
      "Interactive terminal (TTY) is required for hidden password entry",
    );
  }

  return new Promise<string>((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let value = "";

    const cleanup = () => {
      stdin.removeListener("data", onData);
      if (stdin.isTTY) {
        stdin.setRawMode(false);
      }
      stdin.pause();
    };

    const onData = (chunk: Buffer) => {
      const input = chunk.toString("utf8");

      for (const ch of input) {
        if (ch === "\u0003") {
          // Ctrl+C
          cleanup();
          stdout.write("\n");
          reject(new Error("Cancelled by user"));
          return;
        }

        if (ch === "\r" || ch === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }

        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
          continue;
        }

        value += ch;
      }
    };

    stdout.write(label);
    stdin.resume();
    stdin.setRawMode(true);
    stdin.on("data", onData);
  });
}
