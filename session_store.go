// Copyright 2026 Lu ZhiYuan
// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	historyDir     = "history"
	indexFileName  = "index.json"
	defaultSession = "default.json"
)

// SessionMeta holds lightweight metadata for an individual chat session.
type SessionMeta struct {
	File      string `json:"file"`       // Unique filename on disk, e.g. "default.json" or "chat_1734000000000.json"
	Title     string `json:"title"`      // Display title shown in the UI
	CreatedAt int64  `json:"created_at"` // Epoch timestamp in milliseconds
	UpdatedAt int64  `json:"updated_at"` // Last interaction timestamp in milliseconds
}

// SessionIndex represents the persistent schema of history/index.json.
type SessionIndex struct {
	Active   string        `json:"active"`   // Filename of the currently active session
	Sessions []SessionMeta `json:"sessions"` // Ordered sessions list (index 0 is always topmost / MRU)
}

// SessionStore coordinates thread-safe operations on session index and disk files.
type SessionStore struct {
	mu        sync.Mutex
	indexData SessionIndex
	indexPath string
}

var sessionStore *SessionStore

// InitSessionStore initializes the history directory, loads or recovers index.json, and handles legacy migration.
func InitSessionStore() (*SessionStore, error) {
	if err := os.MkdirAll(historyDir, 0755); err != nil {
		return nil, fmt.Errorf("failed to create history directory '%s': %w", historyDir, err)
	}

	store := &SessionStore{
		indexPath: filepath.Join(historyDir, indexFileName),
	}

	// 1. Migrate legacy root-level chain_history.json if it exists
	if err := store.migrateLegacyFile(); err != nil {
		logPrintf("%s Warning during legacy history migration: %v\n", tagWarn, err)
	}

	// 2. Load existing index.json, or rebuild from disk files if missing or corrupted
	if err := store.loadIndex(); err != nil {
		logPrintf("%s index.json not found or invalid (%v); rebuilding from disk...\n", tagInfo, err)
		if rebuildErr := store.rebuildIndex(); rebuildErr != nil {
			return nil, fmt.Errorf("failed to rebuild session index: %w", rebuildErr)
		}
	}

	// 3. Verify and sanitize session entries against actual files on disk
	store.sanitizeAgainstDisk()

	// 4. Fallback if index has no valid sessions
	if len(store.indexData.Sessions) == 0 {
		store.createInitialDefaultSession()
	}

	// 5. Persist the sanitized index state to disk
	if err := store.saveIndex(); err != nil {
		return nil, fmt.Errorf("failed to save initial index.json: %w", err)
	}

	sessionStore = store
	return store, nil
}

// migrateLegacyFile relocates root-level chain_history.json into history/default.json.
func (s *SessionStore) migrateLegacyFile() error {
	legacyPath := "chain_history.json"
	destPath := filepath.Join(historyDir, defaultSession)

	fi, err := os.Stat(legacyPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil // No legacy file to migrate
		}
		return err
	}

	if fi.IsDir() {
		return nil
	}

	// Only move if target default.json does not already exist
	if _, destErr := os.Stat(destPath); os.IsNotExist(destErr) {
		if renameErr := os.Rename(legacyPath, destPath); renameErr != nil {
			return fmt.Errorf("failed to rename %s to %s: %w", legacyPath, destPath, renameErr)
		}
		logPrintf("%s Successfully migrated legacy %s to %s\n", tagOK, legacyPath, destPath)
	}
	return nil
}

// loadIndex deserializes index.json from disk into memory.
func (s *SessionStore) loadIndex() error {
	data, err := os.ReadFile(s.indexPath)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, &s.indexData); err != nil {
		return fmt.Errorf("corrupted index JSON: %w", err)
	}
	return nil
}

// saveIndex writes current in-memory index state back to index.json.
func (s *SessionStore) saveIndex() error {
	data, err := json.MarshalIndent(s.indexData, "", "  ")
	if err != nil {
		return fmt.Errorf("failed to marshal index data: %w", err)
	}
	if err := os.WriteFile(s.indexPath, data, 0644); err != nil {
		return fmt.Errorf("failed to write %s: %w", s.indexPath, err)
	}
	return nil
}

// sanitizeAgainstDisk purges index references pointing to non-existent disk files.
func (s *SessionStore) sanitizeAgainstDisk() {
	var valid []SessionMeta
	for _, item := range s.indexData.Sessions {
		filePath := filepath.Join(historyDir, item.File)
		if fi, err := os.Stat(filePath); err == nil && !fi.IsDir() {
			valid = append(valid, item)
		}
	}
	s.indexData.Sessions = valid

	// Ensure the active session pointer remains valid
	isActiveValid := false
	for _, item := range s.indexData.Sessions {
		if item.File == s.indexData.Active {
			isActiveValid = true
			break
		}
	}
	if !isActiveValid && len(s.indexData.Sessions) > 0 {
		s.indexData.Active = s.indexData.Sessions[0].File
	}
}

// rebuildIndex scans history directory for json session files when index.json is absent.
func (s *SessionStore) rebuildIndex() error {
	s.indexData = SessionIndex{
		Sessions: make([]SessionMeta, 0),
	}

	entries, err := os.ReadDir(historyDir)
	if err != nil {
		return fmt.Errorf("cannot read history directory: %w", err)
	}

	now := time.Now().UnixMilli()
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") || entry.Name() == indexFileName {
			continue
		}

		info, err := entry.Info()
		modTime := now
		if err == nil {
			modTime = info.ModTime().UnixMilli()
		}

		title := strings.TrimSuffix(entry.Name(), ".json")
		if entry.Name() == defaultSession {
			title = "Default Chat"
		}

		s.indexData.Sessions = append(s.indexData.Sessions, SessionMeta{
			File:      entry.Name(),
			Title:     title,
			CreatedAt: modTime,
			UpdatedAt: modTime,
		})
	}

	if len(s.indexData.Sessions) > 0 {
		// Prefer default.json as initial active file if present
		s.indexData.Active = s.indexData.Sessions[0].File
		for _, item := range s.indexData.Sessions {
			if item.File == defaultSession {
				s.indexData.Active = defaultSession
				break
			}
		}
	}
	return nil
}

// createInitialDefaultSession registers default.json when the history directory is completely empty.
func (s *SessionStore) createInitialDefaultSession() {
	now := time.Now().UnixMilli()
	initialMeta := SessionMeta{
		File:      defaultSession,
		Title:     "Default Chat",
		CreatedAt: now,
		UpdatedAt: now,
	}
	s.indexData.Sessions = []SessionMeta{initialMeta}
	s.indexData.Active = defaultSession
}

// GetActiveFilePath returns the filesystem path of the currently active session file.
func (s *SessionStore) GetActiveFilePath() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return filepath.Join(historyDir, s.indexData.Active)
}

// GetActiveFilename returns only the filename of the currently active session.
func (s *SessionStore) GetActiveFilename() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.indexData.Active
}

// ListSessions returns a cloned slice containing all session metadata.
func (s *SessionStore) ListSessions() []SessionMeta {
	s.mu.Lock()
	defer s.mu.Unlock()
	res := make([]SessionMeta, len(s.indexData.Sessions))
	copy(res, s.indexData.Sessions)
	return res
}

// CreateSession generates a new session file entry, prepends it to index (topmost), and sets it active.
func (s *SessionStore) CreateSession(title string) (SessionMeta, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now().UnixMilli()
	filename := fmt.Sprintf("chat_%d.json", now)
	if strings.TrimSpace(title) == "" {
		title = "New Chat"
	}

	newMeta := SessionMeta{
		File:      filename,
		Title:     title,
		CreatedAt: now,
		UpdatedAt: now,
	}

	// Prepend to topmost (index 0)
	s.indexData.Sessions = append([]SessionMeta{newMeta}, s.indexData.Sessions...)
	s.indexData.Active = filename

	if err := s.saveIndex(); err != nil {
		return SessionMeta{}, fmt.Errorf("failed to save index after creating session: %w", err)
	}
	return newMeta, nil
}

// SwitchActive switches the active session pointer to target filename and persists index.
func (s *SessionStore) SwitchActive(filename string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	filename = filepath.Base(filename)
	found := false
	for _, item := range s.indexData.Sessions {
		if item.File == filename {
			found = true
			break
		}
	}
	if !found {
		return fmt.Errorf("session file '%s' does not exist in index", filename)
	}

	s.indexData.Active = filename
	return s.saveIndex()
}

// TouchActive moves the active session to index 0 (topmost) and updates its UpdatedAt timestamp.
func (s *SessionStore) TouchActive(dynamicTitle string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	activeFile := s.indexData.Active
	idx := -1
	for i, item := range s.indexData.Sessions {
		if item.File == activeFile {
			idx = i
			break
		}
	}
	if idx == -1 {
		return fmt.Errorf("active session '%s' not tracked in index", activeFile)
	}

	target := s.indexData.Sessions[idx]
	target.UpdatedAt = time.Now().UnixMilli()

	// Update title only if still bearing default placeholder
	if strings.TrimSpace(dynamicTitle) != "" &&
		(target.Title == "New Chat" || target.Title == "Default Chat" || strings.HasPrefix(target.Title, "chat_")) {
		target.Title = strings.TrimSpace(dynamicTitle)
	}

	// Shift element to the front (MRU order)
	if idx > 0 {
		s.indexData.Sessions = append(s.indexData.Sessions[:idx], s.indexData.Sessions[idx+1:]...)
		s.indexData.Sessions = append([]SessionMeta{target}, s.indexData.Sessions...)
	} else {
		s.indexData.Sessions[0] = target
	}

	return s.saveIndex()
}

// RenameSession updates the display title of a session without modifying the file on disk.
func (s *SessionStore) RenameSession(filename, newTitle string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	filename = filepath.Base(filename)
	newTitle = strings.TrimSpace(newTitle)
	if newTitle == "" {
		return fmt.Errorf("session title cannot be empty")
	}

	for i := range s.indexData.Sessions {
		if s.indexData.Sessions[i].File == filename {
			s.indexData.Sessions[i].Title = newTitle
			return s.saveIndex()
		}
	}
	return fmt.Errorf("session '%s' not found for renaming", filename)
}

// DeleteSession purges a session from index and removes its physical file from disk.
func (s *SessionStore) DeleteSession(filename string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	filename = filepath.Base(filename)
	targetIdx := -1
	for i, item := range s.indexData.Sessions {
		if item.File == filename {
			targetIdx = i
			break
		}
	}
	if targetIdx == -1 {
		return fmt.Errorf("session '%s' not found for deletion", filename)
	}

	// 1. Remove from in-memory index slice
	s.indexData.Sessions = append(s.indexData.Sessions[:targetIdx], s.indexData.Sessions[targetIdx+1:]...)

	// 2. Remove physical file from disk
	filePath := filepath.Join(historyDir, filename)
	if err := os.Remove(filePath); err != nil && !os.IsNotExist(err) {
		logPrintf("%s Warning: failed to physically remove session file %s: %v\n", tagWarn, filePath, err)
	}

	// 3. Fallback active pointer if the deleted session was currently active
	if s.indexData.Active == filename {
		if len(s.indexData.Sessions) > 0 {
			s.indexData.Active = s.indexData.Sessions[0].File
		} else {
			// Always fallback cleanly to default.json when all sessions are cleared
			now := time.Now().UnixMilli()
			initial := SessionMeta{
				File:      defaultSession,
				Title:     "Default Chat",
				CreatedAt: now,
				UpdatedAt: now,
			}
			s.indexData.Sessions = []SessionMeta{initial}
			s.indexData.Active = defaultSession

			defFilePath := filepath.Join(historyDir, defaultSession)
			if err := NewChatChain().SaveChainToFile(defFilePath); err != nil {
				logPrintf("%s Warning: failed to initialize empty default session %s: %v\n", tagWarn, defFilePath, err)
			}
		}
	}

	return s.saveIndex()
}
