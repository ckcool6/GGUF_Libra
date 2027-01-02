// Copyright 2026 Lu ZhiYuan
// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"gguf-libra/query"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
)

const defaultSearchGatewayURL = "http://192.168.190.128:8000"

func getSearchGatewayURL(customURL string) string {
	if custom := strings.TrimSpace(customURL); custom != "" {
		return strings.TrimRight(custom, "/")
	}
	return defaultSearchGatewayURL
}

// Dynamically retrieve the current model's maximum n_ctx context limit
func getLlamaMaxCtx(customURL string) int {
	apiURL := "http://127.0.0.1:8021/props"
	if customURL != "" {
		if parsedURL, err := url.Parse(customURL); err == nil && parsedURL.Host != "" {
			apiURL = fmt.Sprintf("%s://%s/props", parsedURL.Scheme, parsedURL.Host)
		}
	}

	// Initiate request using globally shared httpTimeoutClient
	resp, err := httpTimeoutClient.Get(apiURL)
	if err != nil || resp.StatusCode != http.StatusOK {
		return 512 // Fallback to llama.cpp's default minimum of 512 if unavailable
	}
	defer resp.Body.Close()

	var propsData struct {
		DefaultGenerationSettings struct {
			NCtx int `json:"n_ctx"`
		} `json:"default_generation_settings"`
	}

	// Parse response JSON
	if err := json.NewDecoder(resp.Body).Decode(&propsData); err == nil && propsData.DefaultGenerationSettings.NCtx > 0 {
		return propsData.DefaultGenerationSettings.NCtx
	}

	return 512
}

const maxImagesPerMessage = 3

// getMessageImages returns all base64 images attached to a message,
// supporting both the new Images slice and the legacy single Image field.
func getMessageImages(msg Message) []string {
	if len(msg.Images) > 0 {
		return msg.Images
	}
	if msg.Image != "" {
		return []string{msg.Image}
	}
	return nil
}

func getMessageTokens(msg Message) int {
	// Base tokens (Role + Content)
	tokens := 4
	tokens += len(tkm.Encode(msg.Role, nil, nil))
	tokens += len(tkm.Encode(msg.Content, nil, nil))

	// Image tokens
	// Images processed via mmproj occupy fixed visual token slots.
	// 1024 per image is a conservative and standard estimation.
	if imgs := getMessageImages(msg); len(imgs) > 0 {
		tokens += 1024 * len(imgs)
	}
	return tokens
}

func filterMessagesByToken(history []Message, maxTokens int) []Message {
	var result []Message
	var systemBackdrops []Message // Stores archived background summaries
	totalTokens := 0

	// Calculate tokens for the global system prompt (persona)
	if systemPrompt.Content != "" {
		totalTokens += getMessageTokens(systemPrompt)
	}

	// Preprocess: extract all archived background summaries from history (system role matching keywords)
	// These are critical context and must be retained with highest priority
	for _, msg := range history {
		if msg.Role == "system" && (strings.Contains(msg.Content, "Previous Context") || strings.Contains(msg.Content, "Context Summary")) {
			tokens := getMessageTokens(msg)
			if totalTokens+tokens <= maxTokens {
				totalTokens += tokens
				systemBackdrops = append(systemBackdrops, msg)
			}
		}
	}

	// Process regular chat turns (user / assistant) in reverse chronological order
	for i := len(history) - 1; i >= 0; i-- {
		msg := history[i]

		// Skip system messages as they have already been processed above
		if msg.Role == "system" {
			continue
		}

		msgTokens := getMessageTokens(msg)

		if len(result) > 0 && totalTokens+msgTokens > maxTokens {
			break // Stop including older messages once token limit is reached
		}

		totalTokens += msgTokens
		result = append(result, msg)
	}

	// Restore original chronological order (reversed from the loop above)
	for i, j := 0, len(result)-1; i < j; i, j = i+1, j-1 {
		result[i], result[j] = result[j], result[i]
	}

	// Final assembly: [Global persona] + [Archived background summaries] + [Recent dialogue turns]
	finalMessages := []Message{}
	if systemPrompt.Content != "" {
		finalMessages = append(finalMessages, systemPrompt)
	}
	finalMessages = append(finalMessages, systemBackdrops...)
	finalMessages = append(finalMessages, result...)

	return finalMessages
}

func chatHandler(w http.ResponseWriter, r *http.Request) {
	var body reqBody
	if err := parse_input(r, w, &body); err != nil {
		return
	}

	// Normalize and validate attached images (max 3 per message, backward-compatible with legacy Image field)
	if len(body.Images) == 0 && body.Image != "" {
		body.Images = []string{body.Image}
	}
	var cleanedImages []string
	for _, img := range body.Images {
		if strings.TrimSpace(img) != "" {
			cleanedImages = append(cleanedImages, img)
		}
	}
	if len(cleanedImages) > maxImagesPerMessage {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{
			"error": fmt.Sprintf("Maximum %d images allowed per message.", maxImagesPerMessage),
		})
		return
	}
	body.Images = cleanedImages
	body.Image = "" // Prevent duplicating base64 data in history JSON

	// Acquire local reference and immediately release global mutex
	mu.Lock()
	localChain := currentChain
	mu.Unlock()

	if localChain == nil {
		http.Error(w, "No active chain", http.StatusBadRequest)
		return
	}

	// =========================================================================
	// Web Search
	// =========================================================================
	var searchSources []SearchSourceItem
	var remainingCredits int

	if body.EnableSearch && strings.TrimSpace(body.Message) != "" {
		logPrintln("====================== Web Search Debug Info ============================")
		logPrintf("%s Performing web search for query: %s\n", tagInfo, body.Message)

		sources, searchedAt, credits, optQuery, sErr := performWebSearch(body.Message, body.SearchKey, body.CustomSearchGatewayUrl)
		if sErr != nil {
			logPrintf("%s Web search failed: %v\n", tagWarn, sErr)
		} else {
			searchSources = sources
			remainingCredits = credits
			body.SearchContext = formatSearchContextForLLM(sources, searchedAt)
			if optQuery != "" {
				logPrintf("%s Extracted keywords: \033[90m[%s]\033[0m\n", tagInfo, optQuery)
			}
			logPrintf("%s Web search successful, fetched %d source(s), credits remaining: %d\n", tagOK, len(sources), credits)
		}
		logPrintln("=========================================================================")
	}

	// =========================================================================
	// Vector database retrieval (fine-grained document facts)
	// =========================================================================
	embURL := getEmbeddingsURL(body.CustomEmbeddingUrl)
	ctx := context.WithValue(r.Context(), embeddingURLKey, embURL)

	if auth := r.Header.Get("Authorization"); auth != "" {
		ctx = context.WithValue(ctx, "auth_header", auth)
	} else if body.CustomKey != "" {
		ctx = context.WithValue(ctx, "auth_header", "Bearer "+body.CustomKey)
	}

	ragSources, vErr := queryVectorDBWithSources(ctx, body.Message, 5)

	logPrintln("====================== RAG Vector Debug Info ============================")
	logPrintf("User query: %s\n", body.Message)
	if vErr != nil {
		logPrintf("%s Retrieval error: %v\n", tagWarn, vErr)
	} else if len(ragSources) == 0 {
		logPrintf("%s \033[38;2;230;130;50mMissed\033[0m No relevant snippets matched\n", tagInfo)
	} else {
		logPrintf("%s Retrieval successful, \033[1;34mmatched\033[0m %d snippet(s)\n", tagOK, len(ragSources))
		for _, src := range ragSources {
			// Collapse newlines and indentation spaces for compact single-line preview.
			compact := strings.Join(strings.Fields(truncateRunes(src.Content, 300)), " ")
			logPrintf("  [D%d] %s (Chunk #%d, Sim: %.4f) -> %s...\n",
				src.Index, src.File, src.ChunkIndex+1, src.Similarity, truncateRunes(compact, 140))
		}
	}
	logPrintln("=========================================================================")

	// =========================================================================
	// Core addition: Topological chain-of-thought retrieval (data.bin) + detailed logs
	// =========================================================================
	var thoughtChainSnippet string

	if queryEngine != nil {
		logPrintln("====================== Chain DB Debug Info ==============================")

		// Query active top 15% memory pool (pass 0 to let dynamic retention take over)
		qRes, qErr := queryEngine.QuerySemantic(ctx, body.Message, 0, llamaEmbeddingFunc)

		if qErr != nil {
			// ==========================================
			// Case 1: Missed new tree -> Evaluate TTL retention protection
			// ==========================================
			if localChain.ActiveThoughtChain != "" && localChain.ThoughtChainTTL > 0 {
				// Follow-up query: decrement TTL counter by 1 and retain active memory
				localChain.ThoughtChainTTL--
				thoughtChainSnippet = localChain.ActiveThoughtChain
				logPrintf("%s [Chain of Thought] Semantic query missed, inheriting previous ActiveThoughtChain (remaining TTL: %d)\n",
					tagInfo, localChain.ThoughtChainTTL)
			} else {
				// TTL exhausted or no active chain; fully purge context to prevent stale memory leakage
				thoughtChainSnippet = ""
				localChain.ActiveThoughtChain = ""
				localChain.ThoughtChainTTL = 0
				logPrintf("%s [Chain of Thought] %v; thought chain expired, retaining natural context\n", tagInfo, qErr)
			}

		} else {
			// ==========================================
			// Case 2: New tree matched! Activate and reset TTL to 3
			// ==========================================
			logPrintf("========= %s Matched & Anchored New Thought Tree (data.bin) ========\n", tagMatch)
			logPrintf("%s Matched chain activated (LogicT: \033[1;35m%.4f\033[0m)\n", tagOK, qRes.Record.LogicT)
			logPrintf("  - Matched Tree UUID : %d\n", qRes.Record.UUID)
			logPrintf("  - Tree Date/Time    : %s\n", qRes.Record.Date)
			logPrintf("  - Matched Keyword   : [%s]\n", qRes.Record.Keyword)
			logPrintf("  - Derivation Chain  : %v (%d reasoning steps)\n", qRes.NodePath, len(qRes.EdgePath))

			// Assemble chain-of-thought prompt snippet (Prompt retains 100% full text, logs remain truncated)
			const maxLogLen = 60

			var rawNodes []string
			var logSnippets []string

			for i, step := range qRes.EdgePath {
				pText := strings.TrimSpace(step.ParentText)
				cText := strings.TrimSpace(step.ChildText)

				if pText == cText || cText == "" {
					logPrintf("\033[93m[WARN]\033[0m Skipped step (Edge %d: Node %d -> Node %d), reason: pText==cText (%v), cText is empty (%v)\n",
						i+1, step.ParentID, step.ChildID, pText == cText, cText == "")
					continue
				}

				if len(rawNodes) == 0 {
					cleanP := strings.ReplaceAll(pText, "\n", " ")
					rawNodes = append(rawNodes, cleanP)
				}
				cleanC := strings.ReplaceAll(cText, "\n", " ")
				rawNodes = append(rawNodes, cleanC)
			}

			// Build two separate representations:
			// 1. fullSnippets -> Full, unadulterated text dispatched to the LLM prompt
			// 2. logSnippets  -> Truncated text solely for clean terminal log visibility
			var fullSnippets []string
			for idx, text := range rawNodes {
				// Full representation for prompt
				fullSnippets = append(fullSnippets, fmt.Sprintf("%d. [%s]", idx+1, text))

				// Truncated representation for logs
				t := truncateRunes(text, maxLogLen)
				if len([]rune(text)) > maxLogLen && !strings.HasSuffix(t, "...") {
					t += "..."
				}
				logSnippets = append(logSnippets, fmt.Sprintf("%d. [%s]", idx+1, t))
			}

			fullStepsContent := strings.Join(fullSnippets, " -> ")
			logStepsContent := strings.Join(logSnippets, " -> ")

			// Keep terminal logs clean and compact
			logPrintf("%s Pure reasoning steps:\n  %s\n", tagInfo, logStepsContent)

			// Inject 100% complete text into the LLM prompt
			thoughtChainSnippet = fmt.Sprintf(
				"[VERIFIED HISTORICAL PROGRESSION]:\n"+
					"The timeline below records the actual derivation steps and discussion context behind the current topic.\n"+
					"INSTRUCTION:\n"+
					"1. If the user asks about the background, derivation, reasons, or how the conclusion was reached (e.g., 'how did we arrive at this', 'why'), naturally trace and explain the progression step-by-step based on the timeline above (from early topics to current conclusions).\n"+
					"2. For general questions, answer directly and use the timeline only as silent context; do NOT unprompted recount or list the steps.\n"+
					"3. Speak naturally and conversationally without bullet points, numbered lists, or step labels.\n"+
					"  %s\n",
				fullStepsContent,
			)

			// Persist assembled thought chain to current branch and allocate 3 retention turns
			localChain.ActiveThoughtChain = thoughtChainSnippet
			localChain.ThoughtChainTTL = 3

			// Log the first and last steps as a concise preview
			if len(qRes.EdgePath) > 0 {
				firstStep := qRes.EdgePath[0]
				lastStep := qRes.EdgePath[len(qRes.EdgePath)-1]
				logPrintf("  - Initial Step : [%d] %s... -> [%d] %s...\n",
					firstStep.ParentID, truncateRunes(firstStep.ParentText, 20),
					firstStep.ChildID, truncateRunes(firstStep.ChildText, 20))
				logPrintf("  - Terminal Step: [%d] -> [%d] %s...\n",
					lastStep.ParentID, lastStep.ChildID, truncateRunes(lastStep.ChildText, 30))
			}
		}

		logPrintln("=========================================================================")
	}

	// =========================================================================
	// Hybrid context augmentation (chain-of-thought + reference docs + user query)
	// =========================================================================
	var promptPrefix strings.Builder

	// Causal chain-of-thought
	if thoughtChainSnippet != "" {
		promptPrefix.WriteString(thoughtChainSnippet)
	}

	// Vector DB reference documents formatted with [D1], [D2] citation markers
	if vErr == nil && len(ragSources) > 0 {
		promptPrefix.WriteString("[Reference Context]:\n")
		for _, src := range ragSources {
			truncNote := ""
			if src.Truncated {
				truncNote = fmt.Sprintf(" | WARNING: Partial excerpt (%d/%d chunks of oversized \"%s\" due to context limit)",
					src.RecalledChunks, src.TotalScopeChunks, src.ScopeLabel)
			}
			promptPrefix.WriteString(fmt.Sprintf("Document [D%d] (File: %s | Chunk #%d%s):\n%s\n---\n",
				src.Index, src.File, src.ChunkIndex+1, truncNote, src.Content))
		}
		promptPrefix.WriteString("Citation Instructions: When referencing the document excerpts above, cite them individually using separate brackets like [D1] or [D1][D2] (do NOT combine them like [D1, D2]).\n\n")
	}

	// Web Search reference results
	if body.SearchContext != "" {
		promptPrefix.WriteString(body.SearchContext)
		promptPrefix.WriteString("\n\n")
	}

	if promptPrefix.Len() > 0 {
		promptPrefix.WriteString("Respond to the user's message strictly based on the context and reasoning history provided above:\n\n")
	}

	// =========================================================================
	// Load history and dispatch request to local model (isolate UI display from model input)
	// =========================================================================
	// Calculate token count for the silently prepended context (thought chain + RAG + web search)
	prefixStr := promptPrefix.String()
	prefixTokens := 0
	if prefixStr != "" && tkm != nil {
		prefixTokens = len(tkm.Encode(prefixStr, nil, nil))
		logPrintf("%s [Context Budget] Silent prompt prefix tokens: %d\n", tagInfo, prefixTokens)
	}

	// Fetch max context once per request and trim old history with prefixTokens deducted
	originalUserMsg := body.Message
	maxCtx := getLlamaMaxCtx(body.CustomUrl)
	prepareSendHistory(localChain, &body, maxCtx, prefixTokens)

	// If prompt prefix exists, only augment the last message in SendHistory destined for the model
	if prefixStr != "" && len(localChain.DialogContent.SendHistory) > 0 {
		lastIdx := len(localChain.DialogContent.SendHistory) - 1
		enhancedPrompt := prefixStr + originalUserMsg

		// Augment only the payload dispatched to the model
		localChain.DialogContent.SendHistory[lastIdx].Content = enhancedPrompt
		body.Message = enhancedPrompt // Maintain compatibility with sendRequestToLlama
	}

	// Verify that the final assembled payload fits within the available input budget
	reserveTokens := 2048
	if maxCtx/5 < reserveTokens {
		reserveTokens = maxCtx / 5
	}
	totalInputBudget := maxCtx - reserveTokens
	if totalInputBudget < 100 {
		totalInputBudget = 100
	}

	actualPromptTokens := 0
	for _, msg := range localChain.DialogContent.SendHistory {
		actualPromptTokens += getMessageTokens(msg)
	}

	if actualPromptTokens > totalInputBudget {
		rollbackHistory(localChain)
		errMsg := fmt.Sprintf(
			"Context limit exceeded (~%d tokens required, input budget is %d / n_ctx=%d). Please increase n_ctx.",
			actualPromptTokens, totalInputBudget, maxCtx,
		)
		logPrintf("%s [Context Budget] %s\n", tagWarn, errMsg)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": errMsg})
		return
	}

	resp, err := sendRequestToLlama(r, &body, localChain.DialogContent.SendHistory)
	if err != nil {
		logPrintf("%s Failed to connect to llama.cpp service: %v\n", tagError, err)
		rollbackHistory(localChain)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]string{"error": "Local API request failed"})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusUnauthorized {
		rollbackHistory(localChain)
		w.WriteHeader(http.StatusUnauthorized)
		return
	}

	if resp.StatusCode != http.StatusOK {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
		rollbackHistory(localChain)
		logPrintf("%s llama.cpp returned HTTP %d: %s\n", tagError, resp.StatusCode, strings.TrimSpace(string(errBody)))

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(resp.StatusCode)

		errMsg := strings.TrimSpace(string(errBody))
		var llamaErr struct {
			Error json.RawMessage `json:"error"`
		}
		if json.Unmarshal(errBody, &llamaErr) == nil && len(llamaErr.Error) > 0 {
			var errObj struct {
				Message string `json:"message"`
			}
			var errStr string
			if json.Unmarshal(llamaErr.Error, &errObj) == nil && errObj.Message != "" {
				errMsg = errObj.Message
			} else if json.Unmarshal(llamaErr.Error, &errStr) == nil && errStr != "" {
				errMsg = errStr
			}
		}
		if errMsg == "" {
			errMsg = fmt.Sprintf("llama.cpp error (HTTP %d)", resp.StatusCode)
		}
		json.NewEncoder(w).Encode(map[string]string{"error": errMsg})
		return
	}

	// Streaming transfer and post-processing
	aiFullContent, stats, streamSuccess := forwardStreamData(w, r, resp.Body, searchSources, ragSources, remainingCredits, actualPromptTokens)

	if streamSuccess || aiFullContent != "" {
		mu.Lock()
		localChain.DialogContent.ChatHistory = append(localChain.DialogContent.ChatHistory, Message{
			Role:          "assistant",
			Content:       aiFullContent,
			RagSources:    ragSources,    // Persist RAG sources for clickable citations in history
			SearchSources: searchSources, // Persist web search sources for clickable citations in history
			CreatedAt:     time.Now().UnixMilli(),
			Model:         stats.Model,
			PromptTokens:  actualPromptTokens,
			Tokens:        stats.Tokens,
			Elapsed:       stats.Elapsed,
		})
		localChain.NeedsSummary = true
		mu.Unlock()

		// save to json file
		if err := saveCurrentChain(); err != nil {
			logPrintf("%s Failed to persist conversation after AI response: %v\n", tagError, err)
		} else {
			// Bump session to index 0 (topmost) only if disk persistence succeeded
			if sessionStore != nil {
				if touchErr := sessionStore.TouchActive(truncateRunes(originalUserMsg, 24)); touchErr != nil {
					logPrintf("%s Warning: failed to touch active session in index: %v\n", tagWarn, touchErr)
				}
			}
		}
	} else {
		rollbackHistory(localChain)
	}
}

func prepareSendHistory(chain *chatChain, body *reqBody, maxCtx int, prefixTokens int) {
	mu.Lock()
	defer mu.Unlock()

	if chain == nil || chain.DialogContent == nil {
		return
	}

	// Message entry must preserve attached images (max 3)
	chain.DialogContent.ChatHistory = append(chain.DialogContent.ChatHistory, Message{
		Role:      "user",
		Content:   body.Message,
		Images:    body.Images,
		CreatedAt: time.Now().UnixMilli(),
	})
	chain.DialogContent.UserMsgIndex = len(chain.DialogContent.ChatHistory) - 1

	reserveTokens := 2048
	if maxCtx/5 < reserveTokens {
		reserveTokens = maxCtx / 5
	}

	// Deduct tokens consumed by the silently prepended context (RAG, web search, thought chain)
	safeMaxTokens := maxCtx - reserveTokens - prefixTokens
	if safeMaxTokens < 100 {
		safeMaxTokens = 100
	}

	// Filter messages and populate SendHistory
	chain.DialogContent.SendHistory = filterMessagesByToken(chain.DialogContent.ChatHistory, safeMaxTokens)
}

func rollbackHistory(chain *chatChain) {
	mu.Lock()
	defer mu.Unlock()

	if chain == nil || chain.DialogContent == nil {
		return
	}

	idx := chain.DialogContent.UserMsgIndex
	if idx >= 0 && idx < len(chain.DialogContent.ChatHistory) {
		chain.DialogContent.ChatHistory = append(chain.DialogContent.ChatHistory[:idx], chain.DialogContent.ChatHistory[idx+1:]...)
	}
}

func apiHistoryHandler(w http.ResponseWriter, r *http.Request) {

	w.Header().Set("X-Current-Branch", getCurrentBranchName(currentChain))
	currentPromptID := config.Active
	if currentChain != nil && currentChain.PromptID != "" {
		currentPromptID = currentChain.PromptID
	}
	w.Header().Set("X-Current-Prompt", currentPromptID)

	hasActiveTurns := false
	if currentChain != nil && currentChain.DialogContent != nil {
		for _, m := range currentChain.DialogContent.ChatHistory {
			if m.Role != "system" {
				hasActiveTurns = true
				break
			}
		}
	}
	nodeCompressed := "false"
	if currentChain != nil && !hasActiveTurns {
		nodeCompressed = "true"
	}
	w.Header().Set("X-Node-Compressed", nodeCompressed)
	w.Header().Set("Access-Control-Expose-Headers", "X-Current-Branch, X-Current-Prompt, X-Node-Compressed")

	if rootChain == nil {
		json.NewEncoder(w).Encode([]Message{})
		return
	}

	history := []Message{}

	var collectMessages func(node *chatChain, parentLastIdx int)

	collectMessages = func(node *chatChain, parentLastIdx int) {
		if node == nil {
			return
		}

		nextParentIdx := parentLastIdx
		nodeMsgs := []Message{}

		if node.DialogContent != nil && len(node.DialogContent.ChatHistory) > 0 {
			branchType := getCurrentBranchName(node)

			nodePrompt := node.PromptID
			if nodePrompt == "" {
				nodePrompt = config.Active
			}

			for _, msg := range node.DialogContent.ChatHistory {
				if msg.Role != "system" {
					msg.Branch = branchType
					msg.PromptID = nodePrompt
					msg.Discarded = node.IsDiscarded
					nodeMsgs = append(nodeMsgs, msg)
				}
			}
		}

		if len(nodeMsgs) > 0 {
			lastIdx := len(nodeMsgs) - 1
			if !node.NeedsSummary {
				nodeMsgs[lastIdx].Abstract = node.DialogAbstract
			}

			if len(node.HistoryArchives) > 0 {
				for _, archChain := range node.HistoryArchives {
					archMsgs := extractAllMessages(archChain)
					nodeMsgs[lastIdx].Archives = append(nodeMsgs[lastIdx].Archives, archMsgs)
				}
			}

			history = append(history, nodeMsgs...)
			nextParentIdx = len(history) - 1
		} else if len(node.HistoryArchives) > 0 {
			targetIdx := parentLastIdx
			if targetIdx < 0 || targetIdx >= len(history) {
				targetIdx = len(history) - 1
			}
			if targetIdx >= 0 {
				for _, archChain := range node.HistoryArchives {
					archMsgs := extractAllMessages(archChain)
					history[targetIdx].Archives = append(history[targetIdx].Archives, archMsgs)
				}
			}
		}

		collectMessages(node.DialogSide, nextParentIdx)
		collectMessages(node.DialogMain, nextParentIdx)
	}

	collectMessages(rootChain, -1)

	sort.SliceStable(history, func(i, j int) bool {
		if history[i].CreatedAt == 0 || history[j].CreatedAt == 0 {
			return false
		}
		return history[i].CreatedAt < history[j].CreatedAt
	})
	json.NewEncoder(w).Encode(history)
}

// Helper: Flatten all messages from an archived branch for modal display
func extractAllMessages(node *chatChain) []Message {
	if node == nil {
		return nil
	}
	res := []Message{}
	if node.DialogContent != nil {
		for _, m := range node.DialogContent.ChatHistory {
			if m.Role != "system" {
				res = append(res, m)
			}
		}
	}
	res = append(res, extractAllMessages(node.DialogMain)...)
	res = append(res, extractAllMessages(node.DialogSide)...)
	return res
}

// Helper: Safely retrieve ChatHistory of the current node
func (chain *chatChain) dialogChainContentOrDefault() []Message {
	if chain == nil || chain.DialogContent == nil {
		return []Message{}
	}
	return chain.DialogContent.ChatHistory
}

// Helper: Discard and close response body to reuse connections
func drainAndClose(resp *http.Response) {
	if resp != nil && resp.Body != nil {
		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
	}
}

// Helper: Dispatch an erase action for a specific slot ID
func eraseSingleSlot(baseURL string, slotID int) bool {
	eraseURL := fmt.Sprintf("%s/slots/%d?action=erase", baseURL, slotID)
	req, err := http.NewRequest("POST", eraseURL, nil)
	if err != nil {
		logPrintf("%s [KV Cache] Failed to create erase request for slot %d: %v\n", tagError, slotID, err)
		return false
	}

	resp, err := httpTimeoutClient.Do(req)
	if err != nil {
		logPrintf("%s [KV Cache] Erase slot %d network error: %v\n", tagWarn, slotID, err)
		return false
	}
	defer drainAndClose(resp)

	if resp.StatusCode == http.StatusOK {
		logPrintf("%s [KV Cache] Successfully erased KV cache for slot %d (HTTP 200)\n", tagOK, slotID)
		return true
	}

	logPrintf("%s [KV Cache] Failed to erase slot %d (HTTP status: %d)\n", tagWarn, slotID, resp.StatusCode)
	return false
}

// Dynamically query and erase llama.cpp KV cache across all available slots
func eraseAllLlamaSlots(customURL string) {
	baseURL := "http://127.0.0.1:8021"
	if customURL != "" {
		if parsedURL, err := url.Parse(customURL); err == nil && parsedURL.Host != "" {
			baseURL = fmt.Sprintf("%s://%s", parsedURL.Scheme, parsedURL.Host)
		}
	}

	go func() {
		// Retrieve all active slot states
		resp, err := httpTimeoutClient.Get(baseURL + "/slots")
		if err != nil || resp.StatusCode != http.StatusOK {
			status := 0
			if resp != nil {
				status = resp.StatusCode
				drainAndClose(resp)
			}
			logPrintf("%s [KV Cache] Fetch /slots returned HTTP %d or error (%v). Falling back...\n", tagWarn, status, err)
			// Fallback: attempt to erase default slot 0 if /slots endpoint is unreachable
			eraseSingleSlot(baseURL, 0)
			return
		}
		defer drainAndClose(resp)

		var slots []struct {
			ID int `json:"id"`
		}

		if err := json.NewDecoder(resp.Body).Decode(&slots); err != nil || len(slots) == 0 {
			logPrintf("%s [KV Cache] Empty slots list or JSON decode failed. Falling back...\n", tagWarn)
			// Fallback: attempt to erase default slot 0 if decode fails or empty
			eraseSingleSlot(baseURL, 0)
			return
		}

		// Iterate through and erase each active slot
		successCount := 0
		for _, s := range slots {
			if eraseSingleSlot(baseURL, s.ID) {
				successCount++
			}
		}

		if successCount == len(slots) {
			logPrintf("%s [KV Cache] Successfully cleared KV cache for %d/%d slot(s)\n", tagOK, successCount, len(slots))
		} else if successCount == 0 {
			logPrintf("%s [KV Cache] Failed to clear KV cache for any slot(s) (0/%d)\n", tagWarn, len(slots))
		} else {
			logPrintf("%s [KV Cache] Partially cleared KV cache (%d/%d slot(s))\n", tagWarn, successCount, len(slots))
		}
	}()
}

// apiNewChatHandler resets the active session in-place (clears current conversation tree).
func apiNewChatHandler(w http.ResponseWriter, r *http.Request) {
	mu.Lock()
	// Initialize a clean tree root node in memory for the CURRENT active file
	rootChain = NewChatChain()
	rootChain.PromptID = config.Active
	currentChain = rootChain
	mu.Unlock()

	// Persist the empty tree directly into the active file
	if err := saveCurrentChain(); err != nil {
		logPrintf("%s Failed to reset active session tree on clear: %v\n", tagError, err)
		http.Error(w, "Failed to clear current session", http.StatusInternalServerError)
		return
	}

	// Dynamically erase llama.cpp slot cache
	customURL := r.URL.Query().Get("custom_url")
	eraseAllLlamaSlots(customURL)

	// Clean up vector DB in-memory collections and disk files
	if err := ClearVectorDB(); err != nil {
		logPrintf("%s Failed to reset vector database: %v\n", tagWarn, err)
	} else {
		logPrintf("%s Vector database reset successfully on dialogue clear\n", tagOK)
	}

	// Reload queryEngine (data.bin)
	if newEngine, err := query.NewEngine("data.bin"); err != nil {
		logPrintf("%s Failed to reload data.bin on clear: %v\n", tagError, err)
	} else {
		mu.Lock()
		queryEngine = newEngine
		mu.Unlock()
		logPrintf("%s data.bin reloaded successfully! Total dialogue trees: %d\n", tagOK, len(newEngine.Records))
	}

	logPrintf("%s Current active dialogue cleared in-place (%s)\n", tagOK, sessionStore.GetActiveFilename())
	w.WriteHeader(http.StatusOK)
}

// Query llama.cpp /props endpoint to obtain actual context utilization
func apiLlamaPropsHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")

	customURL := r.URL.Query().Get("custom_url")
	maxCtx := getLlamaMaxCtx(customURL)

	// Calculate token consumption of the active chat history in currentChain
	mu.Lock()
	currentTokens := 0
	if currentChain != nil && currentChain.DialogContent != nil {
		// Reserve headroom for model output tokens
		reserveTokens := 2048
		if maxCtx/5 < reserveTokens {
			reserveTokens = maxCtx / 5
		}
		safeMaxTokens := maxCtx - reserveTokens
		if safeMaxTokens < 100 {
			safeMaxTokens = 100
		}

		// Prune messages using safeMaxTokens to compute effective context tokens dispatched to model
		filteredMsgs := filterMessagesByToken(currentChain.DialogContent.ChatHistory, safeMaxTokens)
		for _, msg := range filteredMsgs {
			currentTokens += getMessageTokens(msg)
		}
	}
	mu.Unlock()

	responseData := map[string]interface{}{
		"default_generation_settings": map[string]interface{}{
			"n_ctx": maxCtx,
		},
		"slots": []map[string]interface{}{
			{
				"n_past": currentTokens,
			},
		},
	}

	json.NewEncoder(w).Encode(responseData)
}

// tool functions
type streamStats struct {
	Model   string
	Tokens  int
	Elapsed float64
}

func forwardStreamData(w http.ResponseWriter, r *http.Request, respBody io.ReadCloser, sources []SearchSourceItem, ragSources []RagSourceItem, credits int, promptTokens int) (string, streamStats, bool) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	sendSSEError := func(msg string) {
		if r.Context().Err() != nil {
			return
		}
		payload, _ := json.Marshal(map[string]interface{}{
			"error": map[string]string{"message": msg},
		})
		fmt.Fprintf(w, "data: %s\n\n", string(payload))
		if flusher != nil {
			flusher.Flush()
		}
	}

	if len(sources) > 0 {
		sourcesPayload, _ := json.Marshal(map[string]interface{}{
			"sources":           sources,
			"remaining_credits": credits,
		})
		fmt.Fprintf(w, "data: %s\n\n", string(sourcesPayload))
		if flusher != nil {
			flusher.Flush()
		}
	}

	// Emit RAG document citation metadata at the beginning of the SSE stream
	if len(ragSources) > 0 {
		ragPayload, _ := json.Marshal(map[string]interface{}{
			"rag_sources": ragSources,
		})
		fmt.Fprintf(w, "data: %s\n\n", string(ragPayload))
		if flusher != nil {
			flusher.Flush()
		}
	}

	// Emit estimated input token count (including silent prefix) at the start of the SSE stream
	if promptTokens > 0 {
		promptPayload, _ := json.Marshal(map[string]interface{}{
			"prompt_tokens": promptTokens,
		})
		fmt.Fprintf(w, "data: %s\n\n", string(promptPayload))
		if flusher != nil {
			flusher.Flush()
		}
	}

	reader := bufio.NewReader(respBody)

	var aiFullContent strings.Builder
	var stats streamStats
	var startTime time.Time
	hasStarted := false
	hasOfficialUsage := false
	streamSuccess := false
	sawErrorChunk := false

Loop:
	for {
		select {
		case <-r.Context().Done():
			logPrintf("\n%s Client disconnected; stopped receiving stream.\n", tagWarn)
			respBody.Close()
			break Loop
		default:
		}

		line, err := reader.ReadBytes('\n')

		if len(line) > 0 {
			trimmed := bytes.TrimSpace(line)

			if bytes.HasPrefix(trimmed, []byte("data: ")) {
				if r.Context().Err() != nil {
					break
				}

				w.Write(trimmed)
				w.Write([]byte("\n\n"))
				if flusher != nil {
					flusher.Flush()
				}

				data := bytes.TrimSpace(bytes.TrimPrefix(trimmed, []byte("data: ")))

				if bytes.Equal(data, []byte("[DONE]")) || bytes.Contains(data, []byte(`"done":true`)) {
					logPrintf("\n> %s\n", tagDone)
					streamSuccess = true
					break
				}

				var streamResp struct {
					Model string          `json:"model"`
					Error json.RawMessage `json:"error"`
					Usage *struct {
						CompletionTokens int `json:"completion_tokens"`
					} `json:"usage"`
					Choices []struct {
						Delta struct {
							Content string `json:"content"`
						} `json:"delta"`
					} `json:"choices"`
				}
				if jsonErr := json.Unmarshal(data, &streamResp); jsonErr == nil {
					if len(streamResp.Error) > 0 && string(streamResp.Error) != "null" {
						sawErrorChunk = true
					}
					if streamResp.Model != "" {
						cleanModel := strings.ReplaceAll(streamResp.Model, "\\", "/")
						if idx := strings.LastIndex(cleanModel, "/"); idx != -1 {
							cleanModel = cleanModel[idx+1:]
						}
						stats.Model = cleanModel
					}
					if streamResp.Usage != nil && streamResp.Usage.CompletionTokens > 0 {
						stats.Tokens = streamResp.Usage.CompletionTokens
						hasOfficialUsage = true
					}
					if len(streamResp.Choices) > 0 {
						content := streamResp.Choices[0].Delta.Content
						if content != "" {
							if !hasStarted {
								startTime = time.Now()
								hasStarted = true
							}
							if !hasOfficialUsage {
								stats.Tokens++
							}
							aiFullContent.WriteString(content)
							fmt.Print(content)
						}
					}
				}
			} else if bytes.HasPrefix(trimmed, []byte("{")) {
				sawErrorChunk = true
				w.Write([]byte("data: "))
				w.Write(trimmed)
				w.Write([]byte("\n\n"))
				if flusher != nil {
					flusher.Flush()
				}
			}
		}

		if err != nil {
			if err != io.EOF {
				logPrintf("%s Non-EOF error encountered while reading stream: %v\n", tagWarn, err)
				sendSSEError(fmt.Sprintf("llama.cpp stream interrupted: %v", err))
			} else if !streamSuccess && !sawErrorChunk {
				sendSSEError("llama.cpp closed stream unexpectedly (possible context size exceeded)")
			}
			break
		}
	}

	if hasStarted {
		stats.Elapsed = time.Since(startTime).Seconds()
	}
	if stats.Model == "" && (streamSuccess || aiFullContent.Len() > 0) {
		stats.Model = "GGUF Model"
	}

	io.Copy(io.Discard, respBody)
	return aiFullContent.String(), stats, streamSuccess
}

func sendRequestToLlama(r *http.Request, body *reqBody, history []Message) (*http.Response, error) {
	formattedMessages := make([]LlamaMessage, 0, len(history))

	for _, m := range history {
		if imgs := getMessageImages(m); len(imgs) > 0 {
			// Images present: construct []LlamaContent slice with text followed by all image_url items
			contentArray := make([]LlamaContent, 0, 1+len(imgs))
			contentArray = append(contentArray, LlamaContent{Type: "text", Text: m.Content})
			for _, img := range imgs {
				contentArray = append(contentArray, LlamaContent{
					Type: "image_url",
					ImageURL: &LlamaImageDetail{
						URL: "data:image/jpeg;base64," + img,
					},
				})
			}
			formattedMessages = append(formattedMessages, LlamaMessage{
				Role:    m.Role,
				Content: contentArray, // interface{} accepts slice
			})
		} else {
			// Text only: direct string assignment
			formattedMessages = append(formattedMessages, LlamaMessage{
				Role:    m.Role,
				Content: m.Content, // interface{} accepts string
			})
		}
	}

	payload := map[string]interface{}{
		"messages": formattedMessages,
		"stream":   true,
	}
	jsonData, _ := json.Marshal(payload)

	apiURL := "http://127.0.0.1:8021/v1/chat/completions"
	if body.CustomUrl != "" {
		apiURL = body.CustomUrl
	}

	req, err := http.NewRequestWithContext(r.Context(), "POST", apiURL, bytes.NewBuffer(jsonData))
	if err != nil {
		return nil, err
	}

	req.Header.Set("Content-Type", "application/json")

	// Prioritize custom API key from JSON body
	if body.CustomKey != "" {
		req.Header.Set("Authorization", "Bearer "+body.CustomKey)
	} else {
		// If absent in body, forward the Authorization header received from the client
		// Sent via client getHeaders(): "Bearer your_key"
		if auth := r.Header.Get("Authorization"); auth != "" {
			req.Header.Set("Authorization", auth)
		}
	}

	return httpClient.Do(req)
}

func parse_input(r *http.Request, w http.ResponseWriter, body *reqBody) error {
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		logPrintf("%s Failed to parse client request: %v\n", tagError, err)
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return err
	}
	logPrintf("%s User Input: %s\n", tagInfo, body.Message)
	return nil
}

func apiGetPromptsHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	mu.Lock()
	defer mu.Unlock()

	currentActiveID := config.Active
	if currentChain != nil && currentChain.PromptID != "" {
		currentActiveID = currentChain.PromptID
	}

	if err := loadSystemPrompt("system_prompt.yaml"); err != nil {
		logPrintf("%s loading YAML error: %v\n", tagWarn, err)
	}

	if currentActiveID != "" {
		setActivePrompt(currentActiveID)
	}

	json.NewEncoder(w).Encode(map[string]interface{}{
		"active":  currentActiveID,
		"prompts": config.Prompts,
	})
}

func apiSwitchPromptHandler(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}

	mu.Lock()
	if err := loadSystemPrompt("system_prompt.yaml"); err != nil {
		logPrintf("%s loading YAML error: %v\n", tagWarn, err)
	}
	success := setActivePrompt(body.ID)

	if success && currentChain != nil {
		currentChain.PromptID = body.ID
	}

	mu.Unlock()

	if !success {
		http.Error(w, "Prompt not found", http.StatusNotFound)
		return
	}

	w.WriteHeader(http.StatusOK)
}

func uploadDocHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	r.ParseMultipartForm(32 << 20)
	file, header, err := r.FormFile("file")
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": "Failed to parse uploaded file"})
		return
	}
	defer file.Close()

	buf := new(bytes.Buffer)
	buf.ReadFrom(file)
	fileBytes := buf.Bytes()

	// Pre-ingestion paragraph length validation for .txt and .md files (limit: <= 2000 chars)
	const maxParaChars = 2000
	if checkRes := checkPlainTextParagraphs(fileBytes, header.Filename, maxParaChars); checkRes != nil && len(checkRes.Issues) > 0 {
		var msgBuilder strings.Builder
		msgBuilder.WriteString(fmt.Sprintf(
			"Rejected \"%s\": detected %d paragraph(s), %d of which exceed the %d-character limit. Please split them manually before uploading:\n",
			header.Filename, checkRes.TotalParagraphs, len(checkRes.Issues), maxParaChars,
		))
		for _, issue := range checkRes.Issues {
			lineDesc := fmt.Sprintf("Line %d", issue.StartLine)
			if issue.EndLine > issue.StartLine {
				lineDesc = fmt.Sprintf("Lines %d-%d", issue.StartLine, issue.EndLine)
			}
			msgBuilder.WriteString(fmt.Sprintf(
				"- Paragraph #%d (%s): %d chars (+%d over limit) — \"%s...\"\n",
				issue.ParagraphIndex, lineDesc, issue.CharCount, issue.CharCount-maxParaChars, issue.Preview,
			))
		}

		logPrintf("%s [Upload] Rejected \"%s\": %d/%d paragraph(s) exceeded %d chars\n",
			tagWarn, header.Filename, len(checkRes.Issues), checkRes.TotalParagraphs, maxParaChars)

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnprocessableEntity)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"error":            msgBuilder.String(),
			"file_name":        header.Filename,
			"total_paragraphs": checkRes.TotalParagraphs,
			"split_mode":       checkRes.SplitMode,
			"max_chars":        maxParaChars,
			"issues":           checkRes.Issues,
		})
		return
	}

	// AST code chunking: pass header.Filename as secondary parameter
	chunks := splitCodeWithTreeSitter(fileBytes, header.Filename)

	// Retrieve custom_url from request and inject into context
	authHeader := r.Header.Get("Authorization")
	customEmbURL := r.FormValue("custom_embedding_url")
	embURL := getEmbeddingsURL(customEmbURL)

	ctx := context.WithValue(r.Context(), embeddingURLKey, embURL)
	ctx = context.WithValue(ctx, "auth_header", authHeader)

	// Ingest into vector DB
	err = addChunksToVectorDB(ctx, chunks, header.Filename)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]string{"error": "Vector database insertion failed: " + err.Error()})
		return
	}

	// Persist normalized source text and ordered chunks for jump-to-source preview
	normalizedText := string(bytes.ReplaceAll(fileBytes, []byte("\r\n"), []byte("\n")))
	if saveErr := saveRagDocSource(header.Filename, normalizedText, chunks); saveErr != nil {
		logPrintf("%s Warning: failed to persist raw document source for '%s': %v\n", tagWarn, header.Filename, saveErr)
	}

	oversizedScopes := detectOversizedCodeScopes(chunks, 4000, 12)

	logPrintf("%s Extracted %d syntax chunks from \"%s\" and indexed into vector DB\n", tagOK, len(chunks), header.Filename)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":           "success",
		"message":          fmt.Sprintf("Successfully chunked and indexed %d code/text snippet(s)", len(chunks)),
		"oversized_scopes": oversizedScopes,
	})
}

func editLatestAiHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req editLatestAiReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	mu.Lock()

	if currentChain == nil || currentChain.DialogContent == nil {
		mu.Unlock()
		http.Error(w, "No active chain found", http.StatusBadRequest)
		return
	}

	chatHist := currentChain.DialogContent.ChatHistory
	found := false

	for i := len(chatHist) - 1; i >= 0; i-- {
		if chatHist[i].Role == "assistant" {
			currentChain.DialogContent.ChatHistory[i].Content = req.Content
			found = true
			break
		}
	}

	if !found {
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		json.NewEncoder(w).Encode(map[string]string{
			"error": "The latest conversation has been checkpointed (archived). Checkpointed responses cannot be edited.",
		})
		return
	}

	sendHist := currentChain.DialogContent.SendHistory
	for i := len(sendHist) - 1; i >= 0; i-- {
		if sendHist[i].Role == "assistant" {
			currentChain.DialogContent.SendHistory[i].Content = req.Content
			break
		}
	}

	mu.Unlock()

	if err := saveCurrentChain(); err != nil {
		logPrintf("%s Failed to save chat tree after editing AI message: %v\n", tagError, err)
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
}

// helper
func truncateRunes(s string, maxLen int) string {
	r := []rune(s)
	if len(r) <= maxLen {
		return s
	}
	return string(r[:maxLen])
}

// web search
func performWebSearch(query, searchKey, customGatewayURL string) ([]SearchSourceItem, string, int, string, error) {
	if searchKey == "" {
		return nil, "", 0, "", fmt.Errorf("search key is empty")
	}

	gateway := getSearchGatewayURL(customGatewayURL)

	reqData, _ := json.Marshal(map[string]string{"query": query})
	req, err := http.NewRequest("POST", gateway+"/v1/search", bytes.NewBuffer(reqData))
	if err != nil {
		return nil, "", 0, "", err
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+searchKey)

	resp, err := httpTimeoutClient.Do(req)
	if err != nil {
		return nil, "", 0, "", fmt.Errorf("network error: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == 401 {
		return nil, "", 0, "", fmt.Errorf("search key invalid or expired (401)")
	}
	if resp.StatusCode == 402 {
		return nil, "", 0, "", fmt.Errorf("credits exhausted (402)")
	}
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(resp.Body)
		return nil, "", 0, "", fmt.Errorf("gateway error (%d): %s", resp.StatusCode, string(b))
	}

	var data SearchGatewayResponse
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return nil, "", 0, "", err
	}

	return data.Sources, data.SearchedAt, data.RemainingCredits, data.OptimizedQuery, nil
}

func formatSearchContextForLLM(sources []SearchSourceItem, searchedAt string) string {
	if len(sources) == 0 {
		return ""
	}

	refTime := time.Now().Format("2006-01-02 15:04:05")
	if searchedAt != "" {
		refTime = searchedAt
	}

	var buf strings.Builder
	buf.WriteString(fmt.Sprintf("\n\n[Web Search Results | Current Time: %s]\n", refTime))

	for i, item := range sources {
		buf.WriteString(fmt.Sprintf("Source [%d]:\n", i+1))
		buf.WriteString(fmt.Sprintf("Title: %s\n", item.Title))
		if item.PublishedDate != "" {
			buf.WriteString(fmt.Sprintf("Published Date: %s\n", item.PublishedDate))
		}
		buf.WriteString(fmt.Sprintf("URL: %s\n", item.URL))
		buf.WriteString(fmt.Sprintf("Content: %s\n\n", item.Snippet))
	}

	buf.WriteString("Instructions: You have access to real-time search results above. Answer the user prompt accurately based on these sources if relevant. Cite sources individually using separate brackets like [1] or [1][2] (do NOT combine them like [1, 2]).\n")

	return buf.String()
}

func apiSearchCreditsHandler(w http.ResponseWriter, r *http.Request) {
	key := r.URL.Query().Get("key")
	if key == "" {
		http.Error(w, "missing search key", http.StatusBadRequest)
		return
	}

	gateway := getSearchGatewayURL(r.URL.Query().Get("gateway_url"))

	req, err := http.NewRequest("GET", gateway+"/v1/user/credits", nil)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	req.Header.Set("Authorization", "Bearer "+key)

	resp, err := httpClient.Do(req)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(resp.StatusCode)
	io.Copy(w, resp.Body)
}

// apiDocContentHandler returns the persisted original document and chunks for frontend citation preview.
func apiDocContentHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	fileName := r.URL.Query().Get("file")
	if strings.TrimSpace(fileName) == "" {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": "Missing file parameter"})
		return
	}

	doc, err := loadRagDocSource(fileName)
	if err != nil {
		w.WriteHeader(http.StatusNotFound)
		json.NewEncoder(w).Encode(map[string]string{
			"error": "Original document is unavailable (it may have been cleared when switching or resetting sessions).",
		})
		return
	}

	json.NewEncoder(w).Encode(doc)
}
