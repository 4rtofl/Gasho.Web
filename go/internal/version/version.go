// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package version holds the version of gasho-web.
package version

// Version is the version of this gasho-web: x.y.z. `version` says it, /web/config.json answers it, and an update checks
// it. Pull requests do not touch it: the release writes it into this line (scripts/version.ts) and tags the commit. It
// is a variable so that a build can set it otherwise (-ldflags "-X
// github.com/4rtofl/Gasho.Web/go/internal/version.Version=0.1.0-dev").
var Version = "1.27.4"
