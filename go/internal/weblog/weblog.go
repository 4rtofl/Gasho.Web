// Package weblog writes gasho-web's log: a line each on standard error, as gasho-hub writes its own. The service
// (systemd, launchd) adds the time.
package weblog

import (
	"fmt"
	"os"
)

// Log writes a line of the log.
func Log(line string) {
	fmt.Fprintf(os.Stderr, "[gasho-web] %s\n", line)
}

// Logf writes a line of the log, formatted as fmt.Sprintf formats it.
func Logf(format string, args ...any) {
	Log(fmt.Sprintf(format, args...))
}
