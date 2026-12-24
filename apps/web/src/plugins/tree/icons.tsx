// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Gasho's icons, by the names a plugin's tree gives them (icon-names.ts): Lucide's, and the marks of the agents. A name
// not here draws nothing.
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Ban,
  Bell,
  BookOpen,
  Bot,
  Box,
  Bug,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronUp,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleMinus,
  CirclePlay,
  CircleSlash,
  CircleX,
  Clipboard,
  Clock,
  Code,
  Container,
  Copy,
  Dot,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileDiff,
  FileText,
  Filter,
  Flag,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderX,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  GitPullRequestArrow,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Globe,
  Hand,
  Heart,
  History,
  Hourglass,
  House,
  Image,
  Info,
  Link,
  List,
  ListChecks,
  ListOrdered,
  LoaderCircle,
  Lock,
  LockOpen,
  MessageCircle,
  MessageSquare,
  MessageSquarePlus,
  MessageSquareReply,
  MessageSquareText,
  MessagesSquare,
  Minus,
  Moon,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Search,
  Send,
  Server,
  Settings,
  Settings2,
  SmilePlus,
  Sparkles,
  Square,
  SquareArrowRight,
  SquareDot,
  SquareKanban,
  SquareMinus,
  SquarePen,
  SquarePlus,
  SquareTerminal,
  Star,
  Table2,
  Tag,
  Terminal,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  User,
  UserMinus,
  UserPlus,
  UserRound,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useContext, type SVGProps } from "react";
import type { PluginIcon } from "@gasho/protocol";
import { AgentMark } from "@/components/agent-mark";
import { cn } from "@/lib/utils";
import { MARK_NAMES, OTHER_NAMES, type LucideName } from "./icon-names";
import { TONE_ICON } from "./looks";
import { Scope } from "./scope";

const LUCIDE: Record<LucideName, LucideIcon> = {
  archive: Archive,
  "arrow-down": ArrowDown,
  "arrow-left": ArrowLeft,
  "arrow-right": ArrowRight,
  "arrow-up": ArrowUp,
  "arrow-up-down": ArrowUpDown,
  ban: Ban,
  bell: Bell,
  "book-open": BookOpen,
  bot: Bot,
  box: Box,
  bug: Bug,
  calendar: Calendar,
  check: Check,
  "chevron-down": ChevronDown,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "chevron-up": ChevronUp,
  "chevrons-down-up": ChevronsDownUp,
  "chevrons-up-down": ChevronsUpDown,
  circle: Circle,
  "circle-alert": CircleAlert,
  "circle-check": CircleCheck,
  "circle-dashed": CircleDashed,
  "circle-dot": CircleDot,
  "circle-minus": CircleMinus,
  "circle-play": CirclePlay,
  "circle-slash": CircleSlash,
  "circle-x": CircleX,
  clipboard: Clipboard,
  clock: Clock,
  code: Code,
  container: Container,
  copy: Copy,
  dot: Dot,
  download: Download,
  ellipsis: Ellipsis,
  "external-link": ExternalLink,
  eye: Eye,
  "eye-off": EyeOff,
  file: File,
  "file-diff": FileDiff,
  "file-text": FileText,
  filter: Filter,
  flag: Flag,
  folder: Folder,
  "folder-git-2": FolderGit2,
  "folder-open": FolderOpen,
  "folder-x": FolderX,
  "git-branch": GitBranch,
  "git-commit": GitCommitHorizontal,
  "git-merge": GitMerge,
  "git-pull-request": GitPullRequest,
  "git-pull-request-arrow": GitPullRequestArrow,
  "git-pull-request-closed": GitPullRequestClosed,
  "git-pull-request-draft": GitPullRequestDraft,
  globe: Globe,
  hand: Hand,
  heart: Heart,
  history: History,
  home: House,
  hourglass: Hourglass,
  image: Image,
  info: Info,
  link: Link,
  list: List,
  "list-checks": ListChecks,
  "list-ordered": ListOrdered,
  "loader-circle": LoaderCircle,
  lock: Lock,
  "lock-open": LockOpen,
  "message-circle": MessageCircle,
  "message-square": MessageSquare,
  "message-square-plus": MessageSquarePlus,
  "message-square-reply": MessageSquareReply,
  "message-square-text": MessageSquareText,
  "messages-square": MessagesSquare,
  minus: Minus,
  moon: Moon,
  pause: Pause,
  pencil: Pencil,
  pin: Pin,
  "pin-off": PinOff,
  play: Play,
  plus: Plus,
  "refresh-cw": RefreshCw,
  "rotate-ccw": RotateCcw,
  "scan-search": ScanSearch,
  search: Search,
  send: Send,
  server: Server,
  settings: Settings,
  "settings-2": Settings2,
  "smile-plus": SmilePlus,
  sparkles: Sparkles,
  square: Square,
  "square-arrow-right": SquareArrowRight,
  "square-dot": SquareDot,
  "square-kanban": SquareKanban,
  "square-minus": SquareMinus,
  "square-pen": SquarePen,
  "square-plus": SquarePlus,
  "square-terminal": SquareTerminal,
  star: Star,
  "table-2": Table2,
  tag: Tag,
  terminal: Terminal,
  "trash-2": Trash2,
  "triangle-alert": TriangleAlert,
  "undo-2": Undo2,
  upload: Upload,
  user: User,
  "user-minus": UserMinus,
  "user-plus": UserPlus,
  "user-round": UserRound,
  wrench: Wrench,
  x: X,
  zap: Zap,
};

const ICONS: Record<string, LucideIcon> = {
  ...LUCIDE,
  ...Object.fromEntries(Object.entries(OTHER_NAMES).map(([other, name]) => [other, LUCIDE[name]])),
};

/** The icon "dot" of revision 2, half as large as the icon, for a state its colour tells: Lucide's is too small for that. */
const FilledDot = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" width={24} height={24} {...props}>
    <circle cx={12} cy={12} r={6} fill="currentColor" />
  </svg>
);

const MARKS: ReadonlySet<string> = new Set(MARK_NAMES);

/** Whether the screen draws an icon of this name. */
export const knownIcon = (name: string | undefined): name is string => name !== undefined && (Object.hasOwn(ICONS, name) || MARKS.has(name));

/** The icon `name`, or nothing for a name Gasho does not know. An ornament, unless `label` says what it is. `part`: it is a node by itself. */
export function TreeIcon({ name, className, label, part }: { name: string | undefined; className?: string; label?: string; part?: string }) {
  const revision = useContext(Scope)?.revision ?? 1;
  if (!knownIcon(name)) return null;
  const look = className ?? "size-3.5 shrink-0";
  if (MARKS.has(name)) {
    return (
      <span data-part={part} data-icon={name} {...(label !== undefined ? { role: "img", "aria-label": label, title: label } : { "aria-hidden": true })} className={cn("inline-grid *:size-full", look)}>
        <AgentMark agent={name as (typeof MARK_NAMES)[number]} />
      </span>
    );
  }
  const Icon = name === "dot" && revision >= 2 ? FilledDot : ICONS[name]!;
  if (label === undefined) return <Icon data-part={part} data-icon={name} aria-hidden className={look} />;
  return (
    <span data-part={part} role="img" aria-label={label} title={label} className="inline-flex shrink-0">
      <Icon data-icon={name} aria-hidden className={look} />
    </span>
  );
}

/** An icon of revision 2: in its tone, with what it says. `plain`: a neutral one is in the colour of the text around it. */
export function ToneIcon({ icon, className, plain = false, part }: { icon: PluginIcon | undefined; className?: string; plain?: boolean; part?: string }) {
  if (!icon) return null;
  return <TreeIcon part={part} name={icon.name} label={icon.label} className={cn(className ?? "size-4 shrink-0", !(plain && icon.tone === "neutral") && (TONE_ICON[icon.tone] ?? TONE_ICON.neutral))} />;
}
