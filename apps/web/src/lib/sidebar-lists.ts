// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// What the lists of the sidebar are made of: the sessions and the worktrees it shows, and the categories a grouping puts
// the worktrees in. Gasho's own groupings make categories (grouping-*.ts), and so do the trees of plugins
// (session-list.ts, worktree-groupings.ts).
import type { GitHubRepo, MachineInfo, SessionInfo, SessionStatus } from "@gasho/protocol";

/** A worktree of a working server, as the sidebar and its tabs know it. */
export interface WorktreeInfo {
  /** Its top folder on the working server. For sessions in a folder outside a repository, that folder. */
  path: string;
  /** The branch checked out. Absent when HEAD is detached, outside a repository, and from an older gasho-daemon. */
  branch?: string;
  /** The folder of its repository: of the main worktree, which all the repository's worktrees share. Absent outside one. */
  repo?: string;
  /** Its repository on GitHub, if it is there. */
  github?: GitHubRepo;
  /**
   * Gasho's sessions in it, in the order of their tabs. None for a worktree the sidebar keeps once its sessions are gone,
   * and for a worktree of a registered repository that has none.
   */
  sessions: SessionInfo[];
}

/** A worktree as the sidebar knows it, for a list of its sessions in categories (P17). */
export interface SessionListWorktree extends WorktreeInfo {
  /** Gasho's name for it, unique among all working servers: what a category's `launch` names it by. */
  key: string;
  machine: MachineInfo;
  /** Its repository's name, as Gasho shows it: its GitHub repository's, or its folder's. Absent outside a repository. */
  repoName?: string;
  /** A worktree of a repository registered with its working server (it may have no session). */
  registered: boolean;
}

/** A session the sidebar shows, with what categories are made of (P17). */
export interface SessionListSession {
  machine: MachineInfo;
  session: SessionInfo;
  /** The key of its worktree (SessionListWorktree.key). */
  worktree: string;
  /** When it was last used (ms since the epoch): its latest activity, or its start. What "最後に使った順" counts. */
  lastUsed: number;
}

/** What a list of the sidebar's sessions in categories is made from (P17). */
export interface SessionListContext {
  machines: MachineInfo[];
  /** The sessions Gasho shows, of all working servers: the one used last first. */
  sessions: SessionListSession[];
  /** The worktrees those sessions are in, and the other worktrees of the repositories registered with each working server. */
  worktrees: SessionListWorktree[];
}

/**
 * A worktree as the sidebar lists it, for a grouping of the sidebar's worktrees (P18): with the state its row's dot shows
 * and when it was last used.
 */
export interface WorktreeListWorktree extends SessionListWorktree {
  /**
   * The state its row's dot shows: the most pressing of its sessions' (waiting, then busy, then idle). "unknown" while its
   * working server is offline, and for a worktree without sessions.
   */
  status: SessionStatus;
  /** When the session of it used last was (ms since the epoch), as "最後に使った順" counts it. Absent without sessions. */
  lastUsed?: number;
}

/** What a grouping of the sidebar's worktrees is made from (P18). */
export interface WorktreeListContext {
  machines: MachineInfo[];
  /**
   * The worktrees the sidebar lists, narrowed to the repositories picked there: those of the sessions, the one used last
   * first; then the other worktrees of the repositories registered with each working server; then those this browser
   * keeps once their sessions are gone.
   */
  worktrees: WorktreeListWorktree[];
}

/** A worktree in a category of the sidebar (P18). */
export interface WorktreeCategoryItem {
  /** WorktreeListWorktree.key */
  key: string;
  /**
   * The smaller line under its name. Absent: Gasho's own (its repository's name, and its working server's when there are
   * several); "": none.
   */
  description?: string;
}

/** The repository a category of the sidebar's worktrees stands for (P18). */
export interface WorktreeCategoryRepo {
  /** The working server (machine id). */
  machine: string;
  /** The repository's folder (of its main worktree), as WorktreeListWorktree.repo and RegisteredRepo.path name it. */
  path: string;
}

/** A category of the sidebar's worktrees (P18): a heading, which folds, and the worktrees under it. */
export interface WorktreeCategory {
  /**
   * Unique among the categories, and the same whenever they are drawn: Gasho keeps the order the person dragged them
   * into, and which are folded, by it.
   */
  id: string;
  title: string;
  /** Dimmer text after the title (the working server's name, when there are several). */
  description?: string;
  /** Shown on hover over the heading. */
  hint?: string;
  /** The key of the worktree whose folder the "＋" at the right of the heading starts a session in. No "＋" without it. */
  launch?: string;
  /**
   * The repository the category stands for: its working server and its folder (WorktreeListWorktree.repo). Only with it
   * does a right-click (a long press on a touch screen) on the heading open a menu, which takes the repository off the
   * working server's registered ones. Leave it out of a category that is no repository's (「作業中」, 「リポジトリの外」).
   */
  repo?: WorktreeCategoryRepo;
  /** In the order they show by default (the person can drag them into another). */
  worktrees: WorktreeCategoryItem[];
}

/** A worktree's row the person dropped in another category of a grouping (P18). */
export interface WorktreeMove {
  /** WorktreeListWorktree.key */
  worktree: string;
  /** The id of the category it showed in; null: the one Gasho adds at the end ("その他"). */
  from: string | null;
  /** The id of the category it was dropped in; null: "その他". */
  to: string | null;
  /** Where it was dropped among the worktrees that category shows, from 0 (Gasho keeps that order itself). */
  index: number;
}
