// Copyright 2026 Lu ZhiYuan
// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/philippgille/chromem-go"
	sitter "github.com/smacker/go-tree-sitter"
	"github.com/smacker/go-tree-sitter/cpp"
	"github.com/smacker/go-tree-sitter/golang"
	"github.com/smacker/go-tree-sitter/javascript"
	"github.com/smacker/go-tree-sitter/python"
)

var (
	ragCollection *chromem.Collection
	ragOnce       sync.Once
)

type contextKey string

const embeddingURLKey contextKey = "embedding_url"

func getEmbeddingsURL(customURL string) string {
	defaultURL := "http://127.0.0.1:8022/v1/embeddings"
	if strings.TrimSpace(customURL) == "" {
		return defaultURL
	}

	u, err := url.Parse(customURL)
	if err != nil {
		return defaultURL
	}

	u.Path = "/v1/embeddings"
	u.RawQuery = ""
	return u.String()
}

func llamaEmbeddingFunc(ctx context.Context, text string) ([]float32, error) {
	apiURL := "http://127.0.0.1:8021/v1/embeddings"

	if urlVal, ok := ctx.Value(embeddingURLKey).(string); ok && urlVal != "" {
		apiURL = urlVal
	}

	payload := map[string]interface{}{
		"input": text,
		"model": "embedding",
	}
	body, _ := json.Marshal(payload)

	req, err := http.NewRequestWithContext(ctx, "POST", apiURL, bytes.NewBuffer(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")

	// Pass through authorization headers.
	if authVal, ok := ctx.Value("auth_header").(string); ok && authVal != "" {
		req.Header.Set("Authorization", authVal)
	}

	resp, err := httpTimeoutClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	// Intercept non-200 responses to throw detailed error messages.
	if resp.StatusCode != http.StatusOK {
		respBytes, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("embedding request failed with status [%d]: %s", resp.StatusCode, string(respBytes))
	}

	var result struct {
		Data []struct {
			Embedding []float32 `json:"embedding"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil || len(result.Data) == 0 {
		return nil, fmt.Errorf("failed to generate embedding: %v", err)
	}

	return result.Data[0].Embedding, nil
}

// Initialize the local embedded vector database (persisted to disk in ./chromem_db).
func initRAG() {
	ragOnce.Do(func() {
		db, err := chromem.NewPersistentDB("./chromem_db", false)
		if err != nil {
			logPrintf("%s Failed to initialize vector database: %v\n", tagWarn, err)
			return
		}

		collection, err := db.GetOrCreateCollection("code_knowledge_base", nil, llamaEmbeddingFunc)
		if err != nil {
			logPrintf("%s Failed to create vector collection: %v\n", tagWarn, err)
			return
		}

		ragCollection = collection
		logPrintf("%s Chromem-go vector database ready (storage directory: ./chromem_db)\n", tagOK)
	})
}

func getLanguageByExtension(ext string) *sitter.Language {
	switch strings.ToLower(ext) {
	case ".go":
		return golang.GetLanguage()
	case ".py", ".pyw":
		return python.GetLanguage()
	case ".js", ".jsx", ".mjs", ".cjs":
		return javascript.GetLanguage()
	case ".cpp", ".cxx", ".cc", ".c", ".h", ".hpp":
		return cpp.GetLanguage()
	default:
		return nil
	}
}

const (
	// 900 tokens safely fits most 512+ context embedding models.
	// Increase to 800-1000 for long-context models (e.g., bge-m3, nomic-embed).
	maxChunkTokens = 900
	overlapTokens  = 100
)

// countTextTokens estimates token count using global tokenizer tkm,
// falling back to UTF-8 rune count if tkm is unavailable.
func countTextTokens(s string) int {
	if s == "" {
		return 0
	}
	if tkm != nil {
		return len(tkm.Encode(s, nil, nil))
	}
	return utf8.RuneCountInString(s)
}

// getCommentPrefix returns the single-line comment prefix for breadcrumb headers.
func getCommentPrefix(ext string) string {
	switch strings.ToLower(ext) {
	case ".py", ".pyw":
		return "# "
	default:
		return "// "
	}
}

type codeUnit struct {
	scope string
	text  string
}

// ParagraphCheckIssue describes a single paragraph that exceeds the character limit.
type ParagraphCheckIssue struct {
	ParagraphIndex int    `json:"paragraph_index"` // 1-based paragraph index
	StartLine      int    `json:"start_line"`      // 1-based start line number
	EndLine        int    `json:"end_line"`        // 1-based end line number
	StartOffset    int    `json:"start_offset"`    // UTF-16 start offset in normalized text (matches JS String.slice)
	EndOffset      int    `json:"end_offset"`      // UTF-16 end offset in normalized text (matches JS String.slice)
	CharCount      int    `json:"char_count"`      // Character count excluding line breaks
	Preview        string `json:"preview"`         // Leading text preview for quick identification
}

// ParagraphCheckResult holds the pre-ingestion paragraph validation summary.
type ParagraphCheckResult struct {
	TotalParagraphs int                   `json:"total_paragraphs"`
	SplitMode       string                `json:"split_mode"` // "blank_line" or "single_line"
	Issues          []ParagraphCheckIssue `json:"issues"`
}

// utf16Len returns the number of UTF-16 code units in s so offsets align with JavaScript String indices.
func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		if r > 0xFFFF {
			n += 2
		} else {
			n++
		}
	}
	return n
}

// checkPlainTextParagraphs validates paragraph lengths for .txt and .md files prior to ingestion.
// Paragraphs with more than maxChars characters (excluding internal newlines) are flagged.
func checkPlainTextParagraphs(content []byte, fileName string, maxChars int) *ParagraphCheckResult {
	ext := strings.ToLower(filepath.Ext(fileName))
	if ext != ".txt" && ext != ".md" {
		return nil
	}

	// Strip UTF-8 BOM and normalize CRLF to LF to match browser File.text() output.
	cleanBytes := bytes.TrimPrefix(content, []byte("\xef\xbb\xbf"))
	normText := string(bytes.ReplaceAll(cleanBytes, []byte("\r\n"), []byte("\n")))
	lines := strings.Split(normText, "\n")

	// Precompute UTF-16 start/end offsets for each line.
	type lineSpan struct {
		text        string
		startOffset int
		endOffset   int
	}
	spans := make([]lineSpan, len(lines))
	cursor := 0
	for i, line := range lines {
		lLen := utf16Len(line)
		spans[i] = lineSpan{
			text:        line,
			startOffset: cursor,
			endOffset:   cursor + lLen,
		}
		cursor += lLen + 1 // +1 for the '\n' delimiter
	}

	collect := func(singleLineMode bool) *ParagraphCheckResult {
		res := &ParagraphCheckResult{
			SplitMode: "blank_line",
		}
		if singleLineMode {
			res.SplitMode = "single_line"
		}

		var buf []string
		startLine := 0
		startOffset := 0
		lastEndOffset := 0
		inPara := false

		flush := func(endLine int) {
			if !inPara || len(buf) == 0 {
				return
			}
			res.TotalParagraphs++

			joined := strings.TrimSpace(strings.Join(buf, "\n"))
			// Count runes excluding internal line breaks.
			charCount := utf8.RuneCountInString(strings.ReplaceAll(joined, "\n", ""))

			if charCount > maxChars {
				preview := truncateRunes(strings.ReplaceAll(joined, "\n", " "), 30)
				res.Issues = append(res.Issues, ParagraphCheckIssue{
					ParagraphIndex: res.TotalParagraphs,
					StartLine:      startLine,
					EndLine:        endLine,
					StartOffset:    startOffset,
					EndOffset:      lastEndOffset,
					CharCount:      charCount,
					Preview:        preview,
				})
			}

			buf = nil
			inPara = false
		}

		for i, sp := range spans {
			isBlank := strings.TrimSpace(sp.text) == ""
			if singleLineMode {
				if !isBlank {
					buf = []string{sp.text}
					startLine = i + 1
					startOffset = sp.startOffset
					lastEndOffset = sp.endOffset
					inPara = true
					flush(i + 1)
				}
			} else {
				if isBlank {
					flush(i)
				} else {
					if !inPara {
						inPara = true
						startLine = i + 1
						startOffset = sp.startOffset
					}
					lastEndOffset = sp.endOffset
					buf = append(buf, sp.text)
				}
			}
		}
		flush(len(spans))
		return res
	}

	// Default: split by blank lines.
	res := collect(false)

	// Auto-detect single-newline-delimited .txt files (e.g., novels or plain notes with few/no blank lines).
	if ext == ".txt" {
		nonEmptyLines := 0
		for _, l := range lines {
			if strings.TrimSpace(l) != "" {
				nonEmptyLines++
			}
		}
		if (nonEmptyLines >= 2 && res.TotalParagraphs <= 1) ||
			(nonEmptyLines >= 5 && float64(res.TotalParagraphs)/float64(nonEmptyLines) < 0.08) {
			return collect(true)
		}
	}

	return res
}

// splitCodeWithTreeSitter parses source code into an AST and splits it semantically,
// falling back to recursive plain-text splitting for unsupported languages.
func splitCodeWithTreeSitter(content []byte, fileName string) []string {
	// Normalize CRLF to LF so AST byte offsets and line splits stay consistent
	normContent := bytes.ReplaceAll(content, []byte("\r\n"), []byte("\n"))
	ext := strings.ToLower(filepath.Ext(fileName))
	lang := getLanguageByExtension(ext)

	if lang == nil {
		return splitPlainTextWithHeader(string(normContent), "[File: "+fileName+"]", maxChunkTokens, overlapTokens)
	}

	parser := sitter.NewParser()
	parser.SetLanguage(lang)

	tree, err := parser.ParseCtx(context.Background(), nil, normContent)
	if err != nil || tree == nil {
		return splitPlainTextWithHeader(string(normContent), "[File: "+fileName+"]", maxChunkTokens, overlapTokens)
	}

	root := tree.RootNode()
	baseScope := "File: " + fileName
	commentPrefix := getCommentPrefix(ext)

	units := collectASTUnits(root, normContent, baseScope, "")
	if len(units) == 0 {
		return splitPlainTextWithHeader(string(normContent), commentPrefix+"["+baseScope+"]", maxChunkTokens, overlapTokens)
	}

	return packCodeUnits(units, commentPrefix, maxChunkTokens, overlapTokens)
}

// extractNodeSignature extracts the first line of an AST node as a concise scope label.
func extractNodeSignature(node *sitter.Node, content []byte) string {
	raw := strings.TrimSpace(string(content[node.StartByte():node.EndByte()]))
	if raw == "" {
		return ""
	}
	if idx := strings.IndexByte(raw, '\n'); idx != -1 {
		raw = raw[:idx]
	}
	raw = strings.TrimSpace(strings.TrimRight(raw, "{:"))
	return truncateRunes(raw, 100)
}

// findDirectBodyChild locates the primary block/body child of a function, class, namespace, or linkage node.
func findDirectBodyChild(node *sitter.Node) *sitter.Node {
	switch node.Type() {
	case "function_declaration", "function_definition", "method_declaration", "method_definition",
		"class_declaration", "class_definition", "class_specifier", "struct_specifier",
		"namespace_definition", "linkage_specification",
		"arrow_function", "function_expression", "func_literal":
		for i := 0; i < int(node.ChildCount()); i++ {
			c := node.Child(i)
			switch c.Type() {
			case "statement_block", "class_body", "block", "compound_statement",
				"declaration_list", "field_declaration_list":
				return c
			}
		}
	}
	return nil
}

// isDrillableASTNode checks whether an oversized node can be further decomposed into child AST nodes.
func isDrillableASTNode(node *sitter.Node) bool {
	if node == nil || node.ChildCount() == 0 {
		return false
	}
	switch node.Type() {
	case "comment", "string", "template_string", "interpreted_string_literal", "raw_string_literal":
		return false
	}
	if findDirectBodyChild(node) != nil {
		return true
	}
	return node.NamedChildCount() >= 2 || isContainerBlockType(node.Type())
}

func isContainerBlockType(nodeType string) bool {
	switch nodeType {
	// Root & block containers (all languages)
	case "program", "module", "translation_unit", "source_file",
		"statement_block", "class_body", "block", "compound_statement",
		"declaration_list", "field_declaration_list", "switch_body",
		"else_clause", "finally_clause",
		// JS / TS / Go containers
		"export_statement", "expression_statement",
		"parenthesized_expression", "call_expression", "arguments",
		"lexical_declaration", "variable_declaration", "variable_declarator",
		"type_declaration", "struct_type", "interface_type",
		// Python containers
		"decorated_definition", "elif_clause", "except_clause",
		"with_statement", "match_statement", "case_clause",
		// C / C++ containers (templates, extern "C", header guards / #ifdef)
		"template_declaration", "linkage_specification",
		"preproc_ifdef", "preproc_if", "preproc_else", "preproc_elif", "preproc_elifdef":
		return true
	default:
		return false
	}
}

func shouldExtendScope(parentType, childType string) bool {
	if parentType == "variable_declarator" && (childType == "arrow_function" || childType == "function_expression") {
		// Parent declaration already captured the variable name and signature
		return false
	}
	switch childType {
	case "function_declaration", "function_definition", "method_declaration", "method_definition",
		"class_declaration", "class_definition", "class_specifier", "struct_specifier",
		"namespace_definition", "linkage_specification", "template_declaration",
		"preproc_ifdef", "preproc_if",
		"type_declaration", "lexical_declaration", "variable_declaration",
		"arrow_function", "function_expression", "func_literal":
		return true
	default:
		return false
	}
}

func joinScope(parentScope, addition string) string {
	if addition == "" {
		return parentScope
	}
	if strings.Contains(parentScope, " | ") {
		return truncateRunes(parentScope+" > "+addition, 160)
	}
	return truncateRunes(parentScope+" | "+addition, 160)
}

// collectASTUnits recursively walks the AST, keeping small nodes intact,
// drilling into oversized containers/functions, and attaching leading comments.
func collectASTUnits(node *sitter.Node, content []byte, scope string, inheritedComment string) []codeUnit {
	var units []codeUnit
	commentBuf := inheritedComment
	parentType := node.Type()

	for i := 0; i < int(node.ChildCount()); i++ {
		child := node.Child(i)
		cType := child.Type()

		// Attach consecutive comments, Python decorators, and C++ template params to the following node
		if cType == "comment" || cType == "decorator" || cType == "template_parameter_list" {
			rawPrefix := strings.TrimSpace(string(content[child.StartByte():child.EndByte()]))
			if rawPrefix != "" {
				if cType == "template_parameter_list" {
					rawPrefix = "template " + rawPrefix
				}
				if commentBuf != "" {
					commentBuf += "\n" + rawPrefix
				} else {
					commentBuf = rawPrefix
				}
			}
			continue
		}

		// Skip anonymous syntax tokens (keywords, semicolons, braces)
		if !child.IsNamed() {
			continue
		}

		// Skip redundant identifier token when drilling inside a variable_declarator
		if parentType == "variable_declarator" && cType == "identifier" {
			continue
		}

		raw := strings.TrimSpace(string(content[child.StartByte():child.EndByte()]))
		if raw == "" {
			continue
		}

		combined := raw
		if commentBuf != "" {
			combined = commentBuf + "\n" + raw
		}

		// Case 1: Fits within token budget -> keep intact
		if countTextTokens(combined) <= maxChunkTokens {
			units = append(units, codeUnit{scope: scope, text: combined})
			commentBuf = ""
			continue
		}

		// Case 2: Exceeds budget -> drill into child AST nodes or body block
		if isDrillableASTNode(child) {
			nextScope := scope
			if shouldExtendScope(parentType, cType) {
				sig := extractNodeSignature(child, content)
				nextScope = joinScope(scope, sig)
			}

			targetNode := child
			if body := findDirectBodyChild(child); body != nil {
				targetNode = body
			}

			subUnits := collectASTUnits(targetNode, content, nextScope, commentBuf)
			commentBuf = ""
			if len(subUnits) > 0 {
				units = append(units, subUnits...)
				continue
			}
		}

		// Case 3: Leaf node still exceeds budget -> pass to packer for recursive text splitting
		units = append(units, codeUnit{scope: scope, text: combined})
		commentBuf = ""
	}

	// Preserve any trailing comment at the end of the block
	if commentBuf != "" {
		units = append(units, codeUnit{scope: scope, text: commentBuf})
	}
	return units
}

// packCodeUnits merges adjacent small units under the same scope and splits oversized leaves with breadcrumb headers.
func packCodeUnits(units []codeUnit, commentPrefix string, maxTokens, overlap int) []string {
	var chunks []string
	var buf []string
	currentScope := ""

	flush := func() {
		if len(buf) == 0 {
			return
		}
		header := commentPrefix + "[" + currentScope + "]"
		body := strings.Join(buf, "\n\n")
		chunks = append(chunks, header+"\n"+body)
		buf = nil
	}

	for _, u := range units {
		header := commentPrefix + "[" + u.scope + "]"
		headerToks := countTextTokens(header + "\n")
		effectiveMax := maxTokens - headerToks - 8
		if effectiveMax < 100 {
			effectiveMax = 100
		}

		// If the single unit + header fits within maxTokens, keep it intact without Part splitting
		if countTextTokens(header+"\n"+u.text) <= maxTokens {
			// Flush when scope changes so unrelated functions/classes stay cleanly separated
			if len(buf) > 0 && u.scope != currentScope {
				flush()
			}

			if len(buf) == 0 {
				currentScope = u.scope
				buf = append(buf, u.text)
				continue
			}

			candidate := strings.Join(append(append([]string{}, buf...), u.text), "\n\n")
			if countTextTokens(header+"\n"+candidate) > maxTokens {
				flush()
				currentScope = u.scope
			}
			buf = append(buf, u.text)
			continue
		}

		// Oversized single unit: flush buffer first, then split with Part breadcrumbs
		flush()
		subParts := splitTextRecursively(u.text, effectiveMax, overlap)
		for idx, part := range subParts {
			partHeader := header
			if len(subParts) > 1 {
				partHeader = fmt.Sprintf("%s[%s | Part %d/%d]", commentPrefix, u.scope, idx+1, len(subParts))
			}
			chunks = append(chunks, partHeader+"\n"+part)
		}
		currentScope = u.scope
	}

	flush()
	return chunks
}

// splitPlainTextWithHeader splits plain text recursively and prepends a context header to each chunk.
func splitPlainTextWithHeader(text, header string, maxTokens, overlap int) []string {
	headerToks := countTextTokens(header + "\n")
	effectiveMax := maxTokens - headerToks
	if effectiveMax < 100 {
		effectiveMax = 100
	}

	parts := splitTextRecursively(text, effectiveMax, overlap)
	for i := range parts {
		if header != "" {
			parts[i] = header + "\n" + parts[i]
		}
	}
	return parts
}

// splitTextRecursively splits text within maxTokens using hierarchical separators.
func splitTextRecursively(text string, maxTokens, overlap int) []string {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if maxTokens < 50 {
		maxTokens = 50
	}
	if countTextTokens(text) <= maxTokens {
		return []string{text}
	}

	return splitByHierarchy(text, 0, maxTokens, overlap)
}

// isLikelyHeading reports whether a short standalone paragraph/line looks like a section heading
// that should stay attached to the following chunk rather than trailing at the end of the previous one.
func isLikelyHeading(s string) bool {
	s = strings.TrimSpace(s)
	if s == "" || strings.Contains(s, "\n") {
		return false
	}

	runeLen := utf8.RuneCountInString(s)
	if runeLen > 45 {
		return false
	}

	// Markdown heading (e.g., "# Title", "## 1.2 Setup")
	if strings.HasPrefix(s, "#") {
		return true
	}

	// Ignore normal prose ending with sentence/clause punctuation
	runes := []rune(s)
	last := runes[len(runes)-1]
	switch last {
	case '。', '！', '？', '；', '，', ',', '.', '!', '?', ';', '、':
		return false
	}

	// Ignore multi-sentence lines
	if strings.ContainsAny(s, "。！？；") {
		return false
	}

	// Explicit lead-in line ending with a colon
	if last == ':' || last == '：' {
		return true
	}

	// Common English document/contract heading prefixes
	lower := strings.ToLower(s)
	for _, p := range []string{"article ", "section ", "chapter ", "part ", "appendix "} {
		if strings.HasPrefix(lower, p) {
			return true
		}
	}

	// Chinese structured headings
	if strings.HasPrefix(s, "第") {
		unitIdx := strings.IndexAny(s, "条章节款篇部")
		if unitIdx > 3 && unitIdx <= 18 {
			return true
		}
	}

	// Parenthesized item headings
	if strings.HasPrefix(s, "（") || strings.HasPrefix(s, "(") {
		closeIdx := strings.IndexAny(s, "）)")
		if closeIdx > 0 && closeIdx <= 12 && !strings.ContainsAny(s, "，,") {
			return true
		}
	}

	// Chinese enumeration headings
	if strings.Contains(s, "、") && runeLen <= 25 {
		idx := strings.IndexRune(s, '、')
		if idx > 0 && idx <= 12 {
			return true
		}
	}

	// Short standalone title line with no punctuation
	return runeLen <= 20
}

// splitByHierarchy attempts splitting at progressively finer boundaries:
// paragraphs -> newlines -> sentences -> spaces -> UTF-8 runes.
func splitByHierarchy(text string, level int, maxTokens, overlap int) []string {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if countTextTokens(text) <= maxTokens {
		return []string{text}
	}

	var units []string
	var sep string

	switch level {
	case 0:
		// Level 0: split by blank lines (paragraphs)
		units = strings.Split(text, "\n\n")
		sep = "\n\n"
	case 1:
		// Level 1: split by single newlines
		units = strings.Split(text, "\n")
		sep = "\n"
	case 2:
		// Level 2: split by sentence endings while preserving punctuation
		units = splitSentences(text)
		sep = ""
	case 3:
		// Level 3: split by spaces for long unpunctuated text
		units = strings.Split(text, " ")
		sep = " "
	default:
		// Level 4: fallback to rune-safe token budgeting
		return splitRunesByTokenBudget(text, maxTokens, overlap)
	}

	// Fall through to the next finer level if current separator cannot split the text
	if len(units) <= 1 {
		return splitByHierarchy(text, level+1, maxTokens, overlap)
	}

	var chunks []string
	var current []string

	flush := func() {
		if len(current) == 0 {
			return
		}
		joined := strings.TrimSpace(strings.Join(current, sep))
		if joined != "" {
			chunks = append(chunks, joined)
		}
	}

	// Detach a trailing heading so it stays glued to the following body chunk
	peelTrailingHeading := func() string {
		if (level != 0 && level != 1) || len(current) <= 1 {
			return ""
		}
		last := strings.TrimSpace(current[len(current)-1])
		if isLikelyHeading(last) {
			current = current[:len(current)-1]
			return last
		}
		return ""
	}

	computeOverlap := func() []string {
		if overlap <= 0 || len(current) == 0 {
			return nil
		}
		var ov []string
		for i := len(current) - 1; i >= 0; i-- {
			cand := append([]string{current[i]}, ov...)
			toks := countTextTokens(strings.Join(cand, sep))
			if toks > maxTokens/2 {
				break
			}
			ov = cand
			if toks >= overlap {
				break
			}
		}
		return ov
	}

	for _, u := range units {
		if strings.TrimSpace(u) == "" {
			continue
		}

		// If a single unit exceeds the token budget, recurse into finer separators
		if countTextTokens(u) > maxTokens {
			peeled := peelTrailingHeading()
			flush()
			current = nil
			sub := splitByHierarchy(u, level+1, maxTokens, overlap)
			if peeled != "" {
				if len(sub) > 0 && countTextTokens(peeled+sep+sub[0]) <= maxTokens {
					sub[0] = peeled + sep + sub[0]
				} else {
					chunks = append(chunks, peeled)
				}
			}
			chunks = append(chunks, sub...)
			continue
		}

		if len(current) == 0 {
			current = append(current, u)
			continue
		}

		candidate := strings.Join(append(append([]string{}, current...), u), sep)
		if countTextTokens(candidate) > maxTokens {
			peeled := peelTrailingHeading()
			flush()
			if peeled != "" {
				if countTextTokens(peeled+sep+u) <= maxTokens {
					current = []string{peeled, u}
				} else {
					chunks = append(chunks, peeled)
					current = []string{u}
				}
			} else {
				ov := computeOverlap()
				if len(ov) > 0 && countTextTokens(strings.Join(append(append([]string{}, ov...), u), sep)) <= maxTokens {
					current = append(ov, u)
				} else {
					current = []string{u}
				}
			}
		} else {
			current = append(current, u)
		}
	}

	flush()
	return chunks
}

// splitSentences splits text on Chinese/English sentence terminators without dropping punctuation.
func splitSentences(text string) []string {
	runes := []rune(text)
	var sentences []string
	var buf []rune

	for i := 0; i < len(runes); i++ {
		r := runes[i]
		buf = append(buf, r)

		isEnd := false
		switch r {
		case '。', '！', '？', '；':
			isEnd = true
		case '.', '!', '?':
			// Avoid splitting decimals (3.14) or member access (obj.method)
			if i == len(runes)-1 || unicode.IsSpace(runes[i+1]) {
				isEnd = true
			}
		}

		if isEnd {
			for i+1 < len(runes) && runes[i+1] == ' ' {
				i++
				buf = append(buf, runes[i])
			}
			sentences = append(sentences, string(buf))
			buf = nil
		}
	}

	if len(buf) > 0 {
		sentences = append(sentences, string(buf))
	}
	return sentences
}

// splitRunesByTokenBudget splits text on UTF-8 rune boundaries using binary search to stay within maxTokens.
func splitRunesByTokenBudget(text string, maxTokens, overlap int) []string {
	runes := []rune(text)
	if len(runes) == 0 {
		return nil
	}

	var chunks []string
	start := 0

	for start < len(runes) {
		low, high := 1, len(runes)-start
		best := 1
		for low <= high {
			mid := (low + high) / 2
			if countTextTokens(string(runes[start:start+mid])) <= maxTokens {
				best = mid
				low = mid + 1
			} else {
				high = mid - 1
			}
		}

		end := start + best
		chunk := strings.TrimSpace(string(runes[start:end]))
		if chunk != "" {
			chunks = append(chunks, chunk)
		}

		if end >= len(runes) {
			break
		}

		ovRunes := 0
		if overlap > 0 {
			for k := 1; k < best; k++ {
				if countTextTokens(string(runes[end-k:end])) >= overlap {
					ovRunes = k
					break
				}
			}
		}

		nextStart := end - ovRunes
		if nextStart <= start {
			nextStart = end
		}
		start = nextStart
	}

	return chunks
}

const ragDocsDir = "./rag_docs"

// StoredRagDoc persists the normalized original document and its ordered chunks on disk
// so the frontend viewer can jump to and highlight cited sections.
type StoredRagDoc struct {
	FileName string   `json:"file_name"`
	Content  string   `json:"content"`
	Chunks   []string `json:"chunks"`
}

// getRagDocPath returns a collision-free, path-traversal-safe file path for a document name.
func getRagDocPath(filename string) string {
	sum := sha256.Sum256([]byte(filename))
	return filepath.Join(ragDocsDir, hex.EncodeToString(sum[:12])+".json")
}

// saveRagDocSource persists the normalized document text and chunks for jump-to-source preview.
func saveRagDocSource(filename string, normalizedContent string, chunks []string) error {
	if err := os.MkdirAll(ragDocsDir, 0755); err != nil {
		return fmt.Errorf("failed to create %s directory: %w", ragDocsDir, err)
	}

	doc := StoredRagDoc{
		FileName: filename,
		Content:  normalizedContent,
		Chunks:   chunks,
	}

	data, err := json.Marshal(doc)
	if err != nil {
		return err
	}

	return os.WriteFile(getRagDocPath(filename), data, 0644)
}

// loadRagDocSource loads the persisted original document and chunks by filename.
func loadRagDocSource(filename string) (*StoredRagDoc, error) {
	data, err := os.ReadFile(getRagDocPath(filename))
	if err != nil {
		return nil, err
	}

	var doc StoredRagDoc
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, err
	}
	return &doc, nil
}

func addChunksToVectorDB(ctx context.Context, chunks []string, filename string) error {
	ragMu.Lock()
	col := ragCollection
	ragMu.Unlock()

	if col == nil {
		return fmt.Errorf("vector database is not initialized")
	}

	docs := make([]chromem.Document, len(chunks))
	for i, chunk := range chunks {
		docs[i] = chromem.Document{
			ID:      fmt.Sprintf("%s_%d_%d", filename, time.Now().UnixNano(), i),
			Content: chunk,
			Metadata: map[string]string{
				"file":        filename,
				"chunk_index": strconv.Itoa(i), // Store 0-based chunk index for jump-to-source
			},
		}
	}

	return col.AddDocuments(ctx, docs, 4)
}

// queryVectorDBWithSources retrieves relevant chunks above the similarity threshold
// along with citation metadata ([D1], [D2], ...) for frontend jump-to-source linking.
func queryVectorDBWithSources(ctx context.Context, query string, topK int) ([]RagSourceItem, error) {
	ragMu.Lock()
	col := ragCollection
	ragMu.Unlock()

	if col == nil {
		return nil, nil
	}

	// Get the total number of documents in the current collection.
	docCount := col.Count()
	if docCount == 0 {
		return nil, nil
	}

	// Dynamically cap topK to ensure it does not exceed the actual document count.
	if topK > docCount {
		topK = docCount
	}

	results, err := col.Query(ctx, query, topK, nil, nil)
	if err != nil {
		return nil, err
	}

	// Set the minimum threshold (typically between 0.40 and 0.55 depending on your embedding model).
	const minSimilarity float32 = 0.45

	var matchedSources []RagSourceItem
	for _, res := range results {
		// Log similarity score to calibrate the threshold during testing.
		logPrintf("[RAG Debug] Doc: %s | Similarity: %.4f (Threshold: %.2f)\n", res.ID, res.Similarity, minSimilarity)

		// Only include documents that pass the relevance threshold.
		if res.Similarity >= minSimilarity {
			chunkIdx := 0
			if idxStr, ok := res.Metadata["chunk_index"]; ok {
				if parsed, convErr := strconv.Atoi(idxStr); convErr == nil {
					chunkIdx = parsed
				}
			}

			matchedSources = append(matchedSources, RagSourceItem{
				Index:      len(matchedSources) + 1,
				File:       res.Metadata["file"],
				ChunkIndex: chunkIdx,
				Content:    res.Content,
				Similarity: res.Similarity,
			})
		}
	}

	return matchedSources, nil
}

// queryVectorDB preserves compatibility for callers that only need raw content strings.
/* func queryVectorDB(ctx context.Context, query string, topK int) ([]string, error) {
	sources, err := queryVectorDBWithSources(ctx, query, topK)
	if err != nil || len(sources) == 0 {
		return nil, err
	}

	matchedTexts := make([]string, len(sources))
	for i, s := range sources {
		matchedTexts[i] = s.Content
	}
	return matchedTexts, nil
} */

var ragMu sync.Mutex

// ClearVectorDB clears the in-memory collections and permanently removes persisted data,
// stored original RAG documents, and all .gob files from disk.
func ClearVectorDB() error {
	ragMu.Lock()
	defer ragMu.Unlock()

	// Clear in-memory objects to release references.
	ragCollection = nil

	// Delete the persistence directory generated by chromem-go.
	if err := os.RemoveAll("./chromem_db"); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("failed to remove ./chromem_db directory: %w", err)
	}

	// Delete persisted raw documents used for jump-to-source viewing.
	if err := os.RemoveAll(ragDocsDir); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("failed to remove %s directory: %w", ragDocsDir, err)
	}

	// Scan and remove all .gob files in the current working directory.
	gobFiles, err := filepath.Glob("*.gob")
	if err == nil {
		for _, file := range gobFiles {
			_ = os.Remove(file)
		}
	}

	// Reinitialize a new empty PersistentDB and Collection to ensure incoming documents can be accepted.
	db, err := chromem.NewPersistentDB("./chromem_db", false)
	if err != nil {
		return fmt.Errorf("failed to recreate PersistentDB: %w", err)
	}

	collection, err := db.GetOrCreateCollection("code_knowledge_base", nil, llamaEmbeddingFunc)
	if err != nil {
		return fmt.Errorf("failed to recreate Collection: %w", err)
	}

	ragCollection = collection
	return nil
}
