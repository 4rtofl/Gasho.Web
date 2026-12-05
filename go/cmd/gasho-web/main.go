// The command line of gasho-web: `start` (the default) serves the screen of Gasho; `version` says the version. Settings
// such as GASHO_WEB_PORT are read from web.env first (package config).
package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/serve"
	"github.com/4rtofl/Gasho.Web/go/internal/version"
	"github.com/4rtofl/Gasho.Web/go/internal/weblog"
)

const usage = `usage:
  gasho-web start     serve the screen of Gasho (the default)
  gasho-web version   print the version
Settings such as GASHO_WEB_PORT (7740), GASHO_HUB_URL (the Gasho server the screen connects to) and GASHO_ALLOW_NETS go
in web.env (GASHO_WEB_ENV, or ~/.config/gasho/web.env; NAME=value per line). GASHO_WEB_DIST points at the built screen
(apps/web/dist while developing); by default it is the web/ beside gasho-web.`

func main() {
	os.Exit(run(os.Args[1:]))
}

func run(args []string) int {
	// A value set in the shell wins over web.env (GASHO_WEB_ENV=off: not read).
	config.LoadEnvFile()
	command := "start"
	if len(args) > 0 {
		command = args[0]
	}
	switch command {
	case "start":
		return start()
	case "version":
		fmt.Println(version.Version)
		return 0
	case "help", "-h", "--help":
		fmt.Println(usage)
		return 0
	default:
		fmt.Fprintln(os.Stderr, usage)
		return 2
	}
}

// start serves until SIGINT or SIGTERM; a second one ends the process at once.
func start() int {
	cfg, err := config.FromEnv()
	if err != nil {
		weblog.Log(err.Error())
		return 1
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	context.AfterFunc(ctx, stop)
	if err := serve.Start(ctx, cfg); err != nil {
		weblog.Log(err.Error())
		return 1
	}
	return 0
}
