// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a session's model is called when the Cyber Verification Program (CVP) is on for it (the Beta feature
// cvp-model-label, 4rtofl/Gasho.Epic#1069): 「Opus 5.5 CVP」, the same on the home screen's cards, the reply cards and
// the chat box's model picker, and what a pointer on it tells. gasho-daemon decides whether it is on (SessionInfo.cvp:
// for now the account's setting only; the state read from a refusal of the API, with its tier, comes with
// 4rtofl/Gasho.Epic#1080); the screen only shows it.
import type { SessionCvp, SessionInfo } from "@gasho/protocol";
import { CVP_MODEL_LABEL } from "@/lib/beta";
import { useBetaFeature } from "@/lib/store";

/** What is put after the model's name. */
export const CVP_MARK = "CVP";

/** A model's name as it is shown, and what a pointer on it tells (none without CVP). */
export interface CvpModelName {
  name: string;
  title?: string;
}

/** The tiers gasho-daemon tells (SessionCvp.tier, from 4rtofl/Gasho.Epic#1080 on). */
type CvpTier = "defense" | "red_team" | "specialized";

/** The tiers as the program names them. */
const TIER_NAMES: Record<CvpTier, string> = { defense: "Defense Access", red_team: "Red Team Access", specialized: "Specialized Access" };

/** A tier as the program names it ("Defense Access"); undefined for one this screen does not know. */
export const tierName = (tier: string): string | undefined => (Object.hasOwn(TIER_NAMES, tier) ? TIER_NAMES[tier as CvpTier] : undefined);

/**
 * What a pointer on the name tells: the tier where it is known (only from a refusal of the API, 4rtofl/Gasho.Epic#1080),
 * 「CVP（Defense Access）」; else where it was known from (for now, the account's setting).
 */
export function cvpTitle(cvp: SessionCvp): string {
  const tier = cvp.tier && tierName(cvp.tier);
  if (tier) return `${CVP_MARK}（${tier}）`;
  return cvp.source === "account" ? "アカウントの設定で CVP が有効" : "CVP が有効";
}

/**
 * The model's name with 「CVP」 after it, when CVP is on for the session (`cvp`, undefined while the Beta feature is
 * off): 「Opus 5.5 CVP」. Otherwise the name as it is: also for `enabled: false` (from 4rtofl/Gasho.Epic#1080 on, a
 * refusal that says CVP is not on, which goes before the account's setting).
 */
export function cvpModelName(name: string, cvp: SessionCvp | undefined): CvpModelName {
  if (!cvp?.enabled || !name) return { name };
  return { name: `${name} ${CVP_MARK}`, title: cvpTitle(cvp) };
}

/** The session's CVP to show: none while the Beta feature cvp-model-label is off, and for a session without it. */
export function useSessionCvp(s: Pick<SessionInfo, "cvp"> | undefined): SessionCvp | undefined {
  const shown = useBetaFeature(CVP_MODEL_LABEL);
  return shown && s?.cvp?.enabled ? s.cvp : undefined;
}
