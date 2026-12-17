import assert from "node:assert/strict";
import { withAuthRetry } from "./retry";
import { SourceError } from "./errors";

const authError = () => new SourceError("challenge", "AUTH_ERROR");
const networkError = () => new SourceError("offline", "NETWORK_ERROR");

async function run() {
  // A refusal is retried once: the ladder's whole job
  {
    let attempts = 0;
    const result = await withAuthRetry(
      async (attempt) => {
        attempts += 1;
        if (attempt === 0) throw authError();
        return "ok";
      },
      { tag: "check", maxRetries: 1 },
    );
    assert.equal(result, "ok");
    assert.equal(attempts, 2);
  }

  // Any other failure is final: no second request, same error out
  for (const make of [networkError, () => new SourceError("video", "VIDEO_ERROR")]) {
    let attempts = 0;
    await assert.rejects(
      withAuthRetry(
        async () => {
          attempts += 1;
          throw make();
        },
        { tag: "check", maxRetries: 2 },
      ),
      (error: unknown) => (error as { type?: string }).type === make().type,
    );
    assert.equal(attempts, 1);
  }

  // Exhausted retries surface the last refusal
  {
    let attempts = 0;
    const failure = await withAuthRetry(
      async () => {
        attempts += 1;
        throw authError();
      },
      { tag: "check", maxRetries: 1 },
    ).catch((error: unknown) => error);
    assert.equal(attempts, 2);
    assert.equal((failure as { type?: string }).type, "AUTH_ERROR");
  }

  // Cancelling before an attempt stops the ladder without touching the network
  {
    const controller = new AbortController();
    controller.abort();
    let attempts = 0;
    await assert.rejects(
      withAuthRetry(
        async () => {
          attempts += 1;
          return "never";
        },
        { tag: "check", maxRetries: 2, signal: controller.signal },
      ),
      (error: unknown) => (error as { name?: string }).name === "AbortError",
    );
    assert.equal(attempts, 0);
  }

  // maxRetries 0 disables the ladder entirely
  {
    let attempts = 0;
    await assert.rejects(
      withAuthRetry(
        async () => {
          attempts += 1;
          throw authError();
        },
        { tag: "check", maxRetries: 0 },
      ),
      (error: unknown) => (error as { type?: string }).type === "AUTH_ERROR",
    );
    assert.equal(attempts, 1);
  }

  console.log("auth ladder ok");
}

await run();
