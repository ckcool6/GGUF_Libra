// Copyright 2026 Lu ZhiYuan
// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"fmt"
	"os"
	"time"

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

// StartLoading starts a loading spinner animation and returns a stop function
func StartLoading(message string) func() {
	stopChan := make(chan struct{})
	doneChan := make(chan struct{})

	go func() {
		defer close(doneChan)
		frames := []string{"|", "/", "-", "\\"}
		i := 0
		for {
			select {
			case <-stopChan:
				return
			default:
				fmt.Printf("\r\033[K%s \033[1;36m[WAIT]\033[0m [\033[36m%s\033[0m] %s", uptime(), frames[i%len(frames)], message)
				i++
				time.Sleep(100 * time.Millisecond)
			}
		}
	}()

	return func() {
		close(stopChan)
		<-doneChan
	}
}
