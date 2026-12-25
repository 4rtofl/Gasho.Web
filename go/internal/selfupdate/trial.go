// SPDX-FileCopyrightText: 2026 4rtofl
//
// SPDX-License-Identifier: MPL-2.0

// Package selfupdate updates gasho-web from the screen (/web/update), as gasho-hub updates itself (hub.update,
// 4rtofl/Gasho.Hub go/internal/selfupdate). Each version is installed in a folder of its own (install.Layout) and the
// service runs the one `current` links to. An update installs the new version beside the running one (from the
// releases, package release, or as it is when it is there already: that is how the screen goes back to the version
// before); checks that it runs, says its version and has its screen; checks that the Gasho server is new enough for
// it (the protocol its release needs); writes the trial and switches `current`; and ends with UpdateExitCode, for the
// service manager (systemd: Restart=on-failure, launchd: KeepAlive) to start the new version. Until the switch nothing
// changes, so a failed update leaves the running version as it was.
//
// The new version is on trial until it has been up for a while and answers (Confirm). One that ends before that is
// taken back at its next start, which it makes itself (StartOnTrial): `current` goes back to the version before, and
// it ends for the service to start that one. Why a version on trial ended goes to last-error.json (RecordFailure), for
// the version before to show.
//
// The files (update.json, trial.json, rollback.json, last-error.json) have the form of gasho-hub's.
package selfupdate

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/4rtofl/Gasho.Web/go/internal/install"
)

const (
	// UpdateExitCode is how gasho-web ends to be started again as another version (EX_TEMPFAIL: the service manager
	// restarts it).
	UpdateExitCode = 75
	// TrialMs is how long a version started by an update is on trial (GASHO_WEB_PROBATION_MS).
	TrialMs int64 = 60_000
	// TrialMaxMs is the longest trial.
	TrialMaxMs int64 = 3_600_000
	// rollbackShownMs is how long a version that went back by itself is told about.
	rollbackShownMs int64 = 7 * 24 * 3_600_000
	// EndedUnconfirmed is why a version on trial ended, when it did not record it (it was killed, or ended without
	// saying why).
	EndedUnconfirmed = "起動したあと、確かめが済む前に止まりました。"
)

// NowMs is the time in milliseconds.
func NowMs() int64 { return time.Now().UnixMilli() }

// TrialMsOf is how long a version started by an update is on trial: GASHO_WEB_PROBATION_MS when it is a number of
// milliseconds up to TrialMaxMs, else TrialMs.
func TrialMsOf(value string, set bool) int64 {
	if !set {
		return TrialMs
	}
	n, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
	if err != nil || math.IsInf(n, 0) || math.IsNaN(n) {
		return TrialMs
	}
	ms := int64(math.Round(n))
	if ms <= 0 || ms > TrialMaxMs {
		return TrialMs
	}
	return ms
}

// TrialMsFromEnv is TrialMsOf GASHO_WEB_PROBATION_MS.
func TrialMsFromEnv() int64 {
	v, ok := os.LookupEnv("GASHO_WEB_PROBATION_MS")
	return TrialMsOf(v, ok)
}

// Record is the last update that went through (update.json), or the last one that went back by itself
// (rollback.json).
type Record struct {
	From  string
	To    string
	At    int64
	Error *string
}

// Trial is an update on trial (trial.json): the version it came from and went to, and how many times the new one was
// started.
type Trial struct {
	From   string
	To     string
	At     int64
	Starts int64
}

// object is a JSON object with its keys in the order given; a nil value is left out.
type object []field

type field struct {
	key   string
	value any
}

func (o object) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	first := true
	for _, f := range o {
		if f.value == nil {
			continue
		}
		if !first {
			b.WriteByte(',')
		}
		first = false
		k, _ := json.Marshal(f.key)
		v, err := marshal(f.value)
		if err != nil {
			return nil, err
		}
		b.Write(k)
		b.WriteByte(':')
		b.Write(v)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// marshal is JSON without HTML escaping.
func marshal(v any) ([]byte, error) {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}

func trialJSON(t Trial) object {
	return object{{"from", t.From}, {"to", t.To}, {"at", t.At}, {"starts", t.Starts}}
}

func readJSON(file string) (map[string]any, bool) {
	data, err := os.ReadFile(file)
	if err != nil {
		return nil, false
	}
	var v map[string]any
	if json.Unmarshal(data, &v) != nil || v == nil {
		return nil, false
	}
	return v, true
}

// number is a number of a record: whole milliseconds.
func number(v any) (int64, bool) {
	n, ok := v.(float64)
	if !ok || math.IsInf(n, 0) || math.IsNaN(n) {
		return 0, false
	}
	return int64(n), true
}

// ReadRecord reads update.json or rollback.json; false when it is not there or not one.
func ReadRecord(file string) (Record, bool) {
	r, ok := readJSON(file)
	if !ok {
		return Record{}, false
	}
	from, ok1 := r["from"].(string)
	to, ok2 := r["to"].(string)
	at, ok3 := number(r["at"])
	if !ok1 || !ok2 || !ok3 {
		return Record{}, false
	}
	rec := Record{From: from, To: to, At: at}
	if e, ok := r["error"].(string); ok {
		rec.Error = &e
	}
	return rec, true
}

// ReadTrial reads trial.json; false when it is not there or not one.
func ReadTrial(file string) (Trial, bool) {
	t, ok := readJSON(file)
	if !ok {
		return Trial{}, false
	}
	from, ok1 := t["from"].(string)
	to, ok2 := t["to"].(string)
	if !ok1 || !ok2 || !install.IsVersion(from) || !install.IsVersion(to) {
		return Trial{}, false
	}
	at, _ := number(t["at"])
	starts, _ := number(t["starts"])
	return Trial{From: from, To: to, At: at, Starts: starts}, true
}

// jsonText is value as the files have it: indented, with a newline at the end.
func jsonText(value any) ([]byte, error) {
	compact, err := marshal(value)
	if err != nil {
		return nil, err
	}
	var text bytes.Buffer
	if err := json.Indent(&text, compact, "", "  "); err != nil {
		return nil, err
	}
	text.WriteByte('\n')
	return text.Bytes(), nil
}

// WriteJSON writes a file aside and renames it over the file, so that it is never read half written. What was written
// aside is not left when it fails.
func WriteJSON(file string, value any) error {
	text, err := jsonText(value)
	if err != nil {
		return err
	}
	tmp := fmt.Sprintf("%s.%d.tmp", file, os.Getpid())
	err = os.WriteFile(tmp, text, 0o644)
	if err == nil {
		err = os.Rename(tmp, file)
	}
	if err != nil {
		_ = os.Remove(tmp)
	}
	return err
}

// overwriteJSON writes value over the bytes of a file already there, the rest filled with spaces: it needs no new file,
// which a full disk or a folder that may not be written refuses (WriteJSON). A value longer than the file is refused.
func overwriteJSON(file string, value any) error {
	text, err := jsonText(value)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(file, os.O_WRONLY, 0)
	if err != nil {
		return err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return err
	}
	rest := int(st.Size()) - len(text)
	if rest < 0 {
		return fmt.Errorf("%s: %d bytes too short to write over", file, -rest)
	}
	_, err = f.WriteAt(append(text, bytes.Repeat([]byte(" "), rest)...), 0)
	return err
}

// BeginTrial starts the trial of to: written before `current` is switched, so that the new version's starts are
// counted.
func BeginTrial(l install.Layout, from, to string, now int64) error {
	if err := os.MkdirAll(l.Root, 0o755); err != nil {
		return err
	}
	if !install.Executable(install.BinaryIn(install.VersionDir(l, to))) {
		return fmt.Errorf("%s is not a whole version (no gasho-web to run)", install.VersionDir(l, to))
	}
	_ = os.Remove(l.LastErrorFile)
	if err := WriteJSON(l.TrialFile, trialJSON(Trial{From: from, To: to, At: now})); err != nil {
		return err
	}
	return install.SwitchTo(l, to)
}

// PlanKind is what gasho-web `start`, as the service, does first.
type PlanKind int

const (
	// PlanStart: no trial, or a trial of `current` that is not this version (started by hand): start.
	PlanStart PlanKind = iota
	// PlanDropTrial: a trial of another version than `current` (a switch that did not finish, one done by hand): forget
	// it, start.
	PlanDropTrial
	// PlanTry: the first start of this version on trial: count it, then start.
	PlanTry
	// PlanRollback: this version on trial started before and ended without being confirmed: go back to the version
	// before.
	PlanRollback
)

// PlanStartOf is what gasho-web `start`, as the service, does first, by the trial on record (hasTrial) and the version
// `current` links to.
func PlanStartOf(trial Trial, hasTrial bool, current, version string) PlanKind {
	switch {
	case !hasTrial:
		return PlanStart
	case trial.To != current:
		return PlanDropTrial
	case trial.To != version:
		return PlanStart
	case trial.Starts >= 1:
		return PlanRollback
	}
	return PlanTry
}

// StartOnTrial is what gasho-web `start`, as the service, does before anything else: counts its start when it is on
// trial, or takes it back when it started before and was not confirmed: `current` goes back to the version before,
// with why (rollback.json). It returns the version it went back to ("" when it did not); the process then ends with
// UpdateExitCode, for the service to start that one. Nothing here may fail the start: what cannot be read is no trial,
// and what cannot be written is logged.
func StartOnTrial(l install.Layout, version string, log func(string), now int64) string {
	trial, has := ReadTrial(l.TrialFile)
	switch PlanStartOf(trial, has, install.CurrentVersion(l), version) {
	case PlanStart:
		return ""
	case PlanDropTrial:
		_ = os.Remove(l.TrialFile)
		return ""
	case PlanTry:
		trial.Starts++
		if err := WriteJSON(l.TrialFile, trialJSON(trial)); err != nil {
			log(fmt.Sprintf("could not count the start on trial: %v", err))
		}
		return ""
	}
	from, to := trial.From, trial.To
	if !install.Executable(install.BinaryIn(install.VersionDir(l, from))) {
		log(fmt.Sprintf("%s did not start well, but %s is not installed any more; staying with %s", to, from, to))
		_ = os.Remove(l.TrialFile)
		return ""
	}
	why := EndedUnconfirmed
	if last, ok := readJSON(l.LastErrorFile); ok {
		if m, ok := last["message"].(string); ok && m != "" {
			why = m
		}
	}
	if err := install.SwitchTo(l, from); err != nil {
		log(fmt.Sprintf("%s did not start well, but could not go back to %s: %v", to, from, err))
		return ""
	}
	back := object{{"from", to}, {"to", from}, {"error", why}, {"at", now}}
	if err := WriteJSON(l.RollbackFile, back); err != nil {
		log(fmt.Sprintf("could not write %s: %v", l.RollbackFile, err))
	}
	_ = os.Remove(l.TrialFile)
	_ = os.Remove(l.LastErrorFile)
	log(fmt.Sprintf("%s did not start well; went back to %s: %s", to, from, why))
	return from
}

// StoppedOnTrial: a stop of version on trial (SIGTERM, a restart of the machine, the port still held by the version
// before) is not a failure: its next start tries it again.
func StoppedOnTrial(l install.Layout, version string) {
	trial, ok := ReadTrial(l.TrialFile)
	if !ok || trial.To != version || trial.Starts == 0 {
		return
	}
	trial.Starts = 0
	if WriteJSON(l.TrialFile, trialJSON(trial)) == nil {
		return
	}
	// When it cannot be written over either, the next start goes back: better than not starting at all.
	_ = overwriteJSON(l.TrialFile, trialJSON(trial))
}

// RecordFailure writes, on trial, why version is ending: its next start goes back to the version before, with it.
func RecordFailure(l install.Layout, version, message string, now int64) {
	trial, ok := ReadTrial(l.TrialFile)
	if !ok || trial.To != version || trial.Starts == 0 {
		return
	}
	units := utf16.Encode([]rune(message))
	if len(units) > 2000 {
		message = string(utf16.Decode(units[:2000]))
	}
	_ = WriteJSON(l.LastErrorFile, object{{"message", message}, {"at", now}})
}
