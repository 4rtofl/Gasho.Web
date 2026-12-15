// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary, ScreenError } from "./components/error-boundary";
import { StagingLayer } from "./components/staging";
import { startPush } from "./lib/push";
import { start } from "./lib/store";
import "./plugins/theme";
import "./index.css";

void start();
startPush();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <ErrorBoundary fallback={(error) => <ScreenError error={error} />}>
      <App />
    </ErrorBoundary>
    <StagingLayer />
  </StrictMode>,
);
