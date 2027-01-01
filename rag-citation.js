/**
 * Copyright 2026 Lu ZhiYuan
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * rag-citation.js - RAG Document Citation Renderer & Source Viewer
 */

let currentRagSources = [];

// DOM references for the document viewer modal
let docViewerModal = null;
let docViewerFilename = null;
let docViewerChunkBadge = null;
let docViewerSimBadge = null;
let docViewerNotice = null;
let docViewerContent = null;
let docViewerPre = null;
let docViewerJumpBtn = null;
let closeDocViewerBtn = null;
let docViewerIssuesBar = null;
let docViewerFooter = null;
let activeHighlightId = "doc-viewer-highlight";

/**
 * Initialize document viewer modal listeners and delegated citation click handler
 */
export function initRagCitations() {
    docViewerModal = document.getElementById("doc-viewer-modal");
    docViewerFilename = document.getElementById("doc-viewer-filename");
    docViewerChunkBadge = document.getElementById("doc-viewer-chunk-badge");
    docViewerSimBadge = document.getElementById("doc-viewer-sim-badge");
    docViewerNotice = document.getElementById("doc-viewer-notice");
    docViewerContent = document.getElementById("doc-viewer-content");
    docViewerPre = document.getElementById("doc-viewer-pre");
    docViewerJumpBtn = document.getElementById("doc-viewer-jump-btn");
    closeDocViewerBtn = document.getElementById("close-doc-viewer");
    docViewerIssuesBar = document.getElementById("doc-viewer-issues-bar");
    docViewerFooter = document.getElementById("doc-viewer-footer");

    const closeModal = () => {
        if (!docViewerModal) return;
        docViewerModal.classList.add("hidden");
        document.body.style.overflow = "";
    };

    if (closeDocViewerBtn) {
        closeDocViewerBtn.addEventListener("click", closeModal);
    }

    if (docViewerModal) {
        docViewerModal.addEventListener("click", (e) => {
            if (e.target === docViewerModal) closeModal();
        });
    }

    window.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && docViewerModal && !docViewerModal.classList.contains("hidden")) {
            closeModal();
        }
    });

    if (docViewerJumpBtn) {
        docViewerJumpBtn.addEventListener("click", () => {
            scrollToHighlightedChunk();
        });
    }

    // Event delegation on chat-box so both live-streamed and history-loaded citations work seamlessly
    const chatBox = document.getElementById("chat-box");
    if (chatBox) {
        chatBox.addEventListener("click", (e) => {
            const badge = e.target.closest(".rag-citation-badge, .rag-truncation-jump-btn");
            if (!badge) return;

            e.preventDefault();
            e.stopPropagation();

            openRagDocModal({
                file: badge.dataset.ragFile || "",
                chunkIndex: parseInt(badge.dataset.ragChunkIndex || "0", 10),
                content: badge.dataset.ragContent || "",
                similarity: parseFloat(badge.dataset.ragSimilarity || "0"),
                customNotice: badge.dataset.ragNotice || "",
            });
        });
    }
}

export function clearRagSources() {
    currentRagSources = [];
}

export function getRagSources() {
    return currentRagSources;
}

export function setRagSources(sources) {
    currentRagSources = Array.isArray(sources) ? sources : [];
}

/**
 * Convert [D1], [D2] (and combined forms like [D1, D2]) in HTML into clickable blue citation badges
 */
export function linkifyRagCitations(html, sources = currentRagSources) {
    if (!sources || sources.length === 0) return html;

    const container = document.createElement("div");
    container.innerHTML = html;

    const citationPattern = /\[D(\d+(?:\s*[,，、]\s*D?\d+)*)\]/i;
    const globalPattern = /\[D(\d+(?:\s*[,，、]\s*D?\d+)*)\]/gi;

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;

            if (parent.closest("pre, code, a, button, script, style, .katex")) {
                return NodeFilter.FILTER_REJECT;
            }

            return citationPattern.test(node.nodeValue)
                ? NodeFilter.FILTER_ACCEPT
                : NodeFilter.FILTER_REJECT;
        },
    });

    const textNodes = [];
    let currentNode;
    while ((currentNode = walker.nextNode())) {
        textNodes.push(currentNode);
    }

    textNodes.forEach((textNode) => {
        const text = textNode.nodeValue;
        const regex = new RegExp(globalPattern.source, "gi");
        const frag = document.createDocumentFragment();
        let lastIndex = 0;
        let match;

        while ((match = regex.exec(text)) !== null) {
            if (match.index > lastIndex) {
                frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
            }

            const tokens = match[1].split(/\s*[,，、]\s*/);
            const tempFrag = document.createDocumentFragment();
            let hasValidCitation = false;

            tokens.forEach((tok) => {
                const numStr = tok.replace(/^D/i, "").trim();
                const idx = parseInt(numStr, 10) - 1;
                const source = sources[idx];

                if (source && source.file) {
                    hasValidCitation = true;

                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className =
                        "rag-citation-badge inline-flex items-center justify-center text-[10px] font-mono font-semibold text-blue-700 dark:text-[#4385BE] bg-blue-100/75 dark:bg-[#205EA6]/25 border border-blue-300/80 dark:border-[#4385BE]/35 rounded px-1.5 py-0.2 mx-0.5 align-super hover:underline hover:scale-105 active:scale-95 transition-all shadow-2xs cursor-pointer select-none";

                    btn.dataset.ragFile = source.file;
                    btn.dataset.ragChunkIndex = String(source.chunk_index ?? 0);
                    btn.dataset.ragContent = source.content || "";
                    btn.dataset.ragSimilarity = String(source.similarity ?? 0);

                    const simPct = source.similarity ? ` | Match ${(source.similarity * 100).toFixed(0)}%` : "";
                    btn.title = `${source.file} (Chunk #${(source.chunk_index ?? 0) + 1}${simPct}) - Click to jump to source`;
                    btn.textContent = `[D${numStr}]`;

                    tempFrag.appendChild(btn);
                } else {
                    tempFrag.appendChild(document.createTextNode(`[D${numStr}]`));
                }
            });

            if (hasValidCitation) {
                frag.appendChild(tempFrag);
            } else {
                frag.appendChild(document.createTextNode(match[0]));
            }

            lastIndex = regex.lastIndex;
        }

        if (lastIndex < text.length) {
            frag.appendChild(document.createTextNode(text.slice(lastIndex)));
        }

        textNode.parentNode.replaceChild(frag, textNode);
    });

    return container.innerHTML;
}

/**
 * Strip the injected "[File: ...]" or "// [File: ...]" breadcrumb header line from a chunk
 */
function stripChunkHeader(chunkText) {
    if (!chunkText) return "";
    const firstNewline = chunkText.indexOf("\n");
    if (firstNewline === -1) return chunkText.trim();

    const firstLine = chunkText.slice(0, firstNewline).trim();
    if (/^(?:\/\/\s*|#\s*)?\[File:\s*.*\]$/.test(firstLine)) {
        return chunkText.slice(firstNewline + 1).trim();
    }
    return chunkText.trim();
}

/**
 * Find the occurrence of `needle` inside `haystack` closest to `expectedPos`
 */
function findClosestIndex(haystack, needle, expectedPos) {
    if (!needle) return -1;
    let bestIdx = -1;
    let bestDist = Infinity;
    let pos = 0;

    while (pos <= haystack.length) {
        const found = haystack.indexOf(needle, pos);
        if (found === -1) break;
        const dist = Math.abs(found - expectedPos);
        if (dist < bestDist) {
            bestDist = dist;
            bestIdx = found;
        }
        pos = found + Math.max(1, needle.length);
    }
    return bestIdx;
}

/**
 * Locate the [start, end] character offsets of the cited chunk inside the full original text
 */
function findChunkRangeInText(fullText, chunkText, totalChunks, chunkIndex) {
    const body = stripChunkHeader(chunkText);
    if (!fullText || !body) return null;

    const ratio = totalChunks > 1 ? chunkIndex / (totalChunks - 1) : 0;
    const expectedPos = Math.floor(ratio * Math.max(0, fullText.length - body.length));

    // 1. Direct exact substring match
    const exactIdx = findClosestIndex(fullText, body, expectedPos);
    if (exactIdx !== -1) {
        return { start: exactIdx, end: exactIdx + body.length };
    }

    // 2. Line-anchor fallback (handles minor whitespace normalization across chunk boundaries)
    const nonEmptyLines = body
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length >= 4);

    if (nonEmptyLines.length > 0) {
        const startAnchor = nonEmptyLines[0];
        const endAnchor = nonEmptyLines[nonEmptyLines.length - 1];

        const startLineIdx = findClosestIndex(fullText, startAnchor, expectedPos);
        if (startLineIdx !== -1) {
            // Expand to full start of line
            const lineStart = fullText.lastIndexOf("\n", startLineIdx);
            const start = lineStart === -1 ? 0 : lineStart + 1;

            let end = startLineIdx + startAnchor.length;
            if (nonEmptyLines.length > 1) {
                const searchWindowEnd = Math.min(fullText.length, startLineIdx + body.length * 2 + 300);
                const subWindow = fullText.slice(startLineIdx, searchWindowEnd);
                const relEndIdx = subWindow.lastIndexOf(endAnchor);
                if (relEndIdx !== -1) {
                    end = startLineIdx + relEndIdx + endAnchor.length;
                }
            }
            return { start, end };
        }
    }

    // 3. Prefix/suffix slice fallback for single-line / sentence-split paragraphs
    if (body.length >= 24) {
        const prefix = body.slice(0, Math.min(24, body.length));
        const suffix = body.slice(-Math.min(24, body.length));
        const pIdx = findClosestIndex(fullText, prefix, expectedPos);
        if (pIdx !== -1) {
            const searchEnd = Math.min(fullText.length, pIdx + body.length + 200);
            const sIdx = fullText.indexOf(suffix, pIdx + prefix.length);
            if (sIdx !== -1 && sIdx <= searchEnd) {
                return { start: pIdx, end: sIdx + suffix.length };
            }
            return { start: pIdx, end: Math.min(fullText.length, pIdx + body.length) };
        }
    }

    return null;
}

/**
 * Scroll smoothly to the active highlighted passage and replay the flash animation
 */
function scrollToHighlightedChunk() {
    const markEl = document.getElementById(activeHighlightId);
    if (!markEl) return;

    markEl.scrollIntoView({ behavior: "smooth", block: "center" });
    markEl.classList.remove("target-flash");
    void markEl.offsetWidth; // Force reflow to restart CSS animation
    markEl.classList.add("target-flash");
}

/**
 * Render document content safely via DOM text nodes and highlight [start, end]
 */
function renderDocumentWithHighlight(fullText, range, isCodeFile) {
    if (!docViewerPre) return;

    docViewerPre.innerHTML = "";
    docViewerPre.className = isCodeFile
        ? "whitespace-pre-wrap break-words font-mono text-xs sm:text-[13px] leading-relaxed text-gray-800 dark:text-[#CECDC3] m-0"
        : "whitespace-pre-wrap break-words font-sans text-sm leading-7 text-gray-800 dark:text-[#CECDC3] m-0";

    if (!range || range.start < 0 || range.end <= range.start) {
        docViewerPre.textContent = fullText;
        return;
    }

    const beforeText = fullText.slice(0, range.start);
    const matchText = fullText.slice(range.start, range.end);
    const afterText = fullText.slice(range.end);

    if (beforeText) {
        docViewerPre.appendChild(document.createTextNode(beforeText));
    }

    const mark = document.createElement("mark");
    mark.id = "doc-viewer-highlight";
    mark.className = "rag-highlight-chunk target-flash";
    mark.textContent = matchText;
    docViewerPre.appendChild(mark);

    if (afterText) {
        docViewerPre.appendChild(document.createTextNode(afterText));
    }
}

/**
 * Fetch the persisted original document (or fall back to the archived chunk) and open the viewer modal
 */
export async function openRagDocModal({ file, chunkIndex, content, similarity, customNotice = "" }) {
    activeHighlightId = "doc-viewer-highlight";

    if (docViewerChunkBadge) {
        docViewerChunkBadge.className =
            "text-[11px] font-mono px-2 py-0.5 rounded-md bg-blue-50 dark:bg-[#205EA6]/25 text-blue-700 dark:text-[#4385BE] border border-blue-200/70 dark:border-[#4385BE]/30 shrink-0";
    }
    if (docViewerIssuesBar) {
        docViewerIssuesBar.classList.add("hidden");
        docViewerIssuesBar.innerHTML = "";
    }
    if (docViewerFooter) {
        docViewerFooter.textContent =
            "Vector search only retrieves local snippets, not the full document.";
    }

    if (!docViewerModal || !docViewerPre) return;

    const isCodeFile = /\.(go|py|pyw|js|jsx|mjs|cjs|cpp|cxx|cc|c|h|hpp)$/i.test(file || "");

    if (docViewerFilename) docViewerFilename.textContent = file || "Document Preview";
    if (docViewerChunkBadge) docViewerChunkBadge.textContent = `Chunk #${chunkIndex + 1}`;
    if (docViewerSimBadge) {
        if (similarity > 0) {
            docViewerSimBadge.textContent = `Similarity ${(similarity * 100).toFixed(1)}%`;
            docViewerSimBadge.classList.remove("hidden");
        } else {
            docViewerSimBadge.classList.add("hidden");
        }
    }
    if (docViewerNotice) {
        if (customNotice) {
            docViewerNotice.textContent = customNotice;
            docViewerNotice.classList.remove("hidden");
        } else {
            docViewerNotice.classList.add("hidden");
            docViewerNotice.textContent = "";
        }
    }

    docViewerPre.textContent = "Loading original document...";
    docViewerModal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    if (docViewerContent) docViewerContent.scrollTop = 0; // Reset stale scroll position

    try {
        const res = await fetch(`/api/doc-content?file=${encodeURIComponent(file)}`);
        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `HTTP ${res.status}`);
        }

        const doc = await res.json();
        const fullText = doc.content || "";
        const chunks = Array.isArray(doc.chunks) ? doc.chunks : [];
        const targetChunk = chunks[chunkIndex] || content || "";

        const range = findChunkRangeInText(fullText, targetChunk, chunks.length, chunkIndex);
        if (range) {
            renderDocumentWithHighlight(fullText, range, isCodeFile);
        } else if (chunks.length > 0) {
            // Fallback: render ordered chunks if exact text range matching failed
            let offset = 0;
            let fallbackStart = 0;
            let fallbackEnd = 0;
            const joined = chunks
                .map((c, idx) => {
                    if (idx === chunkIndex) {
                        fallbackStart = offset;
                        fallbackEnd = offset + c.length;
                    }
                    offset += c.length + 2;
                    return c;
                })
                .join("\n\n");
            renderDocumentWithHighlight(joined, { start: fallbackStart, end: fallbackEnd }, isCodeFile);
        } else {
            renderDocumentWithHighlight(fullText, null, isCodeFile);
        }
    } catch (err) {
        // Graceful fallback: show the cited snippet stored in chat history
        if (docViewerNotice) {
            docViewerNotice.textContent = `Note: ${err.message} Showing archived cited excerpt instead.`;
            docViewerNotice.classList.remove("hidden");
        }
        const fallbackBody = stripChunkHeader(content) || content || "(No excerpt available)";
        renderDocumentWithHighlight(fallbackBody, { start: 0, end: fallbackBody.length }, isCodeFile);
    }

    // Scroll to the highlighted section once the modal layout is painted
    requestAnimationFrame(() => {
        scrollToHighlightedChunk();
    });
}

/**
 * Render full plain text via safe DOM text nodes and highlight all oversized paragraphs
 */
function renderDocumentWithMultipleHighlights(fullText, issues, targetParaIndex) {
    if (!docViewerPre) return;

    docViewerPre.innerHTML = "";
    docViewerPre.className =
        "whitespace-pre-wrap break-words font-sans text-sm leading-7 text-gray-800 dark:text-[#CECDC3] m-0";

    const sorted = [...issues]
        .filter((item) => item.end_offset > item.start_offset)
        .sort((a, b) => a.start_offset - b.start_offset);

    let cursor = 0;

    sorted.forEach((issue) => {
        const start = Math.max(cursor, Math.min(fullText.length, issue.start_offset));
        const end = Math.max(start, Math.min(fullText.length, issue.end_offset));

        if (start > cursor) {
            docViewerPre.appendChild(document.createTextNode(fullText.slice(cursor, start)));
        }

        if (end > start) {
            const mark = document.createElement("mark");
            mark.id = `oversize-para-${issue.paragraph_index}`;
            mark.className = "rag-highlight-oversize";
            if (issue.paragraph_index === targetParaIndex) {
                mark.classList.add("target-flash");
            }
            mark.textContent = fullText.slice(start, end);
            docViewerPre.appendChild(mark);
        }

        cursor = end;
    });

    if (cursor < fullText.length) {
        docViewerPre.appendChild(document.createTextNode(fullText.slice(cursor)));
    }
}

/**
 * Open read-only document viewer modal highlighting oversized paragraphs prior to ingestion
 */
export function openOversizedDocModal({
    fileName,
    fullText,
    totalParagraphs,
    maxChars = 2000,
    issues = [],
    targetParagraphIndex = null,
}) {
    if (!docViewerModal || !docViewerPre) return;

    const initialTarget = targetParagraphIndex ?? issues[0]?.paragraph_index ?? null;
    activeHighlightId = initialTarget ? `oversize-para-${initialTarget}` : "doc-viewer-highlight";

    if (docViewerFilename) {
        docViewerFilename.textContent = fileName || "Document Preview";
    }
    if (docViewerChunkBadge) {
        docViewerChunkBadge.className =
            "text-[11px] font-mono px-2 py-0.5 rounded-md bg-rose-50 dark:bg-[#AF3029]/20 text-[#AF3029] dark:text-[#D14D41] border border-rose-200/80 dark:border-[#AF3029]/40 shrink-0";
        docViewerChunkBadge.textContent = `${issues.length}/${totalParagraphs} Exceed Limit`;
    }
    if (docViewerSimBadge) {
        docViewerSimBadge.classList.add("hidden");
    }
    if (docViewerNotice) {
        docViewerNotice.textContent =
            `Rejected prior to ingestion: ${issues.length} paragraph(s) exceed the ${maxChars}-character limit. Click a badge below to locate each section, then split it in your editor and re-upload.`;
        docViewerNotice.classList.remove("hidden");
    }
    if (docViewerFooter) {
        docViewerFooter.textContent =
            `Read-only preview. Highlighted regions exceed ${maxChars} characters; edit the source file externally and re-upload.`;
    }

    // Build quick-jump badges inside the modal header bar
    if (docViewerIssuesBar) {
        docViewerIssuesBar.innerHTML = "";
        const updateActivePill = (selectedIdx) => {
            docViewerIssuesBar.querySelectorAll(".doc-viewer-issue-pill").forEach((pill) => {
                const isActive = Number(pill.dataset.paraIndex) === selectedIdx;
                pill.className = isActive
                    ? "doc-viewer-issue-pill px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[#AF3029] text-[#FFFCF0] border border-[#AF3029] cursor-pointer transition-all"
                    : "doc-viewer-issue-pill px-2 py-0.5 rounded-md text-[11px] font-mono bg-white dark:bg-[#1C1B1A] text-[#AF3029] dark:text-[#D14D41] border border-rose-200 dark:border-[#AF3029]/40 hover:bg-rose-100/70 dark:hover:bg-[#AF3029]/25 cursor-pointer transition-all";
            });
        };

        issues.forEach((issue) => {
            const lineDesc = issue.end_line > issue.start_line
                ? `L${issue.start_line}-${issue.end_line}`
                : `L${issue.start_line}`;

            const pill = document.createElement("button");
            pill.type = "button";
            pill.className = "doc-viewer-issue-pill";
            pill.dataset.paraIndex = String(issue.paragraph_index);
            pill.textContent = `#${issue.paragraph_index} (${lineDesc} · ${issue.char_count} chars)`;
            pill.addEventListener("click", () => {
                activeHighlightId = `oversize-para-${issue.paragraph_index}`;
                updateActivePill(issue.paragraph_index);
                scrollToHighlightedChunk();
            });
            docViewerIssuesBar.appendChild(pill);
        });

        updateActivePill(initialTarget);
        docViewerIssuesBar.classList.remove("hidden");
    }

    renderDocumentWithMultipleHighlights(fullText, issues, initialTarget);
    docViewerModal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    if (docViewerContent) docViewerContent.scrollTop = 0; // Reset stale scroll position before jumping

    requestAnimationFrame(() => {
        scrollToHighlightedChunk();
    });
}

/**
 * Render an amber warning banner below an AI bubble when any retrieved block was truncated by budget.
 */
export function renderRagTruncationBanner(wrapperCol, sources) {
    if (!wrapperCol || !Array.isArray(sources) || sources.length === 0) return;

    // Remove stale banner if re-rendering
    wrapperCol.querySelector(".rag-truncation-banner")?.remove();

    // Deduplicate truncated scopes so a multi-chunk function only shows one clean warning
    const seen = new Set();
    const truncatedItems = [];
    for (const src of sources) {
        if (!src || !src.truncated) continue;
        const key = `${src.file}::${src.scope_label || src.chunk_index}`;
        if (seen.has(key)) continue;
        seen.add(key);
        truncatedItems.push(src);
    }

    if (truncatedItems.length === 0) return;

    const banner = document.createElement("div");
    banner.className =
        "rag-truncation-banner mt-2 p-2.5 px-3 rounded-xl bg-amber-50/85 dark:bg-amber-950/35 backdrop-blur-md border border-amber-300/70 dark:border-amber-600/35 text-xs font-mono text-amber-800 dark:text-amber-300 flex flex-col gap-1.5 max-w-full shadow-2xs";

    truncatedItems.forEach((src) => {
        const row = document.createElement("div");
        row.className = "flex flex-wrap items-center justify-between gap-2";

        const labelText = src.scope_label
            ? `${src.file} · ${src.scope_label}`
            : `${src.file} (Chunk #${(src.chunk_index ?? 0) + 1})`;
        const ratioText =
            src.recalled_chunks && src.total_scope_chunks
                ? ` (${src.recalled_chunks}/${src.total_scope_chunks} chunks recalled)`
                : "";

        const msgSpan = document.createElement("span");
        msgSpan.className = "leading-relaxed break-words";
        msgSpan.textContent = `⚠️ Oversized block exceeded context limit${ratioText}: ${labelText}`;

        const jumpBtn = document.createElement("button");
        jumpBtn.type = "button";
        jumpBtn.className =
            "rag-truncation-jump-btn shrink-0 px-2 py-0.5 rounded-md bg-amber-200/70 hover:bg-amber-300/80 dark:bg-amber-500/20 dark:hover:bg-amber-500/35 text-amber-900 dark:text-amber-200 border border-amber-400/50 dark:border-amber-500/40 font-semibold transition-all cursor-pointer active:scale-95";
        jumpBtn.textContent = "View Original";
        jumpBtn.dataset.ragFile = src.file;
        jumpBtn.dataset.ragChunkIndex = String(src.chunk_index ?? 0);
        jumpBtn.dataset.ragContent = src.content || "";
        jumpBtn.dataset.ragSimilarity = String(src.similarity ?? 0);
        jumpBtn.dataset.ragNotice = `Notice: "${src.scope_label || src.file}" exceeded the retrieval context limit${ratioText}. Jumped to the matched excerpt below — scroll to inspect the full source.`;

        row.appendChild(msgSpan);
        row.appendChild(jumpBtn);
        banner.appendChild(row);
    });

    const aiBubble = wrapperCol.querySelector(".ai-bubble");
    if (aiBubble) {
        aiBubble.insertAdjacentElement("afterend", banner);
    } else {
        wrapperCol.appendChild(banner);
    }
}