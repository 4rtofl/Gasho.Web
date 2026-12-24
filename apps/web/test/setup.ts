// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

import { cleanup } from "@testing-library/react";
import { MotionGlobalConfig } from "framer-motion";
import { afterEach } from "vitest";

// Testing Library unmounts what a test drew by itself only where afterEach is a global (Vitest's globals are off).
afterEach(cleanup);

// The test DOM rejects the animations that are cancelled when a part goes away.
MotionGlobalConfig.skipAnimations = true;

// Browsers count the `finished` that cancel() rejects as handled (Web Animations, "cancel an animation"); happy-dom does
// not, and Vitest fails the run for it. Motion cancels one when a part changes how it moves, as on becoming narrow.
const { cancel } = Animation.prototype;
Animation.prototype.cancel = function (this: Animation) {
  this.finished.catch(() => {});
  cancel.call(this);
};
