import { ZCODE_PROFILE } from "@agentherd/protocol";

export const QWEN_PROFILE = "qwen";
export type OwnerAgent = typeof ZCODE_PROFILE | typeof QWEN_PROFILE;

export function requiresOwnerRequest(id: string): id is OwnerAgent {
  return id === ZCODE_PROFILE || id === QWEN_PROFILE;
}

export function ownerAgentName(id: OwnerAgent): string {
  return id === ZCODE_PROFILE ? "ZCode" : "Qwen Code";
}
