import type { MessageRef, View } from "@agentherd/protocol";
import type { HerdDb } from "./change-log.ts";
import type { MailboxAct, StoredLetter } from "./mailbox-store.ts";

export type DeliveryState =
  | "queued"
  | "sending"
  | "retry"
  | "accepted"
  | "failed"
  | "uncertain"
  | "cancelled";
export interface DeliveryInfo {
  channel: string;
  status: DeliveryState;
  at: string;
  ref?: MessageRef;
  attempts?: number;
  nextAt?: string;
}
export interface MailboxMessage {
  members: number[];
  digest?: boolean;
  reminder?: { sourceId: string; revision: string; state: unknown; ids: string[] };
}

export interface DeliveryRecord extends DeliveryInfo, MailboxMessage {
  id: string;
  saved?: View;
}

/** Writes participate in the caller's transaction with the source or outbox row. */
export class MailboxProgress {
  private readonly db: HerdDb;
  constructor(db: HerdDb) {
    this.db = db;
  }

  capture(letters: readonly StoredLetter[], act: MailboxAct): void {
    const put = this.db.prepare(
      "INSERT INTO mailbox_actions(letter_id,act,status) VALUES(?,?,'pending')",
    );
    for (const l of letters) put.run(l.id, act);
  }

  pending(act: MailboxAct, limit: number): number[] {
    return this.db
      .prepare(
        "SELECT a.letter_id FROM mailbox_actions a JOIN mailbox_letters l ON l.id=a.letter_id JOIN mailbox_sources s ON s.id=l.source_id WHERE a.status='pending' AND a.act=? AND s.paused=0 ORDER BY a.letter_id LIMIT ?",
      )
      .all(act, limit)
      .map((r) => Number(r.letter_id));
  }

  claim(ids: readonly number[], claim: string, at: string): void {
    const q = this.db.prepare(
      "UPDATE mailbox_actions SET claim=?, claimed_at=?, status='filing' WHERE letter_id=? AND delivery_id IS NULL",
    );
    for (const id of ids) q.run(claim, at, id);
  }

  owned(id: number, claim: string): boolean {
    return (
      this.db
        .prepare(
          "SELECT 1 FROM mailbox_actions WHERE letter_id=? AND claim=? AND delivery_id IS NULL",
        )
        .get(id, claim) !== undefined
    );
  }

  release(ids: readonly number[], status: string): void {
    const q = this.db.prepare(
      "UPDATE mailbox_actions SET status=?,claim=NULL,claimed_at=NULL WHERE letter_id=? AND delivery_id IS NULL",
    );
    for (const id of ids) q.run(status, id);
  }

  stale(before: string): number[] {
    return this.db
      .prepare("SELECT letter_id FROM mailbox_actions WHERE status='filing' AND claimed_at <= ?")
      .all(before)
      .map((r) => Number(r.letter_id));
  }

  attach(message: DeliveryRecord): void {
    this.save(message);
    const q = this.db.prepare(
      "UPDATE mailbox_actions SET status='queued', delivery_id=?,claim=NULL,claimed_at=NULL WHERE letter_id=? AND delivery_id IS NULL",
    );
    for (const id of message.members) {
      if (!q.run(message.id, id).changes) throw new Error("letter already queued");
    }
  }

  get(id: string): DeliveryRecord | undefined {
    const r = this.db.prepare("SELECT info_json FROM mailbox_deliveries WHERE id=?").get(id);
    return r ? (JSON.parse(String(r.info_json)) as DeliveryRecord) : undefined;
  }

  reminder(sourceId: string): DeliveryRecord | undefined {
    const row = this.db
      .prepare(
        "SELECT info_json FROM mailbox_deliveries WHERE source_id=? ORDER BY updated_at DESC LIMIT 1",
      )
      .get(sourceId);
    return row ? (JSON.parse(String(row.info_json)) as DeliveryRecord) : undefined;
  }

  forLetter(id: number): DeliveryRecord | undefined {
    const r = this.db.prepare("SELECT delivery_id FROM mailbox_actions WHERE letter_id=?").get(id);
    return r?.delivery_id ? this.get(String(r.delivery_id)) : undefined;
  }

  save(record: DeliveryRecord): void {
    this.db
      .prepare(
        "INSERT OR REPLACE INTO mailbox_deliveries(id,channel,status,updated_at,info_json,source_id) VALUES(?,?,?,?,?,?)",
      )
      .run(
        record.id,
        record.channel,
        record.status,
        record.at,
        JSON.stringify(record),
        record.reminder?.sourceId ?? null,
      );
  }

  settle(record: DeliveryRecord): void {
    this.save(record);
    this.db
      .prepare("UPDATE mailbox_actions SET status=? WHERE delivery_id=?")
      .run(record.status, record.id);
    if (record.status === "accepted" && record.ref) {
      for (const id of record.members) {
        const row = this.db.prepare("SELECT ref_json FROM mailbox_letters WHERE id=?").get(id);
        if (row?.ref_json)
          this.db
            .prepare("UPDATE mailbox_letters SET ref_json=? WHERE id=?")
            .run(JSON.stringify({ ...JSON.parse(String(row.ref_json)), ref: record.ref }), id);
      }
    }
    if (record.status === "accepted" && record.digest) {
      const update = this.db.prepare("UPDATE mailbox_letters SET digested_at=? WHERE id=?");
      for (const id of record.members) update.run(record.at, id);
    }
  }

  resetDelivery(id: string): void {
    this.db.prepare("UPDATE mailbox_actions SET delivery_id=NULL WHERE delivery_id=?").run(id);
    this.db.prepare("DELETE FROM mailbox_deliveries WHERE id=?").run(id);
  }

  prune(): void {
    this.db
      .prepare(
        "DELETE FROM mailbox_actions WHERE letter_id NOT IN (SELECT id FROM mailbox_letters)",
      )
      .run();
    this.db
      .prepare(
        `DELETE FROM mailbox_deliveries WHERE status IN ('accepted','cancelled')
        AND id NOT IN (SELECT delivery_id FROM mailbox_actions WHERE delivery_id IS NOT NULL)
        AND id NOT IN (SELECT id FROM mailbox_deliveries WHERE source_id IS NOT NULL ORDER BY updated_at DESC LIMIT 100)`,
      )
      .run();
  }
}
