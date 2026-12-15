#!/usr/bin/env -S node --disable-warning=ExperimentalWarning

// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The fake npm (fakes.ts): it answers only from the table the test wrote.
import { runFake } from "./run.ts";

await runFake("npm");
