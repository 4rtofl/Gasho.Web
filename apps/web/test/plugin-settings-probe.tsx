// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Changes a setting of a plugin with scope "browser", as the settings screen does, while another screen shows.
import { render } from "@testing-library/react";
import { PluginScope } from "@/plugins/parts";
import { usePluginInfo } from "@/plugins/scope";
import { useSettingOf } from "@/plugins/settings";

export function sdkSettings(plugin: string, key: string, value: unknown): void {
  let set: ((v: unknown) => Promise<void>) | undefined;
  function Probe() {
    [, set] = useSettingOf<unknown>(key, usePluginInfo().manifest.settings?.[key]);
    return null;
  }
  const { unmount } = render(
    <PluginScope id={plugin}>
      <Probe />
    </PluginScope>,
  );
  void set?.(value);
  unmount();
}
