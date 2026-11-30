// Copyright 2026 Lu ZhiYuan
// SPDX-License-Identifier: AGPL-3.0-only

//go:build !windows

package platform

import "os/exec"

func KillParserCmd(cmd *exec.Cmd) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	_ = cmd.Process.Kill()
}

func HideConsoleWindow() {
	// No-op on non-Windows platforms
}
