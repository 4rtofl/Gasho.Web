// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The looks the parts of plugins' trees share: tones, gaps, buttons and fields.

/** The colour of a text in a tone. */
export const TONE_TEXT: Record<string, string> = {
  neutral: "",
  accent: "text-sky-600 dark:text-sky-400",
  success: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-600 dark:text-amber-400",
  danger: "text-red-600 dark:text-red-400",
  merged: "text-violet-600 dark:text-violet-400",
};

export const TONE_ICON: Record<string, string> = { ...TONE_TEXT, neutral: "text-muted-foreground" };

export const TONE_SOFT: Record<string, string> = {
  neutral: "bg-surface-raised text-muted-foreground",
  accent: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  success: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  warning: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  danger: "bg-red-500/10 text-red-600 dark:text-red-400",
  merged: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
};

export const TONE_BOX: Record<string, string> = {
  neutral: "border-border bg-surface-raised/50",
  accent: "border-sky-500/30 bg-sky-500/5",
  success: "border-emerald-500/30 bg-emerald-500/5",
  warning: "border-amber-500/30 bg-amber-500/5",
  danger: "border-red-500/30 bg-red-500/5",
  merged: "border-violet-500/30 bg-violet-500/5",
};

export const TONE_BAR: Record<string, string> = {
  neutral: "bg-primary",
  accent: "bg-sky-500",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  merged: "bg-violet-500",
};

export const GAP: Record<string, string> = { none: "gap-0", small: "gap-1", medium: "gap-2", large: "gap-4" };
export const ALIGN: Record<string, string> = { start: "items-start", center: "items-center", end: "items-end", stretch: "items-stretch" };

// As the buttons in the plugins' popups and panels (Word Meaning's, the SDK's PANEL_BUTTON).
export const BUTTON_BASE =
  "inline-flex items-center gap-1.5 rounded-md text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";
/**
 * On what holds a tree of revision 2 (the view, a popover, a dialog): the buttons beside each other are as high as the
 * one with a border, and a badge is as wide as its words, also in a column. Revision 1 stays as it was.
 */
export const EVEN = "[&_[data-part=button]>:is(a,button)]:min-h-[1.875rem] [&_:is([data-part=menu],[data-part=picker],[data-part=popover])>button]:min-h-[1.875rem] [&_[type=submit]]:min-h-[1.875rem] [&_[data-part=badge]]:w-fit";
export const BUTTON_STYLE: Record<string, string> = {
  primary: "bg-primary px-2.5 py-1 text-primary-foreground hover:opacity-90",
  secondary: "border border-border px-2.5 py-1 hover:border-border-hover hover:bg-surface-raised",
  ghost: "px-2 py-1 hover:bg-accent hover:text-accent-foreground [&>svg]:text-muted-foreground",
  danger: "px-2.5 py-1 text-red-600 hover:bg-red-500/10 dark:text-red-400",
};
/** A button that is on: a toggle, or a link to what is open. */
export const BUTTON_ON: Record<string, string> = {
  primary: "ring-2 ring-ring/50",
  secondary: "border-border-hover bg-surface-raised",
  ghost: "bg-accent text-accent-foreground",
  danger: "bg-red-500/10",
};
/** The button of a menu, a picker or a popover that has only an icon. */
export const ICON_OPENER = "p-1 hover:bg-surface-raised";

export const FIELD = "w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-border-hover";

/** A small window beside its button (a popover, a picker): over a dialog, as the menus. */
export const WINDOW =
  "z-[100] rounded-xl border border-border bg-surface text-sm shadow-xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95";

/**
 * What is pressed all over (a card, a row): the press lies over it (OVERLAY), and what can be pressed in it, or tells
 * something when pointed at, over that. A row's own button (OVER_ROW) reaches over all of the row.
 */
export const PRESSED_OVER =
  "relative [&_:is(a,button,input,textarea,select,label,summary,video,[title],[role=tab],[role=separator],[data-over]):not([data-overlay])]:relative [&_:is(a,button,input,textarea,select,label,summary,video,[title],[role=tab],[role=separator],[data-over]):not([data-overlay])]:z-[1]";
export const OVERLAY = "absolute inset-0 z-0 rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const OVER_ROW = "after:absolute after:inset-0 after:rounded-[inherit]";

/** Over and under a view that has the margins of its page itself (layout.tsx FullPage): what is said there has them too. */
export const OVER_MARGINS = "group-has-[[data-margins]]/page:mx-4 group-has-[[data-margins]]/page:mt-4";
export const UNDER_MARGINS = "group-has-[[data-margins]]/page:mx-4 group-has-[[data-margins]]/page:mb-4";

/** What takes the height that is left in a view as high as its place (TreeNode `fills`). */
export const FILL = "min-h-0 flex-1 self-stretch";

/** From how many items on a list leaves out the drawing of those out of sight. */
const LONG = 100;
/** The class of an item of a list of `n`. */
export const itemOf = (n: number): string => (n > LONG ? "[content-visibility:auto] [contain-intrinsic-size:auto_3rem]" : "");

/** Whether the device is typed on with a finger: its keyboard is on the screen. */
export const touchTyped = (): boolean => {
  try {
    return window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
};

/**
 * A title in a line that wraps (flex-wrap), beside what goes on in the next line only when the title would have less
 * than its own width, or than 256px when it is longer (a part of revision 2). `words` is in `around`: a percentage of
 * min-width counts as 0 where the line is broken, so the title asks for 256px (max-w-64) at most there, and has all the
 * room there is once laid out.
 */
export const TITLE = { around: "min-w-0 flex-auto", words: "max-w-64 min-w-full" };
/** What is at the right of such a title. */
export const TITLE_TRAILING = "flex max-w-full shrink-0 flex-wrap items-center gap-1.5";
