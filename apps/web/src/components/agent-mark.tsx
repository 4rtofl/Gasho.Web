// SPDX-FileCopyrightText: 2023 LobeHub
// SPDX-FileCopyrightText: 2026 4rtofl
// SPDX-FileCopyrightText: Simple Icons Collaborators
//
// SPDX-License-Identifier: CC0-1.0
// SPDX-License-Identifier: MIT
// SPDX-License-Identifier: MPL-2.0

// Which agent runs a session: the agent's icon beside the session's name.
// Paths: the Claude mark from simple-icons (CC0), the Codex mark from @lobehub/icons (MIT). Antigravity's: with the Beta
// feature unified-accounts (4rtofl/Gasho.Epic#777), its own mark in its colors, antigravity-color.svg of
// @lobehub/icons-static-svg 1.107.0 (MIT, https://github.com/lobehub/lobe-icons); without it, a stand-in of Gasho's own
// (its initial on a rounded square). Qwen Code's (4rtofl/Gasho.Epic#793): qwen.svg of the same package in white, at 0.6 of
// the size on a rounded square of Qwen's color, as lobehub's avatar of it is: the mark alone in its color (#082dff) is
// hardly seen on the dark background. The apps use the same color and shape. Beside it, the account the session runs with
// when it is not its agent's default (4rtofl/Gasho.Epic#498, #499).
import { CircleUserRound } from "lucide-react";
import { useId } from "react";
import type { AgentAccount, AgentKind } from "@gasho/protocol";
import { accountName } from "@/lib/accounts";
import { AGENT_NAME } from "@/lib/agents";
import { UNIFIED_ACCOUNTS } from "@/lib/beta";
import { useBetaFeature } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Its outline in the agent's color, and what is drawn in white over it. */
const ICON: Record<AgentKind, { path: string; color: string; inner?: string; innerScale?: number }> = {
  claude: {
    color: "text-[#D97757]",
    path: "m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z",
  },
  codex: {
    color: "text-[#7A9DFF]",
    path: "M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.740 7.740 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z",
  },
  // A stand-in of Gasho's own: a white "A" on a rounded square (without the Beta feature unified-accounts).
  antigravity: {
    color: "text-[#9B7BF7]",
    path: "M5 0h14a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V5a5 5 0 0 1 5-5z",
    inner: "M10.6 5 5.5 19h2.9l1.1-3.2h5l1.1 3.2h2.9L13.4 5zM12 8.6l1.7 4.9h-3.4z",
  },
  // Qwen's mark in white on a rounded square of its color, as lobehub's avatar of it.
  qwen: {
    color: "text-[#082dff]",
    path: "M5 0h14a5 5 0 0 1 5 5v14a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V5a5 5 0 0 1 5-5z",
    inner: "M19.713 2.825h-5.907c0-.251-.066-.503-.196-.728L12.819.728A1.46 1.46 0 0 0 11.559 0h-1.58c-.52 0-1 .275-1.26.728l-2.42 4.19a1.45 1.45 0 0 0 0 1.453l.791 1.37c.26.448.74.727 1.26.727h11.36c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-.79-1.37a1.46 1.46 0 0 0-1.26-.728zM.195 9.905l2.951 5.115a1.46 1.46 0 0 0-.531.531l-.791 1.37a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h4.84c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451L5.086 7.083a1.46 1.46 0 0 0-1.26-.728h-1.58c-.52 0-1 .276-1.26.728l-.79 1.37a1.45 1.45 0 0 0 0 1.452m15.888 13.367 2.951-5.115c.217.125.469.196.728.196h1.582c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-2.42-4.191a1.46 1.46 0 0 0-1.259-.728h-1.582c-.52 0-1 .276-1.259.728l-5.678 9.838a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h1.582c.52 0 1-.275 1.26-.728z",
    innerScale: 0.6,
  },
};

/** Antigravity's own mark: its shape, through which blurred spots of its colors show. */
const ANTIGRAVITY_SHAPE =
  "M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z";
/** Each spot: its color, its path, the box of its blur (x, y, width, height) and the blur's standard deviation. */
const ANTIGRAVITY_SPOTS: readonly [string, string, readonly [number, number, number, number], number][] = [
  ["#FFE432", "M-1.018-3.992c-.408 3.591 2.686 6.89 6.91 7.37 4.225.48 7.98-2.043 8.387-5.633.408-3.59-2.686-6.89-6.91-7.37-4.225-.479-7.98 2.043-8.387 5.633z", [-3.288, -11.917, 19.838, 17.587], 1.117],
  ["#FC413D", "M15.269 7.747c1.058 4.557 5.691 7.374 10.348 6.293 4.657-1.082 7.575-5.653 6.516-10.21-1.058-4.556-5.691-7.374-10.348-6.292-4.657 1.082-7.575 5.653-6.516 10.21z", [4.251, -13.493, 38.9, 38.565], 5.4],
  ["#00B95C", "M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z", [-21.889, -10.592, 40.955, 36.517], 4.591],
  ["#00B95C", "M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z", [-21.889, -10.592, 40.955, 36.517], 4.591],
  ["#00B95C", "M-7.608 14.703c3.352 3.424 9.126 3.208 12.896-.483 3.77-3.69 4.108-9.459.756-12.883C2.69-2.087-3.083-1.871-6.853 1.82c-3.77 3.69-4.108 9.458-.755 12.883z", [-19.099, -10.278, 36.632, 36.595], 4.591],
  ["#3186FF", "M9.932 27.617c1.04 4.482 5.384 7.303 9.7 6.3 4.316-1.002 6.971-5.448 5.93-9.93-1.04-4.483-5.384-7.304-9.7-6.301-4.316 1.002-6.971 5.448-5.93 9.93z", [0.981, 8.758, 33.533, 34.087], 4.363],
  ["#FBBC04", "M2.572-8.185C.392-3.329 2.778 2.472 7.9 4.771c5.122 2.3 11.042.227 13.222-4.63 2.18-4.855-.205-10.656-5.327-12.955-5.122-2.3-11.042-.227-13.222 4.63z", [-6.143, -21.659, 35.978, 35.276], 3.954],
  ["#3186FF", "M-3.267 38.686c-5.277-2.072 3.742-19.117 5.984-24.83 2.243-5.712 8.34-8.664 13.616-6.592 5.278 2.071 11.533 13.482 9.29 19.195-2.242 5.713-23.613 14.298-28.89 12.227z", [-11.96, -0.46, 45.114, 46.523], 3.531],
  ["#749BFF", "M28.71 17.471c-1.413 1.649-5.1.808-8.236-1.878-3.135-2.687-4.531-6.201-3.118-7.85 1.412-1.649 5.1-.808 8.235 1.878s4.532 6.2 3.119 7.85z", [10.485, 0.58, 25.094, 24.054], 3.159],
  ["#FC413D", "M18.163 9.077c5.81 3.93 12.502 4.19 14.946.577 2.443-3.612-.287-9.727-6.098-13.658-5.81-3.931-12.502-4.19-14.946-.577-2.443 3.612.287 9.727 6.098 13.658z", [5.833, -12.467, 33.508, 30.007], 2.669],
  ["#FFEE48", "M-.915 2.684c-1.44 3.473-.97 6.967 1.05 7.804 2.02.837 4.824-1.3 6.264-4.772 1.44-3.473.97-6.967-1.05-7.804-2.02-.837-4.824 1.3-6.264 4.772z", [-8.355, -8.876, 22.194, 26.151], 3.303],
];

/**
 * Antigravity's mark in its colors. Its mask and filters are named by ids of this mark's own: a mark hidden (display:
 * none) would otherwise blank every other that names the same ones.
 */
function AntigravityMark({ className }: { className?: string }) {
  const id = `agy${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg role="img" aria-label={AGENT_NAME.antigravity} viewBox="0 0 24 24" className={cn("size-3.5 shrink-0", className)}>
      <title>{AGENT_NAME.antigravity}</title>
      <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="0" y="1" width="24" height="23">
        <path d={ANTIGRAVITY_SHAPE} fill="#fff" />
      </mask>
      <g mask={`url(#${id}-m)`}>
        {ANTIGRAVITY_SPOTS.map(([fill, d], i) => (
          <g key={i} filter={`url(#${id}-f${i})`}>
            <path d={d} fill={fill} />
          </g>
        ))}
      </g>
      <defs>
        {ANTIGRAVITY_SPOTS.map(([, , [x, y, width, height], blur], i) => (
          <filter key={i} id={`${id}-f${i}`} x={x} y={y} width={width} height={height} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feFlood floodOpacity="0" result="BackgroundImageFix" />
            <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
            <feGaussianBlur stdDeviation={blur} />
          </filter>
        ))}
      </defs>
    </svg>
  );
}

export function AgentMark({ agent, className }: { agent: AgentKind; className?: string }) {
  const unified = useBetaFeature(UNIFIED_ACCOUNTS);
  // A newer gasho-daemon may run an agent this page has no icon for.
  if (!Object.hasOwn(ICON, agent)) return null;
  if (agent === "antigravity" && unified) return <AntigravityMark className={className} />;
  const { path, color, inner, innerScale } = ICON[agent];
  return (
    <svg
      role="img"
      aria-label={AGENT_NAME[agent]}
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule="evenodd"
      className={cn("size-3.5 shrink-0", color, className)}
    >
      <title>{AGENT_NAME[agent]}</title>
      <path d={path} />
      {inner && (
        <path d={inner} fill="#fff" transform={innerScale ? `translate(${12 * (1 - innerScale)} ${12 * (1 - innerScale)}) scale(${innerScale})` : undefined} />
      )}
    </svg>
  );
}

/** The account a session runs with, when it is not its agent's default (otherAccount): named on hover. */
export function AccountMark({ account }: { account: AgentAccount }) {
  const label = `${account.api ? "API 接続" : "アカウント"}：${accountName(account)}`;
  return (
    <CircleUserRound role="img" aria-label={label} className="size-3.5 shrink-0 text-muted-foreground">
      <title>{label}</title>
    </CircleUserRound>
  );
}
