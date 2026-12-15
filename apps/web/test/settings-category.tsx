// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// A category of the settings screen (4rtofl/Gasho.Epic#320) alone, as its route opens it.
import { render } from "@testing-library/react";
import type { SettingsCategoryId } from "@/lib/settings-categories";
import { SettingsNavView } from "@/views/settings-nav";

export function renderCategory(id: SettingsCategoryId) {
  location.hash = `#/settings/${id}`;
  return render(<SettingsNavView />);
}
