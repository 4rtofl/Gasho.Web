// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A plugin's web part as its build makes it, without the build: a session's panel with the terminal of its folder
// (the SDK's Terminal, plugin API 1.22) and "終了" (useTerminalEnd), for e2e/tests/terminal.spec.ts.
const { modules } = globalThis.__gasho;
const React = modules.react;
const sdk = modules["@gasho/plugin-sdk"];
const h = React.createElement;

function Shell({ machine, session }) {
  const end = sdk.useTerminalEnd();
  const [said, setSaid] = React.useState("");
  return h(
    sdk.Panel,
    {
      title: "シェル",
      actions: h(
        "button",
        {
          type: "button",
          className: sdk.PANEL_BUTTON,
          onClick: async () => {
            const r = await end({ machine: machine.id, sessionId: session.sessionId });
            if (!r.ok) setSaid(r.error);
          },
        },
        "終了",
      ),
    },
    h(sdk.Terminal, { machine: machine.id, sessionId: session.sessionId }),
    said && h("p", null, said),
  );
}

export default sdk.definePlugin({
  sessionHeader: [{ id: "shell", label: "シェル", panel: { id: "shell" } }],
  sessionPanels: { shell: Shell },
});
