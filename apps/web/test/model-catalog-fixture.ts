// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The models Claude Code 2.1.353 offered an account of the Cyber Verification Program on 2026-12-20 (its initialize
// reply's `models`, 4rtofl/Gasho.Epic#1159), as gasho-daemon sends them (CatalogModel). Nothing of the account is in it.
import type { CatalogModel, EffortLevel } from "@gasho/protocol";

const ALL: EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];

export const CATALOG: CatalogModel[] = [
  { value: "default", resolvedModel: "claude-opus-5-5", displayName: "Default (recommended)", description: "Opus 5.5 · For complex work and everyday tasks", effortLevels: ALL, fast: true },
  { value: "opus", resolvedModel: "claude-opus-5-5", displayName: "Opus 5.5", description: "For complex work and everyday tasks", effortLevels: ALL, fast: true },
  { value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable 5.2", description: "For your toughest challenges", effortLevels: ALL, fast: true },
  { value: "sonnet", resolvedModel: "claude-sonnet-5-5", displayName: "Sonnet 5.5", description: "Most efficient for simpler tasks", effortLevels: ALL },
  { value: "haiku", resolvedModel: "claude-haiku-5-5", displayName: "Haiku 5.5", description: "Fastest for quick answers", effortLevels: ALL },
  { value: "claude-fable-5-1", resolvedModel: "claude-fable-5-1", displayName: "Fable 5.1", description: "For your toughest challenges", overflow: true, effortLevels: ALL },
  { value: "claude-haiku-4-5-20251001", resolvedModel: "claude-haiku-4-5-20251001", displayName: "Haiku 4.5", description: "Fastest for quick answers", overflow: true },
  { value: "claude-sonnet-5", resolvedModel: "claude-sonnet-5", displayName: "Sonnet 5", description: "Most efficient for simpler tasks", overflow: true, effortLevels: ALL },
  { value: "claude-opus-5", resolvedModel: "claude-opus-5", displayName: "Opus 5", description: "For complex work and everyday tasks", overflow: true, effortLevels: ALL, fast: true },
  { value: "claude-fable-5", resolvedModel: "claude-fable-5", displayName: "Fable 5", description: "For your toughest challenges", overflow: true, effortLevels: ALL },
  { value: "claude-opus-4-8", resolvedModel: "claude-opus-4-8", displayName: "Opus 4.8", description: "For complex work and everyday tasks", overflow: true, effortLevels: ALL, fast: true },
  { value: "claude-opus-4-7", resolvedModel: "claude-opus-4-7", displayName: "Opus 4.7", description: "For complex work and everyday tasks", overflow: true, effortLevels: ALL },
  { value: "claude-opus-4-6", resolvedModel: "claude-opus-4-6", displayName: "Opus 4.6", description: "For complex work and everyday tasks", overflow: true, effortLevels: ["low", "medium", "high", "max"] },
  { value: "claude-mythos-5-2", resolvedModel: "claude-mythos-5-2", displayName: "Mythos 5.2", description: "", overflow: true, effortLevels: ALL, fast: true },
  { value: "claude-mythos-5-1", resolvedModel: "claude-mythos-5-1", displayName: "Mythos 5.1", description: "", overflow: true, effortLevels: ALL },
];
