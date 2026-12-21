import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Host, secretFile } from "@agentherd/host";
import type { Item } from "@agentherd/protocol";
import { expect, it } from "vitest";
import type { Inbox, Store } from "../../../packages/core/src/index.ts";
import { itemActionsFromPet } from "../src/renderer/src/tasks.ts";
import { NoticeWatch } from "../src/shared/pet-notify.ts";
import { ApproveKey } from "../src/shared/pet-shortcuts.ts";

it("task details, notifications and the shortcut respect a local card's actions", async () => {
  const home = mkdtempSync(join(tmpdir(), "ah-approval-"));
  const host = new Host({
    home,
    userHome: home,
    env: {},
    secrets: secretFile(home),
    profiles: () => [],
    createChannel: () => {
      throw new Error("No bot expected");
    },
  });
  try {
    await host.start();
    const { herd } = host as unknown as { herd: { ctx: { inbox: Inbox }; store: Store } };
    const answers: string[] = [];
    const add = async (id: string, restricted: boolean) => {
      const item: Item = {
        id,
        sessionId: id,
        profileId: "mock",
        cwd: home,
        kind: "permission",
        state: "open",
        createdAt: new Date().toISOString(),
        title: id,
        body: id,
        risk: "medium",
      };
      herd.store.insertItem(item);
      await herd.ctx.inbox.add(
        item,
        {
          answer: (answer) => {
            answers.push(`${id}:${answer}`);
            return true;
          },
        },
        "no rule matched",
        undefined,
        restricted,
      );
    };
    const key = new ApproveKey();
    const watch = new NoticeWatch();
    watch.next(host.pet());
    await add("restricted", true);
    const single = host.pet();
    const [notice] = watch.next(single);
    expect(notice.title).toContain("等你确认");
    expect(notice.options?.map((o) => o.action)).toEqual(["deny", "skip"]);
    expect(itemActionsFromPet(single, "restricted")?.options).toEqual(notice.options);
    expect(key.press(single, 0)).toEqual({ kind: "none" });
    expect(key.press(single, 1)).toEqual({ kind: "none" });
    await expect(host.petPress("restricted", "allow")).rejects.toThrow();
    await add("ordinary", false);
    const mixed = host.pet();
    expect(itemActionsFromPet(mixed, "restricted")?.options).toEqual(notice.options);
    expect(watch.next(mixed)[0].options?.map((o) => o.action)).toEqual(["skip-all"]);
    expect(key.press(mixed, 2)).toMatchObject({ kind: "arm", approval: { target: "ordinary" } });
    const second = key.press(mixed, 3);
    if (second.kind !== "allow") throw new Error("Expected the ordinary request");
    await host.petPress(second.approval.target, "allow");
    expect(answers).toEqual(["ordinary:allow"]);
    expect(key.press(host.pet(), 4)).toEqual({ kind: "none" });
    await host.petPress(notice.target ?? "", notice.options?.[0]?.action ?? "");
    expect(answers).toEqual(["ordinary:allow", "restricted:deny"]);
    expect(host.pet().pending).toEqual([]);
  } finally {
    await host.stop();
    rmSync(home, { recursive: true, force: true });
  }
});
