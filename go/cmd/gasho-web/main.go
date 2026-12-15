// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// The command line of gasho-web: `start` (the default) serves the screen of Gasho; `version` says the version; `install`
// and `service` put a release in its folder and keep it running (package installer). Settings such as GASHO_WEB_PORT
// are read from web.env first (package config).
package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"github.com/4rtofl/Gasho.Web/go/internal/config"
	"github.com/4rtofl/Gasho.Web/go/internal/install"
	"github.com/4rtofl/Gasho.Web/go/internal/installer"
	"github.com/4rtofl/Gasho.Web/go/internal/selfupdate"
	"github.com/4rtofl/Gasho.Web/go/internal/serve"
	"github.com/4rtofl/Gasho.Web/go/internal/service"
	"github.com/4rtofl/Gasho.Web/go/internal/version"
	"github.com/4rtofl/Gasho.Web/go/internal/weblog"
)

const usage = `usage:
  gasho-web install          install this release in a folder of its own and keep it running (a systemd user service
                             on Linux, a launchd agent on macOS), taking over from the version installed; install.sh
                             runs it
  gasho-web start            serve the screen of Gasho (the default)
  gasho-web service install  write the file that keeps the installed version running again, and restart it
  gasho-web service print    print the file that keeps gasho-web running
  gasho-web service use <version>   switch to another version, on trial as an update is (installing it when it is
                             not there)
  gasho-web version          print the version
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
	case "install":
		code, err := installer.Install(args[1:], install.LayoutOf())
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return code
	case "service":
		return serviceCommand(args[1:])
	case "help", "-h", "--help":
		fmt.Println(usage)
		return 0
	default:
		fmt.Fprintln(os.Stderr, usage)
		return 2
	}
}

// serviceCommand is `service install|print|use`.
func serviceCommand(args []string) int {
	l := install.LayoutOf()
	var err error
	sub := ""
	if len(args) > 0 {
		sub = args[0]
	}
	switch sub {
	case "install":
		err = installer.ServiceInstall(l)
	case "use":
		err = installer.ServiceUse(args[1:], l)
	case "print":
		var text string
		if text, err = installer.ServicePrint(l); err == nil {
			fmt.Print(text)
		}
	default:
		fmt.Fprintln(os.Stderr, usage)
		return 2
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return 0
}

// start serves until SIGINT or SIGTERM; a second one ends the process at once. As the service, a version on trial
// first counts its start, or goes back to the version before (package selfupdate).
func start() int {
	l := install.LayoutOf()
	how := install.ThisInstall(l)
	asService := service.RunAsService()
	if how.Managed && asService && selfupdate.StartOnTrial(l, version.Version, weblog.Log, selfupdate.NowMs()) != "" {
		return selfupdate.UpdateExitCode
	}
	cfg, err := config.FromEnv()
	if err != nil {
		weblog.Log(err.Error())
		return 1
	}
	u := selfupdate.New(selfupdate.Options{
		Setup:    selfupdate.Setup{Install: how, Layout: l, Service: asService},
		Version:  version.Version,
		Releases: install.ReleasesBase(),
		TrialMs:  selfupdate.TrialMsFromEnv(),
	})
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	context.AfterFunc(ctx, stop)
	if err := serve.Start(ctx, cfg, u); err != nil {
		weblog.Log(err.Error())
		return 1
	}
	return 0
}
