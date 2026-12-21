import { ZCODE_PROFILE } from "@agentherd/protocol";

export const QWEN_PROFILE = "qwen";
export const OMP_PROFILE = "omp";
export type OwnerAgent = typeof ZCODE_PROFILE | typeof QWEN_PROFILE | typeof OMP_PROFILE;

export function requiresOwnerRequest(id: string): id is OwnerAgent {
  return id === ZCODE_PROFILE || id === QWEN_PROFILE || id === OMP_PROFILE;
}

export function ownerAgentName(id: OwnerAgent): string {
  if (id === OMP_PROFILE) return "Oh My Pi";
  return id === ZCODE_PROFILE ? "ZCode" : "Qwen Code";
}
