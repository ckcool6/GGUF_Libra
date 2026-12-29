/**
 * Copyright 2026 Lu ZhiYuan
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * search-web.js - Standalone Web Search Module (UI & Citation Renderer)
 */

let currentSearchSources = [];
let isWebSearchEnabled = localStorage.getItem("enable_web_search") === "true";

// DOM references
let webSearchBtn = null;
let customSearchKeyInput = null;
let customSearchUrlInput = null;
let creditsBadge = null;
let creditsCount = null;

/**
 * Format news publication date into readable local time YYYY-MM-DD HH:mm
 */
function formatPublishedDate(rawDate) {
    if (!rawDate) return "";
    const parsed = new Date(rawDate);
    if (isNaN(parsed.getTime())) return rawDate;
    const pad = (n) => String(n).padStart(2, "0");
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

/**
 * Initialize web search elements and bind user interaction events
 */
export function initWebSearch() {
    webSearchBtn = document.getElementById("web-search-btn");
    customSearchKeyInput = document.getElementById("custom-search-key");
    customSearchUrlInput = document.getElementById("custom-search-url");
    creditsBadge = document.getElementById("credits-badge");
    creditsCount = document.getElementById("credits-count");

    updateWebSearchBtnUI();

    if (webSearchBtn) {
        webSearchBtn.addEventListener("click", () => {
            isWebSearchEnabled = !isWebSearchEnabled;
            localStorage.setItem("enable_web_search", isWebSearchEnabled);
            updateWebSearchBtnUI();
        });
    }

    if (customSearchKeyInput) {
        customSearchKeyInput.addEventListener("blur", () => {
            fetchUserCredits(customSearchKeyInput.value.trim());
        });
    }
}

/**
 * Check if web search toggle is currently active
 */
export function isWebSearchActive() {
    return isWebSearchEnabled;
}

/**
 * Sources management
 */
export function clearSearchSources() {
    currentSearchSources = [];
}

export function getSearchSources() {
    return currentSearchSources;
}

export function setSearchSources(sources) {
    currentSearchSources = sources || [];
}

/**
 * Update the web search icon UI state next to the input area
 */
function updateWebSearchBtnUI() {
    if (!webSearchBtn) return;
    if (isWebSearchEnabled) {
        webSearchBtn.classList.add(
            "text-emerald-600", "dark:text-[#879A39]",
            "bg-emerald-50", "dark:bg-[#879A39]/15"
        );
        webSearchBtn.classList.remove("text-gray-400", "dark:text-[#878580]");
        webSearchBtn.title = "Web Search: ON (Pro)";
        webSearchBtn.querySelector("svg")?.classList.add("scale-110");
    } else {
        webSearchBtn.classList.remove(
            "text-emerald-600", "dark:text-[#879A39]",
            "bg-emerald-50", "dark:bg-[#879A39]/15"
        );
        webSearchBtn.classList.add("text-gray-400", "dark:text-[#878580]");
        webSearchBtn.title = "Web Search: OFF";
        webSearchBtn.querySelector("svg")?.classList.remove("scale-110");
    }
}

/**
 * Settings modal: populate Key and refresh credit balance upon opening
 */
export function loadSearchSettings() {
    const savedKey = localStorage.getItem("custom_search_key") || "";
    const savedGateway = localStorage.getItem("custom_search_gateway_url") || "";

    if (customSearchKeyInput) customSearchKeyInput.value = savedKey;
    if (customSearchUrlInput) customSearchUrlInput.value = savedGateway;

    fetchUserCredits(savedKey);
}

/**
 * Settings modal: persist Key to storage upon saving
 */
export function saveSearchSettings() {
    if (customSearchKeyInput) {
        localStorage.setItem("custom_search_key", customSearchKeyInput.value.trim());
    }
    if (customSearchUrlInput) {
        localStorage.setItem("custom_search_gateway_url", customSearchUrlInput.value.trim());
    }
}

/**
 * Fetch credits via local Go backend proxy 
 */
export async function fetchUserCredits(searchKey) {
    if (!searchKey || !creditsBadge || !creditsCount) {
        creditsBadge?.classList.add("hidden");
        return;
    }

    const savedGateway = localStorage.getItem("custom_search_gateway_url") || "";

    try {
        let apiUrl = `/api/search/credits?key=${encodeURIComponent(searchKey)}`;
        if (savedGateway) {
            apiUrl += `&gateway_url=${encodeURIComponent(savedGateway)}`;
        }

        const res = await fetch(apiUrl);
        if (res.ok) {
            const data = await res.json();
            creditsCount.innerText = data.credits;
            creditsBadge.classList.remove("hidden");
        } else {
            creditsBadge.classList.add("hidden");
        }
    } catch (e) {
        console.warn("Failed to check credits:", e);
        creditsBadge?.classList.add("hidden");
    }
}

/**
 * Convert [1], [1, 2] in HTML into clickable citation badge cards
 */
export function linkifyCitations(html, sources = currentSearchSources) {
    if (!sources || sources.length === 0) return html;

    const container = document.createElement("div");
    container.innerHTML = html;

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;

            if (parent.closest("pre, code, a, script, style, .katex")) {
                return NodeFilter.FILTER_REJECT;
            }

            return /\[\d+(?:\s*[,，、]\s*\d+)*\]/.test(node.nodeValue)
                ? NodeFilter.FILTER_ACCEPT
                : NodeFilter.FILTER_REJECT;
        }
    });

    const textNodes = [];
    let currentNode;
    while ((currentNode = walker.nextNode())) {
        textNodes.push(currentNode);
    }

    textNodes.forEach((textNode) => {
        const text = textNode.nodeValue;
        const regex = /\[(\d+(?:\s*[,，、]\s*\d+)*)\]/g;
        const frag = document.createDocumentFragment();
        let lastIndex = 0;
        let match;

        while ((match = regex.exec(text)) !== null) {
            if (match.index > lastIndex) {
                frag.appendChild(
                    document.createTextNode(text.slice(lastIndex, match.index))
                );
            }

            const nums = match[1].split(/\s*[,，、]\s*/);
            const tempFrag = document.createDocumentFragment();
            let hasValidLink = false;

            nums.forEach((numStr) => {
                const index = parseInt(numStr, 10) - 1;
                const source = sources[index];
                const rawUrl = (source?.url || "").trim();

                if (source && /^https?:\/\//i.test(rawUrl)) {
                    hasValidLink = true;

                    const a = document.createElement("a");
                    a.href = rawUrl;
                    a.target = "_blank";
                    a.rel = "noopener noreferrer";
                    a.className =
                        "citation-badge inline-flex items-center justify-center text-[10px] font-mono font-semibold text-emerald-700 dark:text-[#879A39] bg-emerald-100/70 dark:bg-[#879A39]/15 border border-emerald-300/80 dark:border-[#879A39]/30 rounded px-1.5 py-0.2 mx-0.5 align-super hover:underline hover:scale-105 active:scale-95 transition-all shadow-2xs select-none";

                    let tooltipText = source.title || "Reference source";
                    if (source.published_date) {
                        tooltipText += ` (${formatPublishedDate(source.published_date)})`;
                    }

                    a.title = tooltipText;
                    a.textContent = `[${numStr}]`;

                    tempFrag.appendChild(a);
                } else {
                    tempFrag.appendChild(document.createTextNode(`[${numStr}]`));
                }
            });

            if (hasValidLink) {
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
