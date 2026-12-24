// Copyright 2026 Lu ZhiYuan
// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"fmt"
	"os"
	"strings"

	"github.com/pkoukk/tiktoken-go"
	tiktoken_loader "github.com/pkoukk/tiktoken-go-loader"
	"gopkg.in/yaml.v3"
)

var (
	tkm          *tiktoken.Tiktoken
	systemPrompt Message
	config       SystemPromptConfig
)

func config_init() {
	var err error

	// 1. Load prompts config
	err = loadSystemPrompt("system_prompt.yaml")
	if err != nil {
		panic(fmt.Sprintf("%s Failed to load system prompt: %v", tagError, err))
	}
	logPrintf("%s Prompt configuration file loaded successfully\n", tagOK)

	// 2. Initialize SessionStore (manages history directory, index.json, and legacy file migration)
	_, err = InitSessionStore()
	if err != nil {
		panic(fmt.Sprintf("%s Failed to initialize session store: %v", tagError, err))
	}
	logPrintf("%s Session store initialized successfully\n", tagOK)

	// 3. Load the active session file specified by sessionStore (e.g., history/default.json)
	activeFilePath := sessionStore.GetActiveFilePath()
	rootChain, err = LoadChainFromFile(activeFilePath)
	if err != nil || rootChain == nil {
		logPrintf("%s No valid chain file found at '%s', initializing a fresh session tree...\n", tagInfo, activeFilePath)
		rootChain = NewChatChain()
		rootChain.PromptID = config.Active

		// Persist the initial empty tree to disk immediately
		if saveErr := saveCurrentChain(); saveErr != nil {
			logPrintf("%s Failed to save initial chat session to '%s': %v\n", tagError, activeFilePath, saveErr)
		}
	} else {
		logPrintf("%s Successfully loaded session: %s\n", tagOK, activeFilePath)
	}

	// 4. Default currentChain to the deepest leaf node of the main branch
	currentChain = rootChain
	for currentChain.DialogMain != nil {
		currentChain = currentChain.DialogMain
	}

	// 5. Restore the active system prompt for the current leaf node (fallback to default if unset)
	if currentChain.PromptID != "" {
		setActivePrompt(currentChain.PromptID)
	} else {
		currentChain.PromptID = config.Active
		setActivePrompt(config.Active)
	}

	// 6. Initialize Tiktoken BPE encoder for token usage calculation and context management
	stopLoading := StartLoading("Initializing token encoder...")
	tiktoken.SetBpeLoader(tiktoken_loader.NewOfflineLoader())
	tkm, err = tiktoken.GetEncoding("cl100k_base")
	stopLoading()
	if err != nil {
		logPrintf("\r\033[K%s Failed to initialize token encoder: %v\n", tagError, err)
		panic(err)
	}
	logPrintf("\r\033[K%s Token encoder initialized\n", tagOK)

}

func loadSystemPrompt(filePath string) error {
	data, err := os.ReadFile(filePath)
	if err != nil {
		return err
	}

	if err := yaml.Unmarshal(data, &config); err != nil {
		return err
	}

	setActivePrompt(config.Active)
	return nil
}

func setActivePrompt(id string) bool {
	for _, p := range config.Prompts {
		if p.ID == id {
			config.Active = id
			systemPrompt = Message{
				Role:    "system",
				Content: p.Content,
			}
			return true
		}
	}
	return false
}

func getMessageTokens(msg Message) int {
	// Base tokens (Role + Content)
	tokens := 4
	tokens += len(tkm.Encode(msg.Role, nil, nil))
	tokens += len(tkm.Encode(msg.Content, nil, nil))

	// Image tokens
	if msg.Image != "" {
		// Images processed via mmproj occupy fixed visual token slots.
		// 1024 is a conservative and standard estimation.
		tokens += 1024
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
