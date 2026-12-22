// Node only: drives the published, unmodified Irys server over stdio. Used by the
// tests and the benchmark so that "plain Irys" always means the real thing.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Blackboard } from "./board.ts";

export interface Irys {
  // The server's JSON replies are untyped.
  call(tool: string, args: Record<string, unknown>): Promise<any>;
  /** Save a board where the server will look for it. */
  write(bb: Blackboard): void;
}

/** `server` defaults to the published package; pass a path to run another build. */
export async function withIrys<T>(run: (irys: Irys) => Promise<T>, server = createRequire(import.meta.url).resolve("@iqidis/blackboard-mcp")): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "stillcovered-"));
  const child = spawn(process.execPath, [server], {
    cwd: dir, stdio: ["pipe", "pipe", "ignore"],
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, BLACKBOARD_MCP_OUTPUT: "json" },
  });
  const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  child.on("exit", () => { for (const w of waiting.values()) w.fail(new Error("The Irys server stopped")); });
  createInterface({ input: child.stdout }).on("line", (line) => {
    const m = JSON.parse(line);
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w?.fail(new Error(m.error.message));
    else w?.ok(m.result);
  });
  let id = 0;
  const send = (method: string, params: unknown) =>
    new Promise<any>((ok, fail) => {
      waiting.set(++id, { ok, fail });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  try {
    await send("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "stillcovered", version: "0.1.0" } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    return await run({
      async call(name, args) {
        const r = await send("tools/call", { name, arguments: args });
        const body = JSON.parse(r.content[0].text);
        if (r.isError || body.error) throw new Error(body.error ?? r.content[0].text);
        return body;
      },
      write(bb) {
        mkdirSync(join(dir, ".blackboard", bb.id), { recursive: true });
        writeFileSync(join(dir, ".blackboard", bb.id, "state.json"), JSON.stringify(bb));
      },
    });
  } finally {
    waiting.clear();
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
}
