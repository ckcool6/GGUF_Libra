// Copyright 2026 Lu ZhiYuan
// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"encoding/json"
	"gguf-libra/platform"
	"io"
	"net/http"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"syscall"

	"github.com/gorilla/websocket"
)

func initParserTerminalHandler() {
	http.HandleFunc("/ws/parser", func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			logPrintf("%s WebSocket upgrade error: %v\n", tagError, err)
			return
		}
		defer conn.Close()

		cmd, err := resolveParserCmd()
		if err != nil {
			sendWsError(conn, "[Error] %v", err)
			return
		}

		stdin, err := cmd.StdinPipe()
		if err != nil {
			sendWsError(conn, "[Error] Stdin pipe failed: %v", err)
			return
		}
		stdout, err := cmd.StdoutPipe()
		if err != nil {
			sendWsError(conn, "[Error] Stdout pipe failed: %v", err)
			return
		}
		stderr, err := cmd.StderrPipe()
		if err != nil {
			sendWsError(conn, "[Error] Stderr pipe failed: %v", err)
			return
		}

		logPrintf("%s [Parser] Spawning process: %s (OS: %s)\n", tagInfo, cmd.String(), runtime.GOOS)

		if runtime.GOOS == "windows" {
			cmd.SysProcAttr = &syscall.SysProcAttr{}
			v := reflect.ValueOf(cmd.SysProcAttr).Elem()

			if f := v.FieldByName("HideWindow"); f.IsValid() && f.CanSet() {
				f.SetBool(true)
			}
			if f := v.FieldByName("CreationFlags"); f.IsValid() && f.CanSet() {
				f.SetUint(0x08000000) // CREATE_NO_WINDOW
			}
		}

		if err := cmd.Start(); err != nil {
			sendWsError(conn, "[Error] Failed to start process: %v", err)
			return
		}

		parserMu.Lock()
		currentParserCmd = cmd
		parserMu.Unlock()

		defer func() {
			parserMu.Lock()
			currentParserCmd = nil
			parserMu.Unlock()

			if cmd.Process != nil {
				platform.KillParserCmd(cmd)
				logPrintf("%s [Parser] Process terminated (PID: %d)\n", tagInfo, cmd.Process.Pid)
			}
		}()

		done := make(chan struct{})

		// Stdout -> WebSocket
		go func() {
			buf := make([]byte, 1024)
			for {
				n, err := stdout.Read(buf)
				if n > 0 {
					_ = conn.WriteMessage(websocket.BinaryMessage, buf[:n])
				}
				if err != nil {
					break
				}
			}
			close(done)
		}()

		// Stderr -> WebSocket
		go func() {
			buf := make([]byte, 1024)
			for {
				n, err := stderr.Read(buf)
				if n > 0 {
					_ = conn.WriteMessage(websocket.BinaryMessage, buf[:n])
				}
				if err != nil {
					break
				}
			}
		}()

		// WebSocket -> Stdin
		go func() {

			defer func() {
				_ = stdin.Close()
				if cmd.Process != nil {
					platform.KillParserCmd(cmd)
				}
			}()

			for {
				_, msg, err := conn.ReadMessage()
				if err != nil {
					return
				}
				_, _ = stdin.Write(msg)
			}
		}()

		<-done
		_ = cmd.Wait()
		_ = conn.WriteMessage(websocket.TextMessage, []byte("\r\n\x1b[33m[Process exited]\x1b[0m\r\n"))
	})
}

func registerRoutes() {
	// parser terminal
	initParserTerminalHandler()

	// log terminal
	http.HandleFunc("/ws/logs", func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			logPrintf("%s WebSocket upgrade error: %v\n", tagError, err)
			return
		}
		logHub.register(conn)
		defer logHub.unregister(conn)

		_ = conn.WriteMessage(websocket.TextMessage, []byte("\x1b[32m[Connected to Go Backend Log Stream]\x1b[0m\r\n"))

		for {
			_, _, err := conn.ReadMessage()
			if err != nil {
				break
			}
		}
	})

	http.HandleFunc("/ws/live", func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()

		cancelExitCountdown()

		defer func() {
			liveMu.Lock()
			liveClientCount--
			liveMu.Unlock()
			startExitCountdown()
		}()

		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				break
			}
		}
	})

	// Host static assets from the dist directory
	http.Handle("/", http.FileServer(http.Dir("dist")))

	// Chat API endpoint
	http.HandleFunc("/api/chat", chatHandler)

	// History API endpoint
	http.HandleFunc("/api/history", apiHistoryHandler)

	// New chat API endpoint
	http.HandleFunc("/api/new-chat", apiNewChatHandler)

	// Retrieve context props
	http.HandleFunc("/api/llama-props", apiLlamaPropsHandler)

	// Switch prompt endpoints
	http.HandleFunc("/api/prompts", apiGetPromptsHandler)
	http.HandleFunc("/api/switch-prompt", apiSwitchPromptHandler)

	// Delete last message round endpoint
	http.HandleFunc("/api/delete-last", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		if currentChain != nil && currentChain.DialogContent != nil {
			history := currentChain.DialogContent.ChatHistory
			if len(history) >= 2 {
				currentChain.DialogContent.ChatHistory = history[:len(history)-2]
			}
		}
		mu.Unlock()

		if err := saveCurrentChain(); err != nil {
			http.Error(w, "Failed to persist deletion: "+err.Error(), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
	})

	// Fork a side branch handler
	http.HandleFunc("/api/fork-side", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()

		hasUserOrAiMsg := false
		if currentChain != nil && currentChain.DialogContent != nil {
			for _, m := range currentChain.DialogContent.ChatHistory {
				if m.Role != "system" {
					hasUserOrAiMsg = true
					break
				}
			}
		}

		needSummaryBlock := currentChain != nil && currentChain.NeedsSummary &&
			(currentChain.BranchColor == GreenNode || hasUserOrAiMsg)

		// Validation: A summary must exist prior to forking, otherwise reject
		if currentChain == nil || currentChain.DialogAbstract == "" || needSummaryBlock {
			mu.Unlock()
			logPrintf("%s [Fork] Action rejected (412): a summary is required on current node prior to forking\n", tagWarn)
			w.WriteHeader(http.StatusPreconditionFailed) // 412
			json.NewEncoder(w).Encode(map[string]string{
				"error": "A summary and archive are required on the main branch before forking.",
			})
			return
		}

		// Inherit summary by default
		withSummary := true
		if r.Method == http.MethodPost {
			var req ForkSideRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err == nil {
				withSummary = req.WithSummary
			}
		}

		// Validation：Disallow isolated fork on side branch (GreenNode); must inherit summary.
		if currentChain != nil && currentChain.BranchColor == GreenNode && !withSummary {
			logPrintf("%s [Fork] Detected side branch; isolated fork is prohibited, forcing withSummary=true\n", tagWarn)
			withSummary = true
		}

		var parentAbstract string
		if currentChain != nil {
			parentAbstract = currentChain.DialogAbstract
			parentPrompt := currentChain.PromptID
			// Create side branch child node and point currentChain to the new branch
			currentChain = currentChain.AppendSideBranchNode(withSummary)
			currentChain.PromptID = parentPrompt
		}
		mu.Unlock()

		if currentChain != nil {
			if err := saveCurrentChain(); err != nil {
				logPrintf("%s Failed to persist side branch fork: %v\n", tagError, err)
				http.Error(w, "Failed to persist branch: "+err.Error(), http.StatusInternalServerError)
				return
			}

			preview := strings.ReplaceAll(safeTruncate(parentAbstract, 60), "\n", " ")
			logPrintf("%s [Fork] Side branch successfully created & activated (Green Node)!\n", tagOK)
			logPrintf("  - Inherited Summary : %v (\"%s...\")\n", withSummary, preview)
			logPrintf("  - Vector Isolation  : Vector DB cleared to isolate side exploration\n")
			logPrintf("  - Active Pointer    : Moved to new green side branch (chain_history.json saved)\n")
		}

		w.WriteHeader(http.StatusOK)
	})

	// Merge side branch back to main branch: insert side branch summary as a new node at the end of the main branch
	http.HandleFunc("/api/merge", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()

		if rootChain == nil || currentChain == nil {
			mu.Unlock()
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": "Dialogue session not initialized"})
			return
		}

		hasUserOrAiMsg := false
		if currentChain.DialogContent != nil {
			for _, m := range currentChain.DialogContent.ChatHistory {
				if m.Role != "system" {
					hasUserOrAiMsg = true
					break
				}
			}
		}

		if currentChain.DialogAbstract == "" || (currentChain.NeedsSummary && hasUserOrAiMsg) {
			mu.Unlock()
			w.WriteHeader(http.StatusPreconditionFailed) // 412
			json.NewEncoder(w).Encode(map[string]string{
				"error": "Side branch summary has not been generated yet, please generate summary before merging.",
			})
			return
		}

		// Execute merge logic
		// rootChain is needed for DFS path searching
		// currentChain is the leaf node of the side branch carrying the summary
		newNode, err := rootChain.Merge(currentChain)

		if err != nil {
			mu.Unlock()
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}

		// Crucial step: point the user's active pointer back to the newly merged main line node
		currentChain = newNode

		if currentChain != nil && currentChain.PromptID != "" {
			setActivePrompt(currentChain.PromptID)
		}
		mu.Unlock()

		// Persist state to file
		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Failed to persist merged chain: %v\n", tagError, err)
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "Failed to persist merge"})
			return
		}
		// log
		preview := strings.ReplaceAll(safeTruncate(newNode.DialogAbstract, 60), "\n", " ")
		logPrintf("%s [Merge] Side branch successfully merged & grafted into main branch tail!\n", tagOK)
		logPrintf("  - Merged Abstract: \"%s...\"\n", preview)
		logPrintf("  - Topology Action: Side branch archived to HistoryArchives and pruned from fork node\n")
		logPrintf("  - Active Pointer  : Pointed to new convergence main node (chain_history.json saved)\n")

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"status":  "success",
			"message": "Side branch successfully merged into the end of main branch",
		})
	})

	http.HandleFunc("/api/generate-abstract", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			CustomUrl string `json:"custom_url"`
			CustomKey string `json:"custom_key"`
		}
		json.NewDecoder(r.Body).Decode(&body)

		if body.CustomKey == "" {
			authHeader := r.Header.Get("Authorization")
			body.CustomKey = strings.TrimPrefix(authHeader, "Bearer ")
		}

		mu.Lock()
		targetChain := currentChain
		mu.Unlock()

		w.Header().Set("Content-Type", "application/json")

		// If the node does not exist, return 400 Bad Request
		if targetChain == nil {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{
				"error": "Current node does not exist, unable to generate summary",
			})
			return
		}

		// Call AI to generate summary
		abstract, err := targetChain.GenerateAbstract(body.CustomUrl, body.CustomKey)

		// Catch any error (timeout, 401, network failure, empty history, etc.)
		if err != nil {
			if err.Error() == "AUTH_ERROR" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}

			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{
				"error": "Failed to generate summary: " + err.Error(),
			})
			return
		}

		// Reject and return error if summary is empty after trimming
		if strings.TrimSpace(abstract) == "" {
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{
				"error": "LLM returned an empty summary, rejected by system",
			})
			return
		}

		// Persist state to file and respond with success only when content is not empty
		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Failed to persist generated abstract: %v\n", tagError, err)
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "Failed to persist abstract"})
			return
		}

		json.NewEncoder(w).Encode(map[string]string{
			"abstract": abstract,
		})

	})

	http.HandleFunc("/api/switch-side-to-main", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()

		if rootChain == nil || currentChain == nil {
			mu.Unlock()
			w.WriteHeader(http.StatusBadRequest)
			return
		}

		forkNode := rootChain.BackToMainForkedNode(currentChain)

		if forkNode != nil && forkNode.DialogSide != nil {
			markChainDiscarded(forkNode.DialogSide)
		} else if currentChain.BranchColor == GreenNode {
			markChainDiscarded(currentChain)
		}

		// If fork point not found, it is already on the main branch or tree structure is abnormal
		if forkNode == nil {
			// Fallback: point currentChain directly to the tail of the main branch
			currentChain = rootChain
			for currentChain.DialogMain != nil {
				currentChain = currentChain.DialogMain
			}
		} else {
			// Return to canonical branch: locate the current tail of the main branch
			mainTail := rootChain
			for mainTail.DialogMain != nil {
				mainTail = mainTail.DialogMain
			}
			currentChain = mainTail
		}

		if currentChain != nil && currentChain.PromptID != "" {
			setActivePrompt(currentChain.PromptID)
		}
		mu.Unlock()

		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Failed to persist switch to main branch: %v\n", tagError, err)
			w.WriteHeader(http.StatusInternalServerError)
			return
		}

		// log
		tailPreview := "(empty / new chapter)"
		if currentChain.DialogAbstract != "" {
			tailPreview = strings.ReplaceAll(safeTruncate(currentChain.DialogAbstract, 60), "\n", " ") + "..."
		}
		logPrintf("%s [Switch] Successfully switched from side branch to main branch tail!\n", tagOK)
		logPrintf("  - Active Main Tail Node: \"%s\"\n", tailPreview)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"status":  "success",
			"message": "Side branch discarded, returned to main branch tail",
		})
	})

	// API endpoint for editing summary
	http.HandleFunc("/api/edit-abstract", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Abstract string `json:"abstract"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "Bad Request", http.StatusBadRequest)
			return
		}

		mu.Lock()

		if currentChain != nil {
			currentChain.EditAbstract(body.Abstract)
			mu.Unlock()

			if err := saveCurrentChain(); err != nil {
				logPrintf("%s Failed to persist edited abstract: %v\n", tagError, err)
				http.Error(w, "Failed to persist abstract", http.StatusInternalServerError)
				return
			}

			w.WriteHeader(http.StatusOK)
			json.NewEncoder(w).Encode(map[string]string{"status": "success"})
			return
		}

		mu.Unlock()
		http.Error(w, "Node not found", http.StatusNotFound)
	})

	http.HandleFunc("/api/archive-main", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			SkipIfEmpty bool `json:"skip_if_empty"`
		}
		if r.Body != nil {
			_ = json.NewDecoder(r.Body).Decode(&req)
		}

		mu.Lock()

		if currentChain == nil {
			mu.Unlock()
			http.Error(w, "Not initialized", http.StatusBadRequest)
			return
		}

		// Validation: archive action is strictly limited to the main branch
		if currentChain.BranchColor != YellowNode {
			mu.Unlock()
			w.WriteHeader(http.StatusForbidden)
			json.NewEncoder(w).Encode(map[string]string{"error": "Archiving is only permitted on the main branch"})
			return
		}

		hasUserOrAiMsg := false
		if currentChain.DialogContent != nil {
			for _, m := range currentChain.DialogContent.ChatHistory {
				if m.Role != "system" {
					hasUserOrAiMsg = true
					break
				}
			}
		}

		if req.SkipIfEmpty && !hasUserOrAiMsg && currentChain.DialogAbstract != "" {
			mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]string{
				"status":  "success",
				"message": "Already at an archived empty node, ready to fork",
			})
			return
		}

		// Validation: no new dialogue yet on current node (already compressed)
		if !hasUserOrAiMsg {
			mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusPreconditionFailed) // 412
			json.NewEncoder(w).Encode(map[string]string{
				"error": "Nothing to compress: the current node has already been compressed and has no new dialogue.",
			})
			return
		}

		// Validation: a summary must exist and be up-to-date prior to archiving
		if currentChain.DialogAbstract == "" || currentChain.NeedsSummary {
			mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusPreconditionFailed) // 412
			json.NewEncoder(w).Encode(map[string]string{
				"error": "Please click Summary to generate a summary before compressing.",
			})
			return
		}

		// Core operation: spawn a new main branch node
		// This automatically creates newNode and injects the summary as a system message
		oldAbstract := currentChain.DialogAbstract
		newNode := currentChain.AppendMainBranchNode()

		// Update pointer and persist state
		currentChain = newNode
		mu.Unlock()

		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Failed to persist main branch archive: %v\n", tagError, err)
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "Failed to persist archive"})
			return
		}

		preview := strings.ReplaceAll(safeTruncate(oldAbstract, 60), "\n", " ")
		logPrintf("%s [Archive] Main branch archived successfully! Started new chapter (chain_history.json updated)\n", tagOK)
		logPrintf("  - Inherited Summary: \"%s...\"\n", preview)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"status":  "success",
			"message": "Main branch archived, started a new chapter",
		})
	})

	// API endpoint for rolling back to the previous summary checkpoint within the current branch
	http.HandleFunc("/api/rollback-summary", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		var req struct {
			CustomUrl string `json:"custom_url"`
		}
		if r.Body != nil {
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil && err != io.EOF {
				w.WriteHeader(http.StatusBadRequest)
				json.NewEncoder(w).Encode(map[string]string{"error": "Malformed JSON request body"})
				return
			}
		}
		if req.CustomUrl == "" {
			req.CustomUrl = r.URL.Query().Get("custom_url")
		}

		mu.Lock()
		if rootChain == nil || currentChain == nil {
			mu.Unlock()
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": "Dialogue session not initialized"})
			return
		}

		// Execute same-branch summary rollback
		parentNode, err := rootChain.RollbackPreviousSummary(currentChain)
		if err != nil {
			mu.Unlock()
			logPrintf("%s [Rollback] Action rejected: %v\n", tagWarn, err)
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}

		// Repoint active pointer to parent checkpoint node
		currentChain = parentNode

		// Restore active persona prompt from parent node
		if currentChain != nil && currentChain.PromptID != "" {
			setActivePrompt(currentChain.PromptID)
		}
		mu.Unlock()

		// Persist pruned tree to session JSON file
		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Failed to persist rollback chain: %v\n", tagError, err)
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "Failed to persist rollback"})
			return
		}

		// Erase KV cache to prevent stale attention context pollution
		eraseAllLlamaSlots(req.CustomUrl)

		logPrintf("%s [Rollback] Successfully rolled back to previous checkpoint in current branch!\n", tagOK)
		logPrintf("  - Active Branch : %s\n", getCurrentBranchName(currentChain))
		logPrintf("  - Active Prompt : %s\n", currentChain.PromptID)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{
			"status":  "success",
			"message": "Successfully rolled back to previous checkpoint",
		})
	})

	http.HandleFunc("/api/search/credits", apiSearchCreditsHandler)

	http.HandleFunc("/api/upload-doc", uploadDocHandler)
	http.HandleFunc("/api/doc-content", apiDocContentHandler)
	http.HandleFunc("/api/edit-latest-ai", editLatestAiHandler)

	// ==================== SESSION CRUD ROUTES ====================

	// 1. List all sessions
	http.HandleFunc("/api/sessions", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")

		if sessionStore == nil {
			http.Error(w, "Session store not initialized", http.StatusInternalServerError)
			return
		}

		sessions := sessionStore.ListSessions()
		activeFile := sessionStore.GetActiveFilename()

		type sessionResponseItem struct {
			File      string `json:"file"`
			Title     string `json:"title"`
			CreatedAt int64  `json:"created_at"`
			UpdatedAt int64  `json:"updated_at"`
			IsCurrent bool   `json:"is_current"`
		}

		resp := make([]sessionResponseItem, len(sessions))
		for i, s := range sessions {
			resp[i] = sessionResponseItem{
				File:      s.File,
				Title:     s.Title,
				CreatedAt: s.CreatedAt,
				UpdatedAt: s.UpdatedAt,
				IsCurrent: s.File == activeFile,
			}
		}

		if err := json.NewEncoder(w).Encode(resp); err != nil {
			logPrintf("%s Failed to encode sessions list: %v\n", tagError, err)
		}
	})

	// 2. Create new session (Push to topmost)
	http.HandleFunc("/api/sessions/create", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")

		if sessionStore == nil {
			http.Error(w, "Session store not initialized", http.StatusInternalServerError)
			return
		}

		// Save current session before creating a new one
		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Warning: failed to save current session before creating new: %v\n", tagWarn, err)
		}

		var req struct {
			Title string `json:"title"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)

		// Create session entry in index
		newMeta, err := sessionStore.CreateSession(req.Title)
		if err != nil {
			http.Error(w, "Failed to create session: "+err.Error(), http.StatusInternalServerError)
			return
		}

		// Initialize fresh tree in memory and assign to rootChain
		mu.Lock()
		rootChain = NewChatChain()
		rootChain.PromptID = config.Active
		currentChain = rootChain
		mu.Unlock()

		// Persist the fresh empty tree into the newly allocated file
		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Failed to initialize empty file for new session '%s': %v\n", tagError, newMeta.File, err)
			http.Error(w, "Failed to persist new session file: "+err.Error(), http.StatusInternalServerError)
			return
		}

		// Clear KV cache and vector DB for fresh conversation
		customURL := r.URL.Query().Get("custom_url")
		eraseAllLlamaSlots(customURL)
		if err := ClearVectorDB(); err != nil {
			logPrintf("%s Failed to reset vector DB on create session: %v\n", tagWarn, err)
		}

		logPrintf("%s Created and activated new session '%s' (Title: \"%s\")\n", tagOK, newMeta.File, newMeta.Title)

		w.WriteHeader(http.StatusCreated)
		if err := json.NewEncoder(w).Encode(newMeta); err != nil {
			logPrintf("%s Failed to encode new session response: %v\n", tagError, err)
		}
	})

	// 3. Switch active session
	http.HandleFunc("/api/sessions/switch", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		var req struct {
			File string `json:"file"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.File) == "" {
			http.Error(w, "Invalid session filename", http.StatusBadRequest)
			return
		}

		if sessionStore == nil {
			http.Error(w, "Session store not initialized", http.StatusInternalServerError)
			return
		}

		targetFile := filepath.Base(req.File)
		if targetFile == sessionStore.GetActiveFilename() {
			w.WriteHeader(http.StatusOK)
			return // Already active, noop
		}

		// Save current conversation before switching
		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Warning: failed to save current session before switching: %v\n", tagWarn, err)
		}

		// Switch pointer in store
		if err := sessionStore.SwitchActive(targetFile); err != nil {
			http.Error(w, "Session not found: "+err.Error(), http.StatusNotFound)
			return
		}

		// Load target session from disk
		targetPath := sessionStore.GetActiveFilePath()
		loadedRoot, err := LoadChainFromFile(targetPath)
		if err != nil {
			logPrintf("%s Failed to load target session '%s': %v\n", tagError, targetPath, err)
			http.Error(w, "Failed to load session file", http.StatusInternalServerError)
			return
		}

		// Atomically swap memory pointers
		mu.Lock()
		rootChain = loadedRoot
		currentChain = rootChain
		for currentChain.DialogMain != nil {
			currentChain = currentChain.DialogMain
		}
		activePID := currentChain.PromptID
		mu.Unlock()

		if activePID != "" {
			setActivePrompt(activePID)
		}

		// Clear KV cache and vector DB to isolate context
		customURL := r.URL.Query().Get("custom_url")
		eraseAllLlamaSlots(customURL)
		if err := ClearVectorDB(); err != nil {
			logPrintf("%s Failed to reset vector DB on session switch: %v\n", tagWarn, err)
		}

		logPrintf("%s Switched active session to '%s'\n", tagOK, targetFile)
		w.WriteHeader(http.StatusOK)
	})

	// 4. Rename session title
	http.HandleFunc("/api/sessions/rename", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		var req struct {
			File  string `json:"file"`
			Title string `json:"title"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "Invalid request body", http.StatusBadRequest)
			return
		}

		if sessionStore == nil {
			http.Error(w, "Session store not initialized", http.StatusInternalServerError)
			return
		}

		if err := sessionStore.RenameSession(req.File, req.Title); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		logPrintf("%s Renamed session '%s' to \"%s\"\n", tagOK, filepath.Base(req.File), strings.TrimSpace(req.Title))
		w.WriteHeader(http.StatusOK)
	})

	// 5. Delete session
	http.HandleFunc("/api/sessions/delete", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		var req struct {
			File string `json:"file"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.File) == "" {
			http.Error(w, "Invalid session filename", http.StatusBadRequest)
			return
		}

		if sessionStore == nil {
			http.Error(w, "Session store not initialized", http.StatusInternalServerError)
			return
		}

		targetFile := filepath.Base(req.File)
		wasActive := (targetFile == sessionStore.GetActiveFilename())

		if err := sessionStore.DeleteSession(targetFile); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		logPrintf("%s Deleted session '%s'\n", tagOK, targetFile)

		// If the active session was deleted, reload the new fallback active session into memory
		if wasActive {
			newActivePath := sessionStore.GetActiveFilePath()
			loadedRoot, err := LoadChainFromFile(newActivePath)
			if err != nil || loadedRoot == nil {
				loadedRoot = NewChatChain()
				loadedRoot.PromptID = config.Active
				mu.Lock()
				rootChain = loadedRoot
				currentChain = rootChain
				mu.Unlock()
				_ = saveCurrentChain()
			} else {
				mu.Lock()
				rootChain = loadedRoot
				currentChain = rootChain
				for currentChain.DialogMain != nil {
					currentChain = currentChain.DialogMain
				}
				activePID := currentChain.PromptID
				mu.Unlock()
				if activePID != "" {
					setActivePrompt(activePID)
				}
			}

			customURL := r.URL.Query().Get("custom_url")
			eraseAllLlamaSlots(customURL)
			_ = ClearVectorDB()
		}

		w.WriteHeader(http.StatusOK)
	})
}
