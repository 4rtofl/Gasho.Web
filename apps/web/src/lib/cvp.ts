// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What a session's model is called when the Cyber Verification Program (CVP) is on for it (the Beta feature
// cvp-model-label, 4rtofl/Gasho.Epic#1069): 「Opus 5.5 CVP」, the same on the home screen's cards, the reply cards and
// the chat box's model picker (each of its models), and what a pointer on it tells. Only Opus, Sonnet and Mythos get
// it: the program's mark (Defense Access) is on those models only, not on Fable or Haiku, so the screen decides by the
// model's name, and the mark follows the model when the session switches it. gasho-daemon decides whether it is on (SessionInfo.cvp:
// for now the account's setting only; the state read from a refusal of the API, with its tier, comes with
// 4rtofl/Gasho.Epic#1080); the screen only shows it.
import type { SessionCvp, SessionInfo } from "@gasho/protocol";
import type { PromptModel } from "@/components/ui/prompt-input";
import { CVP_MODEL_LABEL } from "@/lib/beta";
import { useBetaFeature } from "@/lib/store";

/** What is put after the model's name. */
export const CVP_MARK = "CVP";

/** A model's name as it is shown, and what a pointer on it tells (none without CVP). */
export interface CvpModelName {
  name: string;
  title?: string;
}

/**
 * The models the program covers, by the name Claude Code gives them (「Opus 5.5」, 「Sonnet 5.5」, 「Mythos 5.2」): one
 * that begins with Opus, Sonnet or Mythos, in any case. Not Fable, Haiku, nor any other.
 */
const CVP_MODELS = /^(opus|sonnet|mythos)\b/i;

/** Whether CVP covers the model named `name` (only Opus, Sonnet and Mythos). */
export const cvpCovers = (name: string): boolean => CVP_MODELS.test(name.trim());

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
 * off) and covers the model (Opus, Sonnet and Mythos): 「Opus 5.5 CVP」. Otherwise the name as it is: also for Fable
 * 5.2 and Haiku 5.5, and for `enabled: false` (from 4rtofl/Gasho.Epic#1080 on, a refusal that says CVP is not on,
 * which goes before the account's setting).
 */
export function cvpModelName(name: string, cvp: SessionCvp | undefined): CvpModelName {
  if (!cvp?.enabled || !name || !cvpCovers(name)) return { name };
  return { name: `${name} ${CVP_MARK}`, title: cvpTitle(cvp) };
}

/** The picker's default, named by the model it stands for (views/session.tsx): 「既定（Sonnet 5.5）」. */
const DEFAULT_OPTION = /^既定（(.+)）$/;

/**
 * The model picker's models, each with 「CVP」 after its model's name where CVP is on for the session and covers the
 * model: 「Opus 5.5 CVP」, and for the default, by the model it stands for, 「既定（Sonnet 5.5 CVP）」 (as Gasho.GPUI
 * shows it). None for a default whose model is not known (「既定」). The same ones while CVP is not on.
 */
export function cvpModelOptions(models: PromptModel[], cvp: SessionCvp | undefined): PromptModel[] {
  if (!cvp?.enabled) return models;
  const title = cvpTitle(cvp);
  return models.map((m) => {
    const inner = DEFAULT_OPTION.exec(m.name)?.[1];
    if (inner !== undefined) return cvpCovers(inner) ? { ...m, name: `既定（${inner} ${CVP_MARK}）`, mark: { title } } : m;
    return cvpCovers(m.name) ? { ...m, mark: { text: CVP_MARK, title } } : m;
  });
}

/** The session's CVP to show: none while the Beta feature cvp-model-label is off, and for a session without it. */
export function useSessionCvp(s: Pick<SessionInfo, "cvp"> | undefined): SessionCvp | undefined {
  const shown = useBetaFeature(CVP_MODEL_LABEL);
  return shown && s?.cvp?.enabled ? s.cvp : undefined;
}
