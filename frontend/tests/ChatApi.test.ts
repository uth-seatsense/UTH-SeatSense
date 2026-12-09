import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  sendChatMessage,
  saveAccessToken,
  clearAccessToken,
} from "../src/services/api.js";

afterEach(clearAccessToken);

describe("chat API", () => {
  it("posts authenticated real API requests and bounds history to the contract", async () => {
    saveAccessToken("test-chat-token");
    const response = { answer: "Xin chào", suggested_actions: [] };
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => response });
    vi.stubGlobal("fetch", fetchMock);
    const history = [
      { role: "system", content: "discard" },
      ...Array.from({ length: 12 }, (_, i) => ({
        role: i % 2 ? "assistant" : "user",
        content: `${i} ${"x".repeat(5000)}`,
        actions: [],
      })),
    ];
    expect(await sendChatMessage("  Xin chào  ", history)).toEqual(response);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/chat");
    expect(options.method).toBe("POST");
    expect(options.headers.Authorization).toBe("Bearer test-chat-token");
    const body = JSON.parse(options.body);
    expect(body.message).toBe("Xin chào");
    expect(body.history).toHaveLength(10);
    expect(body.history[0].content.startsWith("2 ")).toBe(true);
    expect(
      body.history.every(
        (item: { content: string }) => item.content.length <= 4000,
      ),
    ).toBe(true);
    expect(Object.keys(body.history[0])).toEqual(["role", "content"]);
  });

  it("preserves 429 status for the widget", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({ detail: { code: "chat_rate_limit_exceeded" } }),
      }),
    );
    await expect(sendChatMessage("Xin chào")).rejects.toBeInstanceOf(ApiError);
    await expect(sendChatMessage("Xin chào")).rejects.toMatchObject({
      status: 429,
    });
  });
});
