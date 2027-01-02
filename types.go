// Copyright 2026 Lu ZhiYuan
// SPDX-License-Identifier: AGPL-3.0-only

package main

// In types.go, update Message struct:
type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
	// Base64-encoded image data stored in history.
	// omitempty omits this field from the generated JSON if no image is present.
	// Legacy single image field kept for backward compatibility with older history JSON files.
	Image  string   `json:"image,omitempty"`
	Images []string `json:"images,omitempty"`

	Archives      [][]Message        `json:"archives,omitempty"`
	Abstract      string             `json:"abstract,omitempty"`
	RagSources    []RagSourceItem    `json:"rag_sources,omitempty"`    // Persisted RAG citation sources
	SearchSources []SearchSourceItem `json:"search_sources,omitempty"` // Persisted web search citation sources

	Branch       string  `json:"branch,omitempty"` // "main" or "side"
	CreatedAt    int64   `json:"created_at"`
	PromptID     string  `json:"prompt_id,omitempty"`
	Discarded    bool    `json:"discarded,omitempty"`
	Model        string  `json:"model,omitempty"`
	PromptTokens int     `json:"prompt_tokens,omitempty"` // Estimated input tokens including silent prefix
	Tokens       int     `json:"tokens,omitempty"`
	Elapsed      float64 `json:"elapsed,omitempty"`
}

type SystemPromptConfig struct {
	Active  string       `json:"active"  yaml:"active"`
	Prompts []PromptItem `json:"prompts" yaml:"prompts"`
}

type PromptItem struct {
	ID      string `json:"id"      yaml:"id"`
	Name    string `json:"name"    yaml:"name"`
	Content string `json:"content" yaml:"content"`
}

type reqBody struct {
	Message                string `json:"message"`
	SearchContext          string `json:"search_context"`
	EnableSearch           bool   `json:"enable_search"`
	SearchKey              string `json:"search_key"`
	CustomSearchGatewayUrl string `json:"custom_search_gateway_url"`
	// Receives base64-encoded image(s) sent from the frontend (max 3).
	Image              string   `json:"image"`
	Images             []string `json:"images,omitempty"`
	CustomUrl          string   `json:"custom_url"`
	CustomKey          string   `json:"custom_key"`
	CustomEmbeddingUrl string   `json:"custom_embedding_url"`
}

type chatlist struct {
	ChatHistory  []Message
	UserMsgIndex int
	SendHistory  []Message
}

type LlamaContent struct {
	Type     string            `json:"type"`
	Text     string            `json:"text"`
	ImageURL *LlamaImageDetail `json:"image_url,omitempty"`
}

type LlamaImageDetail struct {
	URL string `json:"url"` // Format: "data:image/jpeg;base64,xxxx"
}

type LlamaMessage struct {
	Role    string      `json:"role"`
	Content interface{} `json:"content"` // Can be either a string or []LlamaContent.

}

type ForkSideRequest struct {
	WithSummary bool `json:"with_summary"`
}

type editLatestAiReq struct {
	Content string `json:"content"`
}

type SearchSourceItem struct {
	Title         string `json:"title"`
	URL           string `json:"url"`
	Snippet       string `json:"snippet"`
	PublishedDate string `json:"published_date,omitempty"`
}

type SearchGatewayResponse struct {
	Sources          []SearchSourceItem `json:"sources"`
	SearchedAt       string             `json:"searched_at"`
	RemainingCredits int                `json:"remaining_credits"`
	OptimizedQuery   string             `json:"optimized_query"`
}

// RagSourceItem represents a retrieved document chunk used for [D1], [D2] citations.
type RagSourceItem struct {
	Index            int     `json:"index"`                        // 1-based citation number
	File             string  `json:"file"`                         // Original filename
	ChunkIndex       int     `json:"chunk_index"`                  // 0-based chunk index in the document
	Content          string  `json:"content"`                      // Chunk text snippet
	Similarity       float32 `json:"similarity"`                   // Cosine similarity score
	Truncated        bool    `json:"truncated,omitempty"`          // True if scope/parts exceeded retrieval budget
	ScopeLabel       string  `json:"scope_label,omitempty"`        // e.g., "function createNotebookBar(...)"
	RecalledChunks   int     `json:"recalled_chunks,omitempty"`    // Chunks actually sent to LLM for this scope
	TotalScopeChunks int     `json:"total_scope_chunks,omitempty"` // Total chunks of this scope in original file
}
