/**
 * Copyright 2026 Lu ZhiYuan
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import DOMPurify from "dompurify";
import { marked } from "marked";
import twemoji from "twemoji";
import hljs from "highlight.js";
import katex from "katex";
import "katex/dist/katex.min.css";
import "highlight.js/styles/atom-one-light.min.css";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import {
    initWebSearch,
    isWebSearchActive,
    clearSearchSources,
    getSearchSources,
    setSearchSources,
    linkifyCitations,
    loadSearchSettings,
    saveSearchSettings,
} from "./search-web.js";
import {
    initRagCitations,
    clearRagSources,
    getRagSources,
    setRagSources,
    linkifyRagCitations,
    openOversizedDocModal,
    renderRagTruncationBanner,
} from "./rag-citation.js";


//=====================================icons===================================================
const SEND_ICON_HTML = `
<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <line x1="12" y1="19" x2="12" y2="5"></line>
    <polyline points="5 12 12 5 19 12"></polyline>
</svg>`;

const SIDE_BRANCH_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -0.125em;">
  <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/>
  <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>
</svg>
`

// Compress context icon
const COMPRESS_ICON_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -0.125em;">
  <path d="M12 22v-6"/>
  <path d="M12 8V2"/>
  <path d="M4 12H2"/>
  <path d="M10 12H8"/>
  <path d="M16 12h-2"/>
  <path d="M22 12h-2"/>
  <path d="m15 19-3-3-3 3"/>
  <path d="m15 5-3 3-3-3"/>
</svg>
`;

// Rollback / Undo icon
const ROLLBACK_ICON_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -0.125em;">
  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
  <path d="M3 3v5h5"/>
</svg>
`;

const SANDBOX_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -0.125em;">
  <path d="M12 10a6 6 0 0 0-6-6H3v2a6 6 0 0 0 6 6h3"/>
  <path d="M12 14a6 6 0 0 1 6-6h3v1a6 6 0 0 1-6 6h-3"/>
  <path d="M12 20v-10"/>
</svg>
`
const LOADING_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="currentColor" style="vertical-align: -0.125em;">
  <path d="M6 2v6h.01L6 8.01 10 12l-4 4 .01.01H6V22h12v-5.99h-.01L18 16l-4-4 4-3.99-.01-.01H18V2H6zm10 14.5V20H8v-3.5l4-4 4 4z"/>
</svg>
`
const SUMMARY_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -0.125em;">
  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
</svg>
`

const SWITCH_MAIN_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -0.125em;">
  <path d="M9 14 4 9l5-5"/>
  <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/>
</svg>
`;

const MERGE_ICON_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -0.125em;">
  <circle cx="18" cy="18" r="3"/>
  <circle cx="6" cy="6" r="3"/>
  <path d="M6 21V9a9 9 0 0 0 9 9"/>
</svg>
`;

const WARNING_ICON_HTML = `
<svg class="w-4 h-4 text-amber-500 shrink-0 inline-block align-sub" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
    <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
</svg>`;

const RETRY_ICON_HTML = `
<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -0.125em;">
  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
  <path d="M3 3v5h5"/>
  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/>
  <path d="M21 21v-5h-5"/>
</svg>
`;


// ==================================== UTILITY FUNCTIONS =====================================
// Escape user plain text and handle line breaks
function formatUserText(str) {
    // Create a temporary div to escape text using the browser's textContent property
    const temp = document.createElement("div");
    temp.textContent = str;
    const escapedStr = temp.innerHTML; // Converts < to &lt;, etc.

    // Replace newlines with <br> tags
    return escapedStr.replace(/\n/g, "<br>");
}

// AI Markdown rendering with XSS sanitization
function sanitizeAndWrapHtml(rawHtml) {
    let cleanHtml = DOMPurify.sanitize(rawHtml, {
        ADD_TAGS: ["use", "path", "svg"], // Allow KaTeX / Math SVG tags
        ADD_ATTR: ["target", "allow"],
    });

    if (cleanHtml.includes("<table")) {
        const temp = document.createElement("div");
        temp.innerHTML = cleanHtml;
        temp.querySelectorAll("table").forEach((table) => {
            if (table.parentElement?.classList.contains("table-wrapper")) return;
            const wrapper = document.createElement("div");
            wrapper.className = "table-wrapper";
            table.parentNode.insertBefore(wrapper, table);
            wrapper.appendChild(table);
        });
        cleanHtml = temp.innerHTML;
    }

    return cleanHtml;
}

// AI Markdown rendering with XSS sanitization
function safeMarkdownParse(content) {
    return sanitizeAndWrapHtml(marked.parse(content));
}

function renderStreamIncremental(containerEl, markdownText) {
    try {
        const tokens = marked.lexer(markdownText);
        const renderTokens = tokens.filter((t) => t.type !== "space");

        for (let i = 0; i < renderTokens.length; i++) {
            const token = renderTokens[i];
            let blockEl = containerEl.children[i];

            if (blockEl && blockEl.classList.contains("md-block") && blockEl.dataset.raw === token.raw) {
                continue;
            }

            if (!blockEl || !blockEl.classList.contains("md-block")) {
                blockEl = document.createElement("div");
                blockEl.className = "md-block";
                if (containerEl.children[i]) {
                    containerEl.replaceChild(blockEl, containerEl.children[i]);
                } else {
                    containerEl.appendChild(blockEl);
                }
            }

            const subTokens = [token];
            subTokens.links = tokens.links || {};
            const cleanHtml = sanitizeAndWrapHtml(marked.parser(subTokens));

            blockEl.dataset.raw = token.raw;
            blockEl.innerHTML = cleanHtml;
            blockEl.classList.toggle("hidden", cleanHtml.trim() === "");

            blockEl.querySelectorAll("pre code").forEach((el) => hljs.highlightElement(el));
        }

        while (containerEl.children.length > renderTokens.length) {
            containerEl.lastElementChild.remove();
        }
    } catch (_) {
        containerEl.innerHTML = safeMarkdownParse(markdownText);
        containerEl.querySelectorAll("pre code").forEach((el) => hljs.highlightElement(el));
    }
}

// Smart scroll: Auto-scroll only when user is near the bottom
function scrollToBottomIfNear() {
    const isAtBottom =
        chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 120;
    if (isAtBottom) {
        chatBox.scrollTop = chatBox.scrollHeight;
    }
}

// Initialize prompt selector dropdown 
async function initPromptSelect() {
    const triggerBtn = document.getElementById("prompt-select-btn");
    const menuEl = document.getElementById("prompt-select-menu");
    const labelEl = document.getElementById("prompt-select-label");
    const arrowEl = triggerBtn?.querySelector("svg");

    if (!triggerBtn || !menuEl) return;

    try {
        const res = await fetch("/api/prompts", { headers: getHeaders() });
        if (!res.ok) throw new Error(`HTTP status error: ${res.status}`);

        const data = await res.json();
        const prompts = data.prompts || [];
        const activeId = data.active || "";

        menuEl.innerHTML = "";
        menuEl.classList.remove("w-48", "w-56");
        menuEl.classList.add("w-64");

        if (prompts.length > 0) {
            const currentPrompt = prompts.find(p => p.id === activeId) || prompts[0];
            if (labelEl && currentPrompt) {
                labelEl.innerText = currentPrompt.name;
                triggerBtn.dataset.value = currentPrompt.id;
                updatePromptSelectBtnAvatar(currentPrompt.id);
            }

            prompts.forEach((p) => {
                const isSelected = p.id === (currentPrompt ? currentPrompt.id : activeId);
                const optEl = document.createElement("div");
                optEl.className = `custom-header-option px-3 py-2.5 text-sm rounded-xl cursor-pointer flex items-center justify-between transition-colors hover:bg-black/5 dark:hover:bg-[#282726] ${isSelected ? 'text-[#879A39] font-medium bg-[#879A39]/10' : 'text-gray-700 dark:text-[#CECDC3]'}`; optEl.dataset.value = p.id;
                const avatarSrc = getPromptAvatar(p.id);
                const avatarInner = avatarSrc
                    ? `<img src="${avatarSrc}" class="w-full h-full object-cover avatar-img">`
                    : `<span class="default-icon text-[11px]">✨</span>`;

                optEl.innerHTML = `
                    <div class="flex items-center gap-2.5 min-w-0">
                        <div class="prompt-avatar-wrapper relative group/avatar w-8 h-8 rounded-full border border-gray-200 dark:border-gray-700/80 overflow-hidden shrink-0 flex items-center justify-center bg-gray-100 dark:bg-white/5" title="Click to upload/change avatar for this prompt">
                            <div class="avatar-display w-full h-full flex items-center justify-center">${avatarInner}</div>
                            <div class="absolute inset-0 bg-black/50 text-white flex items-center justify-center opacity-0 group-hover/avatar:opacity-100 transition-opacity">
                                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" />
                                </svg>
                            </div>
                            <input type="file" accept="image/*" class="prompt-avatar-file-input hidden">
                        </div>
                        <span class="truncate font-medium">${p.name}</span>
                    </div>
                    <span class="check-icon text-xs shrink-0 ml-2 ${isSelected ? '' : 'hidden'}">✓</span>
                `;

                const avatarWrapper = optEl.querySelector(".prompt-avatar-wrapper");
                const fileInput = optEl.querySelector(".prompt-avatar-file-input");
                fileInput.onclick = (e) => e.stopPropagation();

                avatarWrapper.onclick = (e) => {
                    e.stopPropagation();
                    fileInput.click();
                };

                fileInput.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;
                    try {
                        const compressed = await compressAvatar(file);
                        savePromptAvatar(p.id, compressed);
                        avatarWrapper.querySelector(".avatar-display").innerHTML = `<img src="${compressed}" class="w-full h-full object-cover avatar-img">`;
                        document.querySelectorAll(`.ai-avatar-node[data-prompt-id="${p.id}"]`).forEach(node => {
                            node.outerHTML = getAiAvatarHtml(p.id);
                        });
                        if (triggerBtn.dataset.value === p.id) {
                            updatePromptSelectBtnAvatar(p.id);
                            document.querySelectorAll(".ai-avatar-node").forEach(node => {
                                node.outerHTML = getAiAvatarHtml(p.id);
                            });
                        }
                    } catch (err) {
                        console.error("Failed to upload prompt avatar:", err);
                        alert("Failed to process image: " + err.message);

                    } finally {
                        fileInput.value = "";
                    }
                };

                optEl.onclick = async (e) => {
                    e.stopPropagation();
                    const newId = p.id;
                    if (triggerBtn.dataset.value === newId) {
                        menuEl.classList.add("hidden");
                        if (arrowEl) arrowEl.style.transform = "";
                        return;
                    }

                    // Disallow switching persona while inside a side branch
                    if (SideTracker.isSide()) {
                        menuEl.classList.add("hidden");
                        if (arrowEl) arrowEl.style.transform = "";
                        alert("Cannot switch persona inside a side branch. Please Merge or Discard back to Main first.");
                        return;
                    }

                    // Check if the current session already has ongoing conversation history
                    const hasUserMessages = document.querySelectorAll("#chat-box .user-bubble").length > 0;

                    if (hasUserMessages) {
                        // Enforce 1-Branch-1-Persona rule: intercept persona switch in active branches
                        menuEl.classList.add("hidden");
                        if (arrowEl) arrowEl.style.transform = "";

                        const currentName = labelEl.innerText;
                        const targetName = p.name;
                        const isCurrentlySide = SideTracker.isSide();
                        const forkTypeDesc = isCurrentlySide ? "Side Chat (inheriting summary)" : "*Isolated* Side Chat";

                        const shouldFork = await showConfirm(
                            `Current branch is dedicated to [${currentName}]. To chat with [${targetName}], a new ${forkTypeDesc} will be forked. Proceed?`
                        );

                        if (shouldFork) {
                            await doForkSide(isCurrentlySide, newId);
                        }
                        return;
                    }

                    // Fresh chat (no messages yet): allow switching starting persona in place
                    if (chatAbortController) {
                        chatAbortController.abort();
                        chatAbortController = null;
                    }

                    loading.classList.add("hidden");
                    sendBtn.classList.remove("is-loading");
                    sendBtn.innerHTML = SEND_ICON_HTML;

                    try {
                        const switchRes = await fetch("/api/switch-prompt", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ id: newId }),
                        });

                        if (!switchRes.ok) throw new Error("Failed to switch prompt");

                        labelEl.innerText = p.name;
                        triggerBtn.dataset.value = newId;
                        updatePromptSelectBtnAvatar(newId);

                        menuEl.querySelectorAll(".custom-header-option").forEach(item => {
                            item.classList.remove("text-[#879A39]", "font-medium", "bg-[#879A39]/10");
                            item.classList.add("text-gray-700", "dark:text-[#CECDC3]");
                            item.querySelector(".check-icon")?.classList.add("hidden");
                        });
                        optEl.classList.add("text-[#879A39]", "font-medium", "bg-[#879A39]/10");
                        optEl.classList.remove("text-gray-700", "dark:text-[#CECDC3]");
                        optEl.querySelector(".check-icon")?.classList.remove("hidden");

                        // Sync avatar on the initial greeting message
                        document.querySelectorAll(".ai-avatar-node").forEach(node => {
                            node.outerHTML = getAiAvatarHtml(newId);
                        });

                        get_ctx_usage();
                    } catch (err) {
                        console.error("Failed to switch prompt:", err);
                    } finally {
                        menuEl.classList.add("hidden");
                        if (arrowEl) arrowEl.style.transform = "";
                    }
                };

                menuEl.appendChild(optEl);
            });

            triggerBtn.onclick = (e) => {
                e.stopPropagation();
                const isHidden = menuEl.classList.toggle("hidden");
                if (arrowEl) arrowEl.style.transform = isHidden ? "" : "rotate(180deg)";
            };

            document.addEventListener("click", () => {
                if (!menuEl.classList.contains("hidden")) {
                    menuEl.classList.add("hidden");
                    if (arrowEl) arrowEl.style.transform = "";
                }
            });

        } else {
            labelEl.innerText = "No Prompts";
            triggerBtn.disabled = true;
        }
    } catch (e) {
        console.error("Failed to load prompt list:", e);
        if (labelEl) labelEl.innerText = "Disconnected";
        triggerBtn.disabled = true;
    }
}

// Get unified request headers
function getHeaders() {
    const key = localStorage.getItem("custom_api_key") || "";
    return {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`, // Standard authorization header checked by backends
    };
}

function updateBranchIndicator(text) {
    const indicator = document.getElementById("branch-indicator");
    if (indicator) {
        indicator.innerText = `current：${text}`;

        indicator.classList.remove(
            "text-gray-600", "dark:text-gray-300",
            "text-emerald-600", "dark:text-emerald-400",
            "text-amber-600", "dark:text-amber-400"
        );

        if (text.startsWith("side")) {
            indicator.classList.add("text-emerald-600", "dark:text-emerald-400");
        } else {
            indicator.classList.add("text-amber-600", "dark:text-amber-400");
        }
    }
}

/**
 * Unified modal dialog for both alert notices and confirmations
 * (Replaces native alert/confirm to prevent Electron/Tabby webview focus-freeze bugs)
 * @param {string} message - Message text to display
 * @param {boolean} isAlert - If true, displays as an alert dialog with only the OK button
 * @returns {Promise<boolean>}
 */
function showModalDialog(message, isAlert = false) {
    return new Promise((resolve) => {
        const modal = document.getElementById("confirm-modal");
        const titleEl = document.getElementById("confirm-modal-title");
        const msgEl = document.getElementById("confirm-modal-msg");
        const okBtn = document.getElementById("confirm-modal-ok");
        const cancelBtn = document.getElementById("confirm-modal-cancel");

        if (titleEl) {
            titleEl.innerText = isAlert ? "Notice" : "Confirmation";
        }
        msgEl.innerText = message;

        // If alert mode: hide the Cancel button; otherwise show it
        if (isAlert) {
            cancelBtn.classList.add("hidden");
            okBtn.innerText = "Got it";
            okBtn.className = "px-4 py-2 text-xs font-medium text-[#FFFCF0] bg-[#205EA6] hover:bg-[#1B4B82] dark:bg-[#205EA6]/80 dark:hover:bg-[#205EA6] active:scale-[0.98] rounded-xl transition-all shadow-xs";
        } else {
            cancelBtn.classList.remove("hidden");
            okBtn.innerText = "Confirm";
            okBtn.className = "px-4 py-2 text-xs font-medium text-[#FFFCF0] bg-[#AF3029] hover:bg-[#871F1B] dark:bg-[#AF3029]/80 dark:hover:bg-[#AF3029] active:scale-[0.98] rounded-xl transition-all shadow-xs";
        }

        modal.classList.remove("hidden");
        setTimeout(() => okBtn?.focus(), 50);

        const close = (result) => {
            modal.classList.add("hidden");
            okBtn.onclick = null;
            cancelBtn.onclick = null;
            // Smoothly restore focus back to the user input field
            setTimeout(() => input?.focus(), 50);
            resolve(result);
        };

        okBtn.onclick = () => close(true);
        cancelBtn.onclick = () => close(false);
    });
}

// Confirmation helper returning a Promise<boolean>
function showConfirm(message) {
    return showModalDialog(message, false);
}

// Globally override native window.alert with custom modal
window.alert = function (message) {
    showModalDialog(message, true);
};

// prompt avatar
function getPromptAvatar(promptId) {
    if (!promptId) return "";
    try {
        const avatars = JSON.parse(localStorage.getItem("prompt_avatars") || "{}");
        return avatars[promptId] || "";
    } catch (_) {
        return "";
    }
}

function savePromptAvatar(promptId, base64) {
    if (!promptId) return;
    try {
        const avatars = JSON.parse(localStorage.getItem("prompt_avatars") || "{}");
        if (base64) {
            avatars[promptId] = base64;
        } else {
            delete avatars[promptId];
        }
        localStorage.setItem("prompt_avatars", JSON.stringify(avatars));
    } catch (e) {
        console.error("Failed to save prompt avatar:", e);
    }
}

function updatePromptSelectBtnAvatar(promptId) {
    const previewEl = document.getElementById("prompt-select-avatar-preview");
    if (!previewEl) return;
    const avatar = getPromptAvatar(promptId);
    if (avatar) {
        previewEl.innerHTML = `<img src="${avatar}" class="w-full h-full object-cover">`;
    } else {
        previewEl.innerHTML = `<span class="text-[10px]">✨</span>`;
    }
}

async function compressAvatar(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (e) => {
            const img = new Image();
            img.src = e.target.result;
            img.onload = () => {
                const canvas = document.createElement("canvas");
                const size = 128;
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext("2d");

                const minSide = Math.min(img.width, img.height);
                const sx = (img.width - minSide) / 2;
                const sy = (img.height - minSide) / 2;
                ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

                resolve(canvas.toDataURL("image/jpeg", 0.85));
            };
            img.onerror = () => reject(new Error("Image decode failed"));
        };
        reader.onerror = () => reject(new Error("File read failed"));
    });
}

// ==================================== INIT & EXTENSIONS LOAD =============================
// Custom marked extension to accurately intercept $$ and $
const latexExtension = {
    name: "inlineLatex",
    level: "inline",
    start(src) {
        return src.indexOf("$");
    },
    tokenizer(src) {
        // Match block LaTeX $$...$$ first
        const blockMatch = /^\$\$\s*([\s\S]*?)\s*\$\$/.exec(src);
        if (blockMatch) {
            return {
                type: "inlineLatex",
                raw: blockMatch[0],
                text: blockMatch[1],
                displayMode: true,
            };
        }
        // Match inline LaTeX $...$
        const inlineMatch = /^\$([^\$\n]+?)\$/.exec(src);
        if (inlineMatch) {
            return {
                type: "inlineLatex",
                raw: inlineMatch[0],
                text: inlineMatch[1],
                displayMode: false,
            };
        }
    },
    renderer(token) {
        try {
            return katex.renderToString(token.text, {
                displayMode: token.displayMode,
                throwOnError: false,
            });
        } catch (err) {
            return token.raw;
        }
    },
};

marked.use({ extensions: [latexExtension] });

marked.setOptions({
    highlight: (code, lang) => {
        if (lang && hljs.getLanguage(lang))
            return hljs.highlight(code, { language: lang }).value;
        return hljs.highlightAuto(code).value;
    },
    breaks: true,
    gfm: true,
});

window.onload = async () => {
    initWallpaper();
    await initPromptSelect();

    const savedTheme = localStorage.getItem("theme");
    initWebSearch();
    initRagCitations();

    if (
        savedTheme === "dark" ||
        (!savedTheme &&
            window.matchMedia("(prefers-color-scheme: dark)").matches)
    ) {
        document.documentElement.classList.add("dark-mode-active", "dark");
        updateModeIcon(true);
    } else {
        document.documentElement.classList.remove("dark-mode-active", "dark");
        updateModeIcon(false);
    }

    await loadHistory();

    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (sendBtn.classList.contains("is-loading")) {
                return;
            }
            send();
        }
    });
    checkLlamaConnection();
    get_ctx_usage();

    setInterval(() => {
        checkLlamaConnection();
        get_ctx_usage();
    }, 10000);
};

async function loadHistory() {
    try {
        const res = await fetch("/api/history", { headers: getHeaders() });

        const currentBranch = res.headers.get("X-Current-Branch") || "main";
        const isNodeCompressed = res.headers.get("X-Node-Compressed") === "true";

        if (currentBranch) {
            updateBranchIndicator(currentBranch);
        }

        const currentPrompt = res.headers.get("X-Current-Prompt");
        if (currentPrompt) {
            const triggerBtn = document.getElementById("prompt-select-btn");
            const labelEl = document.getElementById("prompt-select-label");
            const menuEl = document.getElementById("prompt-select-menu");

            if (triggerBtn && labelEl && menuEl) {
                triggerBtn.dataset.value = currentPrompt;

                updatePromptSelectBtnAvatar(currentPrompt);

                menuEl.querySelectorAll(".custom-header-option").forEach(item => {
                    const isMatch = item.dataset.value === currentPrompt;
                    if (isMatch) {
                        labelEl.innerText = item.querySelector("span.truncate") ? item.querySelector("span.truncate").innerText : item.innerText;
                        item.classList.add("text-[#879A39]", "font-medium", "bg-[#879A39]/10");
                        item.classList.remove("text-gray-700", "dark:text-[#CECDC3]");
                        item.querySelector(".check-icon")?.classList.remove("hidden");
                    } else {
                        item.classList.remove("text-[#879A39]", "font-medium", "bg-[#879A39]/10");
                        item.classList.add("text-gray-700", "dark:text-[#CECDC3]");
                        item.querySelector(".check-icon")?.classList.add("hidden");
                    }
                });
            }
        }

        const historyList = await res.json();

        if (Array.isArray(historyList) && historyList.length > 0) {
            chatBox.innerHTML = "";
            SideTracker.bubbles = [];

            const isCurrentInSide = currentBranch.toLowerCase().includes("side");
            let lastAiWrapperCol = null;

            historyList.forEach((m, idx) => {
                const isUser = m.role === "user";
                const content = isUser
                    ? formatUserText(m.content)
                    : safeMarkdownParse(m.content);

                const isSideMsg = Boolean(m.branch && m.branch.toLowerCase().includes("side"));
                const isDiscarded = Boolean(m.discarded);

                if (isUser) {
                    let userBubbleInner = "";
                    const msgImages = getMsgImages(m);
                    if (msgImages.length > 0) {
                        userBubbleInner += renderUserImagesHtml(
                            msgImages.map((img) => `data:image/jpeg;base64,${img}`)
                        );
                    }
                    if (m.content) {
                        userBubbleInner += `<div>${content}</div>`;
                    }

                    const html = `
                        <div class="message-row flex justify-start items-start gap-3 mb-8 ${isDiscarded ? 'is-discarded' : ''}">
                            ${getUserAvatarHtml()}
                            <div class="user-bubble p-4 rounded-2xl max-w-[85%]">
                                ${userBubbleInner}
                            </div>
                        </div>`;
                    chatBox.insertAdjacentHTML("beforeend", html);

                    if (isCurrentInSide && isSideMsg && !isDiscarded) {
                        chatBox.lastElementChild.classList.add("is-side-msg");
                        SideTracker.bubbles.push(chatBox.lastElementChild);
                    }
                } else {
                    const aiAvatarHtml = getAiAvatarHtml(m.prompt_id || currentPrompt);
                    const isMergeContext = typeof m.content === "string" && m.content.startsWith("[Context]");

                    let bubbleInnerHtml = content;
                    if (!isMergeContext) {
                        if (Array.isArray(m.search_sources) && m.search_sources.length > 0) {
                            bubbleInnerHtml = linkifyCitations(bubbleInnerHtml, m.search_sources);
                        }
                        if (Array.isArray(m.rag_sources) && m.rag_sources.length > 0) {
                            bubbleInnerHtml = linkifyRagCitations(bubbleInnerHtml, m.rag_sources);
                        }
                    }
                    let extraCardClass = "";

                    if (isMergeContext) {
                        extraCardClass = "merge-context-card";
                        // card split
                        const parts = m.content.split("\n\n");
                        const intro = parts[0].replace("[Context]", "").trim();
                        const summaryBody = parts.slice(1).join("\n\n").trim();

                        bubbleInnerHtml = `
                            <div class="flex items-center gap-1.5 text-xs font-mono font-medium text-purple-700 dark:text-[#CE5D97] mb-2 pb-1.5 border-b border-purple-200/70 dark:border-[#CE5D97]/30">
                                <span>${MERGE_ICON_HTML}</span>
                                <span>Merged Side Branch Context</span>
                            </div>
                            ${intro ? `<div class="text-xs text-purple-900/70 dark:text-[#CECDC3]/70 italic mb-2 leading-relaxed">${formatUserText(intro)}</div>` : ''}
                            <div class="markdown-body leading-relaxed">
                                ${safeMarkdownParse(summaryBody || m.content)}
                            </div>
                        `;
                    }

                    const hasMeta = !isMergeContext && (m.model || m.tokens > 0 || m.elapsed > 0);
                    let metaHtml = "";
                    if (hasMeta) {
                        const modelName = escapeHtml(String(m.model || "GGUF Model"));
                        const elapsed = Number(m.elapsed || 0);
                        const tokens = Number(m.tokens || 0);
                        const promptTokens = Number(m.prompt_tokens || 0);
                        const speed = (tokens / (elapsed || 1)).toFixed(1);
                        const tokenSummary = promptTokens > 0
                            ? `(in ${promptTokens} / out ${tokens} tokens / ${speed} t/s)`
                            : `(total ${tokens} tokens / speed ${speed} t/s)`;
                        metaHtml = `
                            <div id="meta-hist-${idx}" class="flex items-center gap-3 px-2 mt-1.5 text-xs text-gray-400 dark:text-gray-400 font-['JetBrains_Mono'] opacity-80">
                                <span class="bg-gray-100 dark:bg-white/5 px-1.5 py-0.5 rounded text-[11px]">${modelName}</span>
                                <span> took ${elapsed.toFixed(1)}s  ${tokenSummary}</span>
                            </div>`;
                    }

                    const wrapper = document.createElement("div");
                    wrapper.className = `message-row flex justify-start items-start gap-3 mb-8 ${isDiscarded ? 'is-discarded' : ''}`;
                    wrapper.innerHTML = `
                         ${aiAvatarHtml}
                         <div class="flex flex-col max-w-[90%] w-full items-start">
                            <div class="ai-bubble p-4 rounded-2xl markdown-body ${extraCardClass}">
                                ${bubbleInnerHtml}
                            </div>
                            ${metaHtml}
                        </div>`;

                    const aiBubbleEl = wrapper.querySelector(".ai-bubble");
                    if (aiBubbleEl) {
                        aiBubbleEl.dataset.raw = m.content;
                    }

                    if (!isMergeContext && Array.isArray(m.rag_sources) && m.rag_sources.length > 0) {
                        renderRagTruncationBanner(wrapper.querySelector(".flex-col"), m.rag_sources);
                    }

                    if (m.archives && m.archives.length > 0) {
                        const archiveEntry = document.createElement("div");
                        archiveEntry.className = "mt-2 px-2";
                        archiveEntry.innerHTML = `
                            <button class="archive-entry-btn flex items-center gap-1.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/40 px-2.5 py-1 rounded-lg border border-emerald-200/70 dark:border-emerald-500/25 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-all">
                                <span>📂</span> 
                                <span>View ${m.archives.length} merged branch(es) under this node</span>
                            </button>
                        `;
                        archiveEntry.querySelector("button").onclick = () => showArchiveModal(m.archives);
                        wrapper.querySelector(".flex-col").appendChild(archiveEntry);
                    }

                    if (m.abstract) {
                        const summaryBox = document.createElement("div");
                        summaryBox.className = "summary-box w-full mt-3 p-3.5 border-2 border-dashed border-amber-400/80 dark:border-amber-500/70 bg-amber-50/40 dark:bg-amber-950/20 rounded-xl text-xs text-gray-700 dark:text-gray-200 font-sans shadow-sm transition-all";
                        summaryBox.innerHTML = `
                            <div class="flex items-center justify-between mb-1.5">
                                <div class="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-mono font-medium">
                                    <span>${SUMMARY_HTML}</span> Conversation Summary
                                </div>
                            </div>
                            <div class="summary-content markdown-body text-xs opacity-90">${m.abstract}</div>
                        `;
                        wrapper.querySelector(".flex-col").appendChild(summaryBox);
                    }

                    lastAiWrapperCol = wrapper.querySelector(".flex-col");
                    chatBox.appendChild(wrapper);

                    if (isCurrentInSide && isSideMsg && !isDiscarded) {
                        wrapper.classList.add("is-side-msg");
                        SideTracker.bubbles.push(wrapper);
                    }
                }
            });

            if (lastAiWrapperCol) {
                const notebookBar = createNotebookBar({ compressed: isNodeCompressed });
                lastAiWrapperCol.appendChild(notebookBar);
            }

            chatBox.querySelectorAll(".ai-bubble pre code").forEach((el) => hljs.highlightElement(el));
            attachCodeCopyButtons(chatBox);
            chatBox.querySelectorAll(".ai-bubble, .user-bubble").forEach((el) => {
                twemoji.parse(el, { folder: "svg", ext: ".svg" });
            });
        } else {
            chatBox.innerHTML = `
                <div class="message-row flex justify-start items-start gap-3 mb-8">
                    ${getAiAvatarHtml(currentPrompt)}
                    <div class="ai-bubble p-4 rounded-2xl max-w-[85%] markdown-body">
                        Hello!
                    </div>
                </div>`;
        }
    } catch (e) {
        console.error("Failed to load chat history:", e);
    }
}

// ==================================== SEND MESSAGES ==============================================
let chatAbortController = null;

const chatBox = document.getElementById("chat-box");
const input = document.getElementById("user-input");
const loading = document.getElementById("ai-loading-template");
const sendBtn = document.getElementById("send-btn");
const openParserBtn = document.getElementById("open-parser-btn");


if (input) {
    input.addEventListener("input", () => {
        // Reset height to recalculate scrollHeight
        input.style.height = "auto";

        // Set maximum height (keep consistent with CSS)
        const maxHeight = 200;
        const currentScrollHeight = input.scrollHeight;

        if (currentScrollHeight > maxHeight) {
            // Reached upper limit, lock height and enable scrolling
            input.style.height = maxHeight + "px";
            input.style.overflowY = "auto";
        } else {
            // Below upper limit, adjust height dynamically and hide scrollbar
            input.style.height = currentScrollHeight + "px";
            input.style.overflowY = "hidden";
        }
    });
}

async function send() {
    clearSearchSources();
    clearRagSources();

    if (sendBtn.classList.contains("is-loading")) {
        if (chatAbortController) {
            chatAbortController.abort();
        }
        return;
    }

    const text = input.value.trim();
    // Do not send if both text and images are empty
    if (!text && currentImagesBase64.length === 0) return;

    sendBtn.classList.add("is-loading");
    // Change button UI to stop icon
    sendBtn.innerHTML = `<svg class="w-4 h-4 animate-pulse" fill="currentColor" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>`;

    if (openParserBtn) {
        openParserBtn.classList.add("opacity-40", "pointer-events-none", "cursor-not-allowed");
    }

    // Stash images and reset input
    const imagesToSend = [...currentImagesBase64];
    input.value = "";
    input.style.height = "auto";
    clearImage(); // Clear image previews

    // Build user UI bubble
    const safeUserText = formatUserText(text);
    let userBubbleHtml = `<div class="message-row flex justify-start items-start gap-3 mb-8">${getUserAvatarHtml()}<div class="user-bubble p-4 rounded-2xl max-w-[85%]">`;
    // Insert image node(s) if present
    if (imagesToSend.length > 0) {
        userBubbleHtml += renderUserImagesHtml(imagesToSend);
    }

    // Insert text content if present
    if (safeUserText) {
        userBubbleHtml += `<div>${safeUserText}</div>`;
    }

    userBubbleHtml += `</div></div>`;

    chatBox.insertAdjacentHTML("beforeend", userBubbleHtml);
    const userBubbleRow = chatBox.lastElementChild;
    SideTracker.track(userBubbleRow);

    // loading tips
    const loadingTextSpan = loading.querySelector("span");
    if (loadingTextSpan) {
        loadingTextSpan.innerText = isWebSearchActive() ? "Searching the web..." : "Thinking...";
    }
    loading.classList.remove("hidden");

    chatBox.scrollTop = chatBox.scrollHeight;

    // Scroll handling
    const lastMessageImgs = chatBox.querySelectorAll(".message-row:last-child img");

    if (lastMessageImgs.length > 0) {
        // Scroll as each image finishes loading
        lastMessageImgs.forEach((imgEl) => {
            imgEl.onload = () => {
                chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: "smooth" });
            };
        });
    } else {
        // Plain text: scroll immediately
        chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: "smooth" });
    }

    chatAbortController = new AbortController();

    try {
        const response = await fetch("/api/chat", {
            method: "POST",
            headers: getHeaders(),
            signal: chatAbortController.signal,
            body: JSON.stringify({
                message: (text || "\u200B"),
                enable_search: isWebSearchActive(),
                search_key: localStorage.getItem("custom_search_key") || "",
                custom_search_gateway_url: localStorage.getItem("custom_search_gateway_url") || "",
                // Strip "data:image/jpeg;base64," prefix and send base64 data array only
                images: imagesToSend.map((dataUrl) => dataUrl.split(",")[1]),
                custom_url: localStorage.getItem("custom_api_url") || "",
                custom_embedding_url: localStorage.getItem("custom_embedding_url") || "",
            }),
        });

        if (response.status === 401) {
            throw new Error("401_UNAUTHORIZED");
        }

        if (!response.ok) {
            const errorMsg = await extractErrorMessage(response);
            throw new Error(errorMsg);
        }

        await handleStreamResponse(response);
    } catch (err) {
        if (err.name === "AbortError") {
            console.log("User aborted the AI response");
        } else {
            loading.classList.add("hidden");
            let displayTitle = `${WARNING_ICON_HTML} System Error Encountered`;
            let displayMsg = formatUserText(
                err.message || "Connection error. Please check backend server.",
            );

            if (err.message === "401_UNAUTHORIZED") {
                displayTitle = "🔑 Authentication Failed";
                displayMsg =
                    "A valid API Key is required to continue. Please verify it in settings.";
            }

            const errorHtml = `
                <div class="flex justify-start mb-6 message-row">
                    <div class="p-4 rounded-2xl bg-[#FFFCF0] dark:bg-[#1C1B1A] border border-[#F2D6D3] dark:border-[#AF3029]/30 text-sm shadow-xs max-w-[90%] transition-colors">
                        <div class="font-bold mb-1.5 flex items-center gap-2 text-[#AF3029] dark:text-[#D14D41]">
                            ${displayTitle}
                        </div>
                        <div class="text-[#6F6E69] dark:text-[#B7B5AC] font-mono text-xs leading-relaxed">
                            ${displayMsg}
                        </div>
                    </div>
                </div>`;

            chatBox.insertAdjacentHTML("beforeend", errorHtml);
            chatBox.scrollTop = chatBox.scrollHeight;
            checkLlamaConnection();
        }
    } finally {
        loading.classList.add("hidden");

        const loadingTextSpan = loading.querySelector("span");
        if (loadingTextSpan) loadingTextSpan.innerText = "Thinking...";

        sendBtn.classList.remove("is-loading");
        sendBtn.innerHTML = SEND_ICON_HTML;
        chatAbortController = null;
        if (openParserBtn) {
            openParserBtn.classList.remove("opacity-40", "pointer-events-none", "cursor-not-allowed");
        }
        get_ctx_usage();
    }
}

// Core stream chunk handlers
const streamChunkHandlers = {
    sources: (json, ctx) => {
        setSearchSources(json.sources);
        const creditsCount = document.getElementById("credits-count");
        if (creditsCount && json.remaining_credits !== undefined) {
            creditsCount.innerText = json.remaining_credits;
        }
        const loadingTextSpan = loading.querySelector("span");
        if (loadingTextSpan) {
            loadingTextSpan.innerText = "Thinking...";
        }
    },
    prompt_tokens: (json, ctx) => {
        if (typeof json.prompt_tokens === "number" && json.prompt_tokens > 0) {
            ctx.promptTokens = json.prompt_tokens;
        }
    },
    rag_sources: (json, ctx) => {
        setRagSources(json.rag_sources);
    },
    model: (json, ctx) => {
        ctx.modelName = json.model.split("/").pop().split("\\").pop();
    },
    usage: (json, ctx) => {
        if (json.usage && json.usage.completion_tokens) {
            ctx.tokenCount = json.usage.completion_tokens;
            ctx.hasOfficialUsage = true;
        }
    },
    error: (json) => {
        const msg =
            json.error?.message ||
            (typeof json.error === "string" ? json.error : JSON.stringify(json.error));
        throw new Error(msg || "llama.cpp stream returned an error");
    },
    choices: (json, ctx) => {
        const choice = json.choices?.[0];
        if (choice?.finish_reason) {
            ctx.finishReason = choice.finish_reason;
        }

        const content = choice?.delta?.content || "";
        if (!content) return;

        if (!ctx.startTime) ctx.startTime = Date.now();
        if (!ctx.hasOfficialUsage) ctx.tokenCount++;

        ctx.fullText += content;

        // Push incoming characters into buffer queue
        ctx.charBuffer.push(...content.split(""));

        // On first chunk received: create AI bubble DOM
        if (ctx.isFirstChunk) {
            loading.classList.add("hidden");
            ctx.currentBubbleId = "ai-" + Date.now();
            const html = `
                <div class="message-row flex justify-start items-start gap-3 mb-8">
                    ${getAiAvatarHtml()}
                     <div class="flex flex-col max-w-[85%] items-start">
                        <div id="${ctx.currentBubbleId}" class="ai-bubble p-4 rounded-2xl markdown-body">
                        </div>
                        <div id="meta-${ctx.currentBubbleId}" class="flex items-center gap-3 px-2 mt-1.5 text-xs text-gray-400 dark:text-gray-400 font-['JetBrains_Mono'] opacity-80">
                            <span class="bg-gray-100 dark:bg-white/5 px-1.5 py-0.5 rounded text-[11px]">${ctx.modelName}</span>
                            <span id="speed-${ctx.currentBubbleId}">⏱️ Calculating...</span>
                        </div>
                    </div>
                </div>`;
            chatBox.insertAdjacentHTML("beforeend", html);
            ctx.aiBubbleDiv = document.getElementById(ctx.currentBubbleId);
            ctx.isFirstChunk = false;
            SideTracker.track(chatBox.lastElementChild);
            chatBox.scrollTop = chatBox.scrollHeight;

        }
    },
};

async function handleStreamResponse(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const ctx = {
        fullText: "",
        displayedText: "", // Rendered characters
        charBuffer: [], // Buffer queue
        isFirstChunk: true,
        aiBubbleDiv: null,
        tokenCount: 0,
        promptTokens: 0, // Estimated input tokens including silent prefix
        startTime: null,
        modelName: "GGUF Model",
        currentBubbleId: "",
        hasOfficialUsage: false,
        isRenderPending: false,
        finishReason: null,
        receivedDone: false,
    };

    // Check and auto-close unclosed Markdown code blocks (```)
    function fixUnclosedCodeBlocks(markdownText) {
        const matches = markdownText.match(/```/g);
        // If an odd count of ``` is matched, an open code block exists
        if (matches && matches.length % 2 !== 0) {
            return markdownText + "\n```"; // Temporarily append closing code block
        }
        return markdownText;
    }

    // Start smooth buffer rendering timer (consume queue at ~16ms with rAF)
    const bufferTimer = setInterval(() => {
        if (
            ctx.charBuffer.length > 0 &&
            ctx.aiBubbleDiv &&
            !ctx.isRenderPending
        ) {
            ctx.isRenderPending = true;

            requestAnimationFrame(() => {
                if (ctx.aiBubbleDiv) {
                    // Dynamic step: adjust consumption rate based on queue backlog
                    const step =
                        ctx.charBuffer.length > 30
                            ? 4
                            : ctx.charBuffer.length > 10
                                ? 2
                                : 1;
                    const chunk = ctx.charBuffer.splice(0, step).join("");
                    ctx.displayedText += chunk;

                    // Close any unclosed code blocks before parsing for marked compatibility
                    const streamMarkdown = fixUnclosedCodeBlocks(
                        ctx.displayedText,
                    );
                    renderStreamIncremental(ctx.aiBubbleDiv, streamMarkdown);

                    updateStreamingSpeed(
                        ctx.currentBubbleId,
                        ctx.startTime,
                        ctx.tokenCount,
                    );
                    scrollToBottomIfNear();
                }
                ctx.isRenderPending = false;
            });
        }
    }, 16);

    const processSSELine = (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data: ")) return;

        if (trimmed === "data: [DONE]") {
            ctx.receivedDone = true;
            return;
        }

        const json = JSON.parse(trimmed.substring(6));

        for (const key in streamChunkHandlers) {
            if (json[key] !== undefined) {
                streamChunkHandlers[key](json, ctx);
            }
        }
    };

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();

            for (const line of lines) {
                processSSELine(line);
            }
        }

        // Flush any remaining line without trailing newline
        if (buffer && buffer.trim()) {
            processSSELine(buffer);
        }

        // Flush remaining characters in buffer queue
        while (ctx.charBuffer.length > 0) {
            await new Promise((r) => setTimeout(r, 16));
        }

        if (ctx.isFirstChunk) {
            throw new Error("Stream ended with no output (context limit may be exceeded).");
        }
        if (ctx.finishReason === "length") {
            throw new Error("Context limit exceeded (n_ctx reached): generation was truncated.");
        }
        if (!ctx.receivedDone && !ctx.finishReason) {
            throw new Error("Stream interrupted unexpectedly before completion.");
        }
    } catch (streamError) {
        console.error("Error during stream reading:", streamError);
        throw streamError;
    } finally {
        clearInterval(bufferTimer); // Clear timer when consumed
        finalizeAiBubble(ctx);
        scrollToBottomIfNear();
    }
}

function updateStreamingSpeed(currentBubbleId, startTime, tokenCount) {
    if (!startTime) return;
    const elapsed = (Date.now() - startTime) / 1000;
    if (elapsed > 0) {
        const speed = (tokenCount / elapsed).toFixed(1);
        const speedSpan = document.getElementById(`speed-${currentBubbleId}`);
        if (speedSpan) {
            speedSpan.innerText = ` ${elapsed.toFixed(1)}s / ${speed} t/s`;
        }
    }
}

function finalizeAiBubble(ctx) {
    if (!ctx.aiBubbleDiv) return;

    // Final complete safe Markdown parsing for the last frame
    let renderedHtml = safeMarkdownParse(ctx.fullText);
    const sources = getSearchSources();
    if (sources && sources.length > 0) {
        renderedHtml = linkifyCitations(renderedHtml, sources);
    }
    const ragSources = getRagSources();
    if (ragSources && ragSources.length > 0) {
        renderedHtml = linkifyRagCitations(renderedHtml, ragSources);
    }
    ctx.aiBubbleDiv.innerHTML = renderedHtml;

    if (ragSources && ragSources.length > 0) {
        renderRagTruncationBanner(ctx.aiBubbleDiv.parentElement, ragSources);
    }

    ctx.aiBubbleDiv.dataset.raw = ctx.fullText;

    // Highlight code blocks and parse emojis
    ctx.aiBubbleDiv
        .querySelectorAll("pre code")
        .forEach((el) => hljs.highlightElement(el));
    twemoji.parse(ctx.aiBubbleDiv, { folder: "svg", ext: ".svg" });
    attachCodeCopyButtons(ctx.aiBubbleDiv);

    // Update speed and token usage statistics
    if (ctx.startTime && ctx.currentBubbleId) {
        const elapsed = (Date.now() - ctx.startTime) / 1000;
        const speed = (ctx.tokenCount / (elapsed || 1)).toFixed(1);
        const speedSpan = document.getElementById(
            `speed-${ctx.currentBubbleId}`,
        );
        if (speedSpan) {
            const tokenSummary = ctx.promptTokens > 0
                ? `(in ${ctx.promptTokens} / out ${ctx.tokenCount} tokens / ${speed} t/s)`
                : `(total ${ctx.tokenCount} tokens / speed ${speed} t/s)`;
            speedSpan.innerHTML = ` took ${elapsed.toFixed(1)}s  ${tokenSummary}`;
        }
    }

    document.querySelectorAll(".notebook-bar").forEach((bar) => bar.remove());

    // Append Notebook floating control bar at the bottom
    const notebookBar = createNotebookBar({ compressed: false });
    ctx.aiBubbleDiv.parentElement.appendChild(notebookBar);

}

// ==================== FORK SIDE CORE PIPELINE ====================
// Module-level pipeline to fork a side branch, supporting an optional pre-selected persona
async function doForkSide(withSummary, preferredPromptId = null) {
    try {
        const histRes = await fetch("/api/history", { headers: getHeaders() });
        const currentBranch = histRes.headers.get("X-Current-Branch") || "main";

        const isCurrentSide = currentBranch.toLowerCase().includes("side") || SideTracker.isSide();
        if (isCurrentSide && !withSummary) {
            console.warn("Already in a side branch. Isolated fork is prohibited, fallback to withSummary = true.");
            withSummary = true;
        }

        // 1. Check if a valid summary already exists on the latest active node
        const notebookBars = document.querySelectorAll("#chat-box .notebook-bar");
        const lastNotebookBar = notebookBars[notebookBars.length - 1];
        const summaryBox = lastNotebookBar?.parentElement?.querySelector(".summary-box");
        const hasValidSummaryBox = summaryBox && !summaryBox.querySelector(".text-rose-500");
        let existingSummary = hasValidSummaryBox
            ? (summaryBox.querySelector("textarea")?.value?.trim() ||
                summaryBox.querySelector(".summary-content")?.textContent?.trim())
            : "";

        let modalResult = null;

        // 2. If no summary exists, generate one and prompt user for review
        if (!existingSummary) {
            const loadingNotice = document.createElement("div");
            loadingNotice.className = "flex justify-center my-3";
            loadingNotice.innerHTML = `
                <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-mono text-amber-700 dark:text-amber-300 bg-amber-50/90 dark:bg-[#1C1B1A]/85 border border-amber-200/80 dark:border-amber-500/30 shadow-xs backdrop-blur-md">
                    <span class="animate-spin">${LOADING_HTML}</span>
                    <span>Generating summary before branching...</span>
                </div>
            `;

            chatBox.appendChild(loadingNotice);
            chatBox.scrollTop = chatBox.scrollHeight;

            let generatedAbstract = "";
            try {
                generatedAbstract = await generateSummary();
            } catch (absErr) {
                console.error("Failed to generate summary:", absErr);
                alert("Failed to generate summary; unable to fork side branch.");
                return;
            } finally {
                loadingNotice.remove();
            }

            modalResult = await showForkModal({
                initialSummary: generatedAbstract,
                needSummaryEdit: true,
                defaultPromptId: preferredPromptId // Pre-select target persona if specified
            });

            if (!modalResult) return;

            if (modalResult.finalSummary !== generatedAbstract) {
                await fetch("/api/edit-abstract", {
                    method: "POST",
                    headers: getHeaders(),
                    body: JSON.stringify({ abstract: modalResult.finalSummary }),
                });
            }
        } else {
            // If summary exists and target persona is already specified, bypass modal
            if (preferredPromptId) {
                modalResult = { finalPromptId: preferredPromptId };
            } else {
                modalResult = await showForkModal({
                    needSummaryEdit: false,
                    defaultPromptId: preferredPromptId
                });
                if (!modalResult) return;
            }
        }

        // 3. Archive main branch if forking off from the main line
        if (currentBranch === "main") {
            const archRes = await fetch("/api/archive-main", {
                method: "POST",
                headers: getHeaders(),
                body: JSON.stringify({ skip_if_empty: true }),
            });

            if (!archRes.ok) {
                const err = await archRes.json().catch(() => ({}));
                alert(err.error || "Failed to archive main branch; unable to fork side branch.");
                return;
            }
        }

        // 4. Execute side branch fork
        const res = await fetch("/api/fork-side", {
            method: "POST",
            headers: getHeaders(),
            body: JSON.stringify({ with_summary: withSummary }),
        });

        if (res.ok) {
            const finalPid = modalResult?.finalPromptId || preferredPromptId;
            if (finalPid) {
                await fetch("/api/switch-prompt", {
                    method: "POST",
                    headers: getHeaders(),
                    body: JSON.stringify({ id: finalPid }),
                });
            }

            updateBranchIndicator("side");

            if (typeof loadHistory === "function") {
                await loadHistory();
            }

            setTimeout(() => {
                const notice = document.createElement("div");
                notice.className =
                    "flex items-center justify-center gap-1.5 text-center my-3 text-xs text-emerald-600 dark:text-emerald-400 font-mono bg-emerald-50 dark:bg-emerald-950/40 py-1.5 px-3 rounded-lg border border-emerald-200 dark:border-emerald-800/50";
                notice.innerHTML = withSummary
                    ? `<span>${SIDE_BRANCH_HTML}</span> Switched to side branch (Inherited summary)`
                    : `<span>${SANDBOX_HTML}</span> Switched to isolated side branch (Clean context)`;

                chatBox.appendChild(notice);
                chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: "smooth" });
            }, 60);
        }
    } catch (e) {
        console.error("Fork Side failed:", e);
        alert("Failed to fork side branch, please try again.");
    }
}

/**
    * Unified fork/merge modal dialog (Flexoki Dark Theme):
    * - If needSummaryEdit is true, provides both summary review/editing and persona selection.
    * - If needSummaryEdit is false, provides persona selection only.
    */
async function showForkModal({
    initialSummary = "",
    needSummaryEdit = false,
    defaultPromptId = null,
    needPersonaSelect = true,
    title = "Fork to Side Branch",
    iconHtml = SIDE_BRANCH_HTML,
    iconColorClass = "text-emerald-600 dark:text-[#879A39]",
    confirmText = "Confirm & Fork",
    confirmBtnClass = "bg-[#66800B] hover:bg-[#526609] dark:bg-[#879A39] dark:text-[#100F0F] dark:hover:bg-[#97AC44]", } = {}) {

    let prompts = [];
    let activeId = defaultPromptId || "";
    let selectedPromptId = activeId;
    let currentPromptObj = null;

    if (needPersonaSelect) {
        const res = await fetch("/api/prompts", { headers: getHeaders() });
        const data = res.ok ? await res.json() : { prompts: [], active: "" };
        prompts = data.prompts || [];
        // Priority: explicitly specified default prompt -> backend active -> first available prompt
        activeId = defaultPromptId || data.active || (prompts[0]?.id || "");
        selectedPromptId = activeId;
        currentPromptObj = prompts.find(p => p.id === activeId) || prompts[0];
    }

    return new Promise((resolve) => {
        const modal = document.createElement("div");
        modal.className = "fixed inset-0 z-[75] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in";

        const summarySectionHtml = needSummaryEdit ? `
                    <div class="flex flex-col gap-1.5">
                        <label class="text-[11px] font-mono text-[#878580]">Review & Edit Summary:</label>
                        <textarea id="modal-fork-summary-text" class="w-full h-32 p-3 text-xs rounded-xl border border-gray-200 dark:border-[#282726] bg-gray-50/50 dark:bg-[#100F0F] focus:outline-none focus:ring-1 focus:ring-[#879A39] text-gray-800 dark:text-[#CECDC3] resize-none font-sans leading-relaxed"></textarea>
                    </div>
                ` : ``;

        const customOptionsHtml = prompts.map(p => {
            const pAvatar = getPromptAvatar(p.id);
            const pAvatarHtml = pAvatar
                ? `<img src="${pAvatar}" class="w-full h-full object-cover">`
                : `<span class="text-[10px]">✨</span>`;

            return `
                        <div class="custom-option px-3 py-2 text-xs rounded-lg cursor-pointer flex items-center justify-between transition-colors hover:bg-black/5 dark:hover:bg-[#282726] ${p.id === activeId ? 'text-[#879A39] font-medium bg-[#879A39]/10' : 'text-gray-700 dark:text-[#CECDC3]'}" data-value="${p.id}">
                            <div class="flex items-center gap-2">
                                <div class="w-5 h-5 rounded-full overflow-hidden shrink-0 flex items-center justify-center bg-gray-200 dark:bg-white/10">
                                    ${pAvatarHtml}
                                </div>
                                <span class="fork-prompt-name truncate">${p.name}</span>
                            </div>
                            <span class="check-icon text-[11px] ${p.id === activeId ? '' : 'hidden'}">✓</span>
                        </div>
                        `;
        }).join("");

        const personaSectionHtml = needPersonaSelect ? `
                    <div class="flex flex-col gap-1.5 relative">
                        <label class="text-[11px] font-mono text-gray-500 dark:text-[#878580]">Select Persona for Side Branch:</label>
                        
                        <button type="button" id="custom-select-trigger" class="w-full flex items-center justify-between bg-gray-50 dark:bg-[#100F0F] border border-gray-200 dark:border-[#282726] rounded-xl px-3 py-2 text-xs text-gray-800 dark:text-[#CECDC3] focus:outline-none focus:ring-1 focus:ring-[#879A39] cursor-pointer">
                            <div class="flex items-center gap-2">
                                <div id="modal-select-avatar-preview" class="w-5 h-5 rounded-full overflow-hidden shrink-0 flex items-center justify-center bg-gray-200 dark:bg-white/10">
                                    ${getPromptAvatar(selectedPromptId) ? `<img src="${getPromptAvatar(selectedPromptId)}" class="w-full h-full object-cover">` : `<span class="text-[10px]">✨</span>`}
                                </div>
                                <span id="custom-select-label">${currentPromptObj ? currentPromptObj.name : 'Select Persona'}</span>
                            </div>
                            <svg class="w-3.5 h-3.5 text-gray-400 transition-transform duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>
                            </svg>
                        </button>

                        <div id="custom-select-menu" class="hidden absolute top-full mt-1.5 left-0 w-full bg-white dark:bg-[#1C1B1A] border border-gray-200 dark:border-[#282726] rounded-xl shadow-xl p-1 z-30 flex flex-col gap-0.5 max-h-48 overflow-y-auto animate-fade-in">
                            ${customOptionsHtml}
                        </div>
                    </div>
                ` : ``;

        modal.innerHTML = `
                <div class="bg-white dark:bg-[#1C1B1A] w-full max-w-md p-6 rounded-2xl shadow-2xl mx-4 border border-gray-100 dark:border-[#282726] flex flex-col gap-4 transition-colors font-sans select-none">
                    <div class="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-[#CECDC3]">
                        <span class="${iconColorClass}">${iconHtml}</span>
                        <span>${title}</span>
                    </div>

                    ${summarySectionHtml}
                    ${personaSectionHtml}

                    <div class="flex justify-end gap-3 mt-2">
                        <button class="modal-cancel px-4 py-2 text-xs font-medium rounded-xl hover:bg-gray-100 dark:hover:bg-white/5 text-gray-600 dark:text-[#878580] transition-colors">
                            Cancel
                        </button>
                        <button class="modal-confirm px-4 py-2 text-xs font-medium text-[#FFFCF0] ${confirmBtnClass} active:scale-[0.98] rounded-xl transition-all shadow-xs font-medium">
                            ${confirmText}
                        </button>
                    </div>
                </div>
                `;

        document.body.appendChild(modal);

        const summaryTextarea = modal.querySelector("#modal-fork-summary-text");
        if (summaryTextarea) summaryTextarea.value = initialSummary;

        const triggerBtn = modal.querySelector("#custom-select-trigger");
        const menuEl = modal.querySelector("#custom-select-menu");
        const labelEl = modal.querySelector("#custom-select-label");
        const arrowEl = triggerBtn?.querySelector("svg");

        if (needPersonaSelect && triggerBtn && menuEl) {
            triggerBtn.onclick = (e) => {
                e.stopPropagation();
                const isHidden = menuEl.classList.toggle("hidden");
                if (arrowEl) arrowEl.style.transform = isHidden ? "" : "rotate(180deg)";
            };

            modal.querySelectorAll(".custom-option").forEach(opt => {
                opt.onclick = (e) => {
                    e.stopPropagation();
                    selectedPromptId = opt.dataset.value;

                    const nameEl = opt.querySelector(".fork-prompt-name");
                    if (nameEl && labelEl) {
                        labelEl.innerText = nameEl.innerText;
                    }

                    const modalAvatarEl = modal.querySelector("#modal-select-avatar-preview");
                    const newAv = getPromptAvatar(selectedPromptId);
                    if (modalAvatarEl) {
                        modalAvatarEl.innerHTML = newAv
                            ? `<img src="${newAv}" class="w-full h-full object-cover">`
                            : `<span class="text-[10px]">✨</span>`;
                    }

                    modal.querySelectorAll(".custom-option").forEach(item => {
                        item.classList.remove("text-[#879A39]", "font-medium", "bg-[#879A39]/10");
                        item.classList.add("text-gray-700", "dark:text-[#CECDC3]");
                        item.querySelector(".check-icon")?.classList.add("hidden");
                    });

                    opt.classList.add("text-[#879A39]", "font-medium", "bg-[#879A39]/10");
                    opt.classList.remove("text-gray-700", "dark:text-[#CECDC3]");
                    opt.querySelector(".check-icon")?.classList.remove("hidden");

                    menuEl.classList.add("hidden");
                    if (arrowEl) arrowEl.style.transform = "";
                };
            });

            modal.onclick = (e) => {
                if (!triggerBtn.contains(e.target) && !menuEl.contains(e.target)) {
                    menuEl.classList.add("hidden");
                    if (arrowEl) arrowEl.style.transform = "";
                }
            };
        }

        const cleanup = () => modal.remove();

        modal.querySelector(".modal-cancel").onclick = () => {
            cleanup();
            resolve(null);
        };

        modal.querySelector(".modal-confirm").onclick = () => {
            const finalSummary = summaryTextarea ? summaryTextarea.value.trim() : null;
            if (needSummaryEdit && !finalSummary) {
                alert("Summary cannot be empty.");
                return;
            }
            cleanup();
            resolve({ finalSummary, finalPromptId: selectedPromptId });
        };
    });
}

// ========================== create bar ==================================
async function generateSummary() {
    const customUrl = localStorage.getItem("custom_api_url") || "";
    const customKey = localStorage.getItem("custom_api_key") || "";

    const res = await fetch("/api/generate-abstract", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({
            custom_url: customUrl,
            custom_key: customKey,
        }),
    });

    if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || errData.message || "Failed to generate summary");
    }

    const data = await res.json();
    return (data.abstract || data.DialogAbstract || "").trim();
}

function setArchiveBtnCompressed(btn) {
    if (!btn) return;
    btn.disabled = true;
    btn.title = "Already saved. Send a new message to continue.";
    btn.className =
        "archive-btn flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-100/80 dark:bg-[#1C1B1A]/60 border border-gray-200/60 dark:border-[#282726]/60 text-gray-400 dark:text-[#6F6E69] cursor-not-allowed opacity-70 transition-all";
    btn.innerHTML = `<span>✓</span><span>Saved</span>`;
}

function createNotebookBar({ compressed = false } = {}) {
    const notebookBar = document.createElement("div");

    notebookBar.className =
        "notebook-bar relative flex items-center justify-start my-3 transition-opacity duration-200";

    notebookBar.innerHTML = `
        <div class="inline-flex items-center gap-1.5 text-xs font-['JetBrains_Mono'] whitespace-nowrap">

            <button class="switch-btn flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#1C1B1A] border border-gray-200/90 dark:border-[#282726] text-gray-700 dark:text-[#CECDC3] hover:text-rose-600 dark:hover:text-[#D14D41] hover:border-rose-300 dark:hover:border-[#D14D41]/30 hover:bg-rose-50/60 dark:hover:bg-[#AF3029]/10 shadow-xs active:scale-[0.98] transition-all">
                <span>${SWITCH_MAIN_HTML}</span>
                <span>Discard</span>
            </button>

            <div class="relative inline-block">
                <button class="fork-side-btn flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#1C1B1A] border border-gray-200/90 dark:border-[#282726] text-gray-700 dark:text-[#CECDC3] hover:text-emerald-600 dark:hover:text-[#879A39] hover:border-emerald-300 dark:hover:border-[#879A39]/30 hover:bg-emerald-50/60 dark:hover:bg-[#66800B]/10 shadow-xs active:scale-[0.98] transition-all">
                    <span>${SIDE_BRANCH_HTML}</span>
                    <span>Side Chat</span>
                </button>
                
                <div class="fork-options-popover hidden absolute bottom-full mb-2 left-0 w-52 bg-white dark:bg-[#1C1B1A] border border-gray-200 dark:border-[#282726] rounded-xl shadow-lg p-1.5 z-30 flex flex-col gap-1 text-[11px] animate-fade-in">
                    <button class="fork-with-summary text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-[#66800B]/10 text-gray-700 dark:text-[#CECDC3] flex items-center gap-2 transition-colors">
                        <span>${SUMMARY_HTML}</span>
                        <div>
                            <div class="font-medium">With Summary</div>
                        </div>
                    </button>
                    <button class="fork-clean text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-[#66800B]/10 text-gray-700 dark:text-[#CECDC3] flex items-center gap-2 transition-colors">
                        <span>${SANDBOX_HTML}</span>
                        <div>
                            <div class="font-medium">Isolated Sandbox</div>
                        </div>
                    </button>
                </div>
            </div>

            <button class="summary-btn flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#1C1B1A] border border-gray-200/90 dark:border-[#282726] text-gray-700 dark:text-[#CECDC3] hover:text-amber-600 dark:hover:text-[#D0A215] hover:border-amber-300 dark:hover:border-[#D0A215]/30 hover:bg-amber-50/60 dark:hover:bg-[#AD8301]/10 shadow-xs active:scale-[0.98] transition-all">
                <span>${SUMMARY_HTML}</span>
                <span>Summary</span>
            </button>

            <button class="merge-btn flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#1C1B1A] border border-gray-200/90 dark:border-[#282726] text-gray-700 dark:text-[#CECDC3] hover:text-purple-600 dark:hover:text-[#CE5D97] hover:border-purple-300 dark:hover:border-[#CE5D97]/30 hover:bg-purple-50/60 dark:hover:bg-[#8E4399]/10 shadow-xs active:scale-[0.98] transition-all">
                <span>${MERGE_ICON_HTML}</span>
                <span>Merge</span>
            </button>

            <button class="rollback-btn flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#1C1B1A] border border-gray-200/90 dark:border-[#282726] text-gray-700 dark:text-[#CECDC3] hover:text-amber-600 dark:hover:text-[#D0A215] hover:border-amber-300 dark:hover:border-[#D0A215]/30 hover:bg-amber-50/60 dark:hover:bg-[#AD8301]/10 shadow-xs active:scale-[0.98] transition-all" title="Rollback to previous summary checkpoint in current branch">
                <span>${ROLLBACK_ICON_HTML}</span>
                <span>Rollback</span>
            </button>

            <button class="archive-btn flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#1C1B1A] border border-gray-200/90 dark:border-[#282726] text-gray-700 dark:text-[#CECDC3] hover:text-blue-600 dark:hover:text-[#4385BE] hover:border-blue-300 dark:hover:border-[#4385BE]/30 hover:bg-blue-50/60 dark:hover:bg-[#205EA6]/10 shadow-xs active:scale-[0.98] transition-all">
                <span>${COMPRESS_ICON_HTML}</span>
                <span>Save</span>
            </button>
        </div>
    `;

    const isSide = SideTracker.isSide();

    // Hide Side Chat button inside side branch; keep Compress available in both main and side branches
    const forkSideWrapper = notebookBar.querySelector(".fork-side-btn")?.parentElement;
    if (isSide && forkSideWrapper) {
        forkSideWrapper.classList.remove("inline-block");
        forkSideWrapper.classList.add("hidden");
    }

    // Compress event (Main -> /api/archive-main, Side -> /api/fork-side)
    const archiveBtn = notebookBar.querySelector(".archive-btn");

    if (compressed) {
        setArchiveBtnCompressed(archiveBtn);
    }

    archiveBtn.addEventListener("click", async () => {
        if (archiveBtn.disabled) return;

        const inSideBranch = SideTracker.isSide();
        const originalContent = archiveBtn.innerHTML;

        try {
            archiveBtn.innerHTML = `<span class="text-blue-500 animate-spin">${LOADING_HTML}</span> Saving...`;
            archiveBtn.disabled = true;

            // Save summary if edited before compressing
            const summaryBox = notebookBar.parentElement?.querySelector(".summary-box");
            const textarea = summaryBox?.querySelector("textarea");
            if (textarea && textarea.value.trim()) {
                const saveRes = await fetch("/api/edit-abstract", {
                    method: "POST",
                    headers: getHeaders(),
                    body: JSON.stringify({ abstract: textarea.value.trim() }),
                });
                if (!saveRes.ok) {
                    throw new Error("Failed to save summary");
                }
            }

            const endpoint = inSideBranch ? "/api/fork-side" : "/api/archive-main";
            const fetchOptions = inSideBranch
                ? {
                    method: "POST",
                    headers: getHeaders(),
                    body: JSON.stringify({ with_summary: true }),
                }
                : {
                    method: "POST",
                    headers: getHeaders(),
                };

            let res = await fetch(endpoint, fetchOptions);

            // If no summary exists, prompt to generate summary first
            if (res.status === 412) {
                const errData = await res.json().catch(() => ({}));
                alert(errData.error || "Please click Summary to generate a summary before saving.");
                archiveBtn.innerHTML = originalContent;
                archiveBtn.disabled = false;
                return;
            }

            if (res.ok) {
                setArchiveBtnCompressed(archiveBtn);

                setTimeout(async () => {
                    await loadHistory();
                    get_ctx_usage();
                    requestAnimationFrame(() => {
                        chatBox.scrollTop = chatBox.scrollHeight;
                    });
                }, 50);
            } else {
                const err = await res.json().catch(() => ({}));
                alert(err.error || "Save failed");
                archiveBtn.innerHTML = originalContent;
                archiveBtn.disabled = false;
            }
        } catch (e) {
            console.error(e);
            alert(e.message);
            archiveBtn.innerHTML = originalContent;
            archiveBtn.disabled = false;
        }
    });

    const forkBtn = notebookBar.querySelector(".fork-side-btn");
    const popover = notebookBar.querySelector(".fork-options-popover");
    const forkCleanBtn = notebookBar.querySelector(".fork-clean");

    // Toggle options popover visibility
    forkBtn.addEventListener("click", (e) => {
        e.stopPropagation();

        const inSideBranch = SideTracker.isSide();
        if (forkCleanBtn) {
            if (inSideBranch) {
                forkCleanBtn.classList.add("hidden");
            } else {
                forkCleanBtn.classList.remove("hidden");
            }
        }

        popover.classList.toggle("hidden");
    });

    // Option: Fork with summary
    notebookBar.querySelector(".fork-with-summary").addEventListener("click", async (e) => {
        e.stopPropagation();
        popover.classList.add("hidden");
        await doForkSide(true);
    });

    // Option: Fork isolated sandbox
    notebookBar.querySelector(".fork-clean").addEventListener("click", async (e) => {
        e.stopPropagation();
        popover.classList.add("hidden");
        await doForkSide(false);
    });

    // Close popover when clicking anywhere else on the document
    document.addEventListener("click", () => {
        if (!popover.classList.contains("hidden")) {
            popover.classList.add("hidden");
        }
    }, { once: false });

    // Bind Summary event
    notebookBar
        .querySelector(".summary-btn")
        .addEventListener("click", async () => {
            const btn = notebookBar.querySelector(".summary-btn");

            // If summary box already exists, toggle visibility
            let summaryBox =
                notebookBar.parentElement?.querySelector(".summary-box");
            if (summaryBox) {
                const textarea = summaryBox.querySelector("textarea");
                const hasError = summaryBox.querySelector(".text-rose-500");

                // Check condition: error exists or text content is empty/default
                const isInvalid =
                    hasError ||
                    (textarea &&
                        (textarea.value === "No summary content available." ||
                            textarea.value.trim() === ""));

                if (isInvalid) {
                    // Remove invalid box and re-fetch
                    summaryBox.remove();
                } else {
                    // Toggle visibility if valid
                    summaryBox.classList.toggle("hidden");
                    return;
                }
            }

            // Create yellow dashed summary container
            summaryBox = document.createElement("div");
            summaryBox.dataset.currentChapter = "true";
            summaryBox.className =
                "summary-box w-full mt-3 p-3.5 border-2 border-dashed border-amber-400/80 dark:border-amber-500/70 bg-amber-50/40 dark:bg-amber-950/20 rounded-xl text-xs text-gray-700 dark:text-gray-200 font-sans shadow-sm transition-all";

            // Add action button header
            summaryBox.innerHTML = `
            <div class="flex items-center justify-between mb-1.5">
                <div class="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-mono font-medium">
                    <span>${SUMMARY_HTML}</span> Conversation Summary
                </div>
                <div class="flex items-center gap-2">
                    <button type="button" class="retry-summary-btn hidden flex items-center gap-1 text-[11px] font-mono text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-100/60 dark:hover:bg-amber-900/30 px-2 py-0.5 rounded-md transition-all active:scale-95 cursor-pointer" title="Regenerate Summary">
                        <span>${RETRY_ICON_HTML}</span>
                        <span>Retry</span>
                    </button>
                </div>
            </div>
            <div class="summary-content markdown-body text-xs opacity-90">processing...</div>
            `;

            if (notebookBar.parentElement) {
                // Insert summaryBox before notebookBar so the action bar stays at the bottom (consistent with loadHistory)
                notebookBar.parentElement.insertBefore(summaryBox, notebookBar);
            } else {
                notebookBar.appendChild(summaryBox);
            }

            scrollToBottomIfNear();

            // generate call
            const contentDiv = summaryBox.querySelector(".summary-content");

            try {
                btn.innerHTML = `<span class="text-amber-500 animate-spin">${LOADING_HTML}</span> waiting...`;

                const textResult = await generateSummary();

                // Remove stale summary boxes from earlier turns in the same active chapter
                document
                    .querySelectorAll('#chat-box .summary-box[data-current-chapter="true"]')
                    .forEach((oldBox) => {
                        if (oldBox !== summaryBox) {
                            oldBox.remove();
                        }
                    });

                // Create textarea
                const textarea = document.createElement("textarea");
                textarea.className =
                    "w-full bg-transparent border-none focus:outline-none text-xs text-gray-700 dark:text-gray-200 resize-none leading-relaxed font-sans mt-1 p-1 rounded hover:bg-black/5 dark:hover:bg-white/5 transition-colors";
                if (!textResult) {
                    textarea.value = "";
                    textarea.placeholder =
                        "No summary content available. Click Summary to regenerate...";
                } else {
                    textarea.value = textResult;
                }

                const adjustHeight = (el) => {
                    el.style.height = "auto";
                    el.style.height = el.scrollHeight + "px";
                };

                textarea.addEventListener("input", () => {
                    adjustHeight(textarea);
                });

                contentDiv.innerHTML = "";
                contentDiv.appendChild(textarea);

                // Bind Retry summary event
                const retryBtn = summaryBox.querySelector(".retry-summary-btn");
                if (retryBtn) {
                    retryBtn.classList.remove("hidden");
                    retryBtn.addEventListener("click", async () => {
                        if (retryBtn.disabled) return;
                        const originalHtml = retryBtn.innerHTML;

                        try {
                            retryBtn.disabled = true;
                            retryBtn.innerHTML = `<span class="animate-spin">${LOADING_HTML}</span><span>Retrying...</span>`;

                            const newText = await generateSummary();

                            textarea.value = newText;
                            adjustHeight(textarea);
                            chatBox.scrollTop = chatBox.scrollHeight;
                        } catch (err) {
                            console.error("Retry summary failed:", err);
                            alert("Failed to retry summary: " + err.message);
                        } finally {
                            retryBtn.disabled = false;
                            retryBtn.innerHTML = originalHtml;
                        }
                    });
                }

                setTimeout(() => {
                    adjustHeight(textarea);
                    chatBox.scrollTop = chatBox.scrollHeight;
                }, 50);

                btn.innerHTML = `<span class="text-amber-500 font-bold">✓</span> Summary`;
            } catch (e) {
                console.error("Summary failed:", e);
                contentDiv.innerHTML = `<span class="text-rose-500">Error generating summary: ${e.message}</span>`;
                btn.innerHTML = `<span class="text-amber-500 font-bold">${SUMMARY_HTML}</span> Summary`;
            }
        });

    // Bind Merge event
    const mergeBtn = notebookBar.querySelector(".merge-btn");
    if (!isSide && mergeBtn) {
        mergeBtn.classList.add("hidden");
    }
    mergeBtn.addEventListener("click", async () => {
        await handleMergeAction(mergeBtn);
    });

    // switch-side-to-main event
    const switchBtn = notebookBar.querySelector(".switch-btn");
    if (!isSide && switchBtn) {
        switchBtn.classList.add("hidden");
    }
    switchBtn.addEventListener("click", async () => {
        if (!await showConfirm("Are you sure you want to discard the current side branch?")) return;

        try {
            switchBtn.innerHTML = `<span class="text-rose-500 animate-spin">${LOADING_HTML}</span> Discarding...`;

            const res = await fetch("/api/switch-side-to-main", {
                method: "POST",
                headers: getHeaders(),
            });

            if (res.ok) {
                updateBranchIndicator("main");
                SideTracker.discard();
                await loadHistory();

                switchBtn.innerHTML = `<span class="text-rose-500 font-bold">✓</span> Discarded`;
                switchBtn.disabled = true;

                setTimeout(() => {
                    chatBox.scrollTop = chatBox.scrollHeight;
                }, 50);
            } else {
                throw new Error("Failed to discard branch");
            }
        } catch (e) {
            alert(e.message);
            switchBtn.innerHTML = `<span class="text-rose-500 font-bold">×</span> Discard`;
        }
    });

    // Bind Rollback Previous Summary event
    const rollbackBtn = notebookBar.querySelector(".rollback-btn");
    if (rollbackBtn) {
        rollbackBtn.addEventListener("click", async () => {
            const confirmed = await showConfirm(
                "Are you sure you want to rollback to the previous checkpoint in this branch? The current chapter will be discarded."
            );
            if (!confirmed) return;

            // Abort any ongoing stream generation to avoid stale response race conditions
            if (chatAbortController) {
                chatAbortController.abort();
                chatAbortController = null;
            }
            loading.classList.add("hidden");
            sendBtn.classList.remove("is-loading");
            sendBtn.innerHTML = SEND_ICON_HTML;

            const originalContent = rollbackBtn.innerHTML;

            try {
                rollbackBtn.innerHTML = `<span class="animate-spin">${LOADING_HTML}</span> Rolling back...`;
                rollbackBtn.disabled = true;

                const customUrl = localStorage.getItem("custom_api_url") || "";
                const res = await fetch("/api/rollback-summary", {
                    method: "POST",
                    headers: getHeaders(),
                    body: JSON.stringify({ custom_url: customUrl }),
                });

                if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    throw new Error(errData.error || "Failed to rollback to previous checkpoint");
                }

                // Reload conversation history to re-render pruned tree
                await loadHistory();
                get_ctx_usage();

                // Smooth scroll to the end of the restored chapter
                setTimeout(() => {
                    chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: "smooth" });
                }, 50);
            } catch (err) {
                console.error("Rollback failed:", err);
                alert(err.message);
                rollbackBtn.innerHTML = originalContent;
                rollbackBtn.disabled = false;
            }
        });
    }

    return notebookBar;
}

async function handleMergeAction(btn) {
    const originalContent = btn.innerHTML;

    try {
        btn.innerHTML = `<span class="text-purple-500 animate-spin">${LOADING_HTML}</span> Merging...`;
        btn.disabled = true;

        // Attempt merge
        let res = await fetch("/api/merge", {
            method: "POST",
            headers: getHeaders(),
        });

        // If 412 (Precondition Failed), summary is missing; generate summary and interrupt for user review
        if (res.status === 412) {
            btn.innerHTML = `<span class="text-amber-500 animate-pulse">${SUMMARY_HTML}</span> Summarizing...`;

            const generatedAbstract = await generateSummary().catch(() => {
                throw new Error("Automatic summary generation failed. Please click Summary manually.");
            });

            const modalResult = await showForkModal({
                initialSummary: generatedAbstract,
                needSummaryEdit: true,
                needPersonaSelect: false,
                title: "Confirm Summary Before Merge",
                iconHtml: MERGE_ICON_HTML,
                iconColorClass: "text-purple-600 dark:text-[#CE5D97]",
                confirmText: "Confirm & Merge",
                confirmBtnClass: "bg-purple-600 hover:bg-purple-700 dark:bg-[#8E4399] dark:hover:bg-[#A04EAD]",
            });

            if (!modalResult) {
                btn.innerHTML = originalContent;
                btn.disabled = false;
                await loadHistory();
                setTimeout(() => {
                    chatBox.scrollTop = chatBox.scrollHeight;
                }, 50);
                return;
            }

            if (modalResult.finalSummary !== generatedAbstract) {
                const editRes = await fetch("/api/edit-abstract", {
                    method: "POST",
                    headers: getHeaders(),
                    body: JSON.stringify({ abstract: modalResult.finalSummary }),
                });
                if (!editRes.ok) {
                    throw new Error("Failed to save edited summary.");
                }
            }

            btn.innerHTML = `<span class="text-purple-500 animate-spin">${LOADING_HTML}</span> Merging...`;

            res = await fetch("/api/merge", {
                method: "POST",
                headers: getHeaders(),
            });
        }

        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.error || "Merge failed");
        }

        // Merge succeeded, refresh view
        btn.innerHTML = `<span class="text-purple-500">✓</span> Done`;
        updateBranchIndicator("main");
        SideTracker.commit();

        // Small delay to allow user to see "Done" before reload
        setTimeout(() => {
            loadHistory(); // Reload history (currentChain is now positioned at main line end)
            setTimeout(() => {
                chatBox.scrollTop = chatBox.scrollHeight;
            }, 100);
        }, 500);
    } catch (e) {
        console.error("Merge failed:", e);
        alert("Merge failed: " + e.message);
        btn.innerHTML = originalContent;
        btn.disabled = false;
    }
}

async function extractErrorMessage(response) {
    let errorText = `Request failed with status: ${response.status}`;
    try {
        const errJson = await response.json();
        if (errJson.error) return `${errorText} (${errJson.error})`;
        if (errJson.message) return `${errorText} (${errJson.message})`;
    } catch (_) {
        try {
            const text = await response.text();
            if (text) return `${errorText} - ${text}`;
        } catch (_) { }
    }
    return errorText;
}


/**
 * Display archived branch content modal
 * @param {Array} archives - Backend payload format: [[Msg1, Msg2], [MsgA, MsgB]]
 */
function showArchiveModal(archives) {
    const modal = document.getElementById("archive-modal");
    const contentContainer = document.getElementById("archive-content");

    if (!modal || !contentContainer) return;

    // Clear previous content
    contentContainer.innerHTML = "";

    // Iterate through each branch
    archives.forEach((branch, index) => {
        // Divider
        const divider = document.createElement("div");
        divider.className = "relative py-6 flex items-center justify-center";
        divider.innerHTML = `
            <div class="absolute inset-0 flex items-center"><div class="w-full border-t border-gray-200 dark:border-gray-800"></div></div>
            <span class="relative px-3 bg-gray-50 dark:bg-[#131415] text-[11px] text-emerald-600 dark:text-emerald-400 font-mono tracking-wider uppercase font-semibold">Archived Branch #${index + 1}</span>
        `;
        contentContainer.appendChild(divider);

        // Render each message in the branch
        branch.forEach((msg) => {
            const isUser = msg.role === "user";
            const isDiscarded = Boolean(msg.discarded);
            const msgDiv = document.createElement("div");

            // Preserve side-branch class and branch group so archive minimap keeps the green highlight
            msgDiv.className = `message-row flex ${isUser ? "justify-end" : "justify-start"} mb-4 ${isDiscarded ? "is-discarded" : "is-side-msg"}`;
            msgDiv.dataset.branchGroup = String(index);

            const bubbleClasses = isUser
                ? "user-bubble bg-[#205EA6] text-[#FFFCF0] border-transparent"
                : "ai-bubble bg-white dark:bg-[#1C1B1A] text-gray-800 dark:text-[#CECDC3] border-gray-200/80 dark:border-[#282726] markdown-body";

            let bubbleInnerHtml = "";
            if (isUser) {
                const archImages = getMsgImages(msg);
                if (archImages.length > 0) {
                    bubbleInnerHtml += renderUserImagesHtml(
                        archImages.map((img) => `data:image/jpeg;base64,${img}`)
                    );
                }
                if (msg.content) {
                    bubbleInnerHtml += `<div>${formatUserText(msg.content)}</div>`;
                }
            } else {
                bubbleInnerHtml = safeMarkdownParse(msg.content || "");
            }

            msgDiv.innerHTML = `
                <div class="p-3.5 rounded-2xl max-w-[85%] text-[15px] leading-relaxed shadow-xs border ${bubbleClasses}">
                    ${bubbleInnerHtml}
                </div>
            `;
            contentContainer.appendChild(msgDiv);
        });
    });

    contentContainer.querySelectorAll("pre code").forEach((el) => hljs.highlightElement(el));
    attachCodeCopyButtons(contentContainer);
    twemoji.parse(contentContainer, { folder: "svg", ext: ".svg" });

    // Show modal and disable background page scrolling
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    contentContainer.scrollTop = 0;

    // Render archive minimap after modal becomes visible and layout is computed
    requestAnimationFrame(() => {
        archiveMinimap?.renderMinimap();
    });

    // Handle modal close
    const closeBtn = document.getElementById("close-archive");
    const closeModal = () => {
        modal.classList.add("hidden");
        document.body.style.overflow = "";
    };
    closeBtn.onclick = closeModal;
    modal.onclick = (e) => {
        if (e.target === modal) closeModal();
    };
}

document.getElementById("send-btn").addEventListener("click", send);
// ============================= BUTTONS ============================================

// Image handling DOM elements
const MAX_IMAGES = 3;
const imageInput = document.getElementById("image-input");
const imagePreviewWrapper = document.getElementById("image-preview-wrapper");

let currentImagesBase64 = []; // Store up to 3 image data URLs to be sent

// Extract images from a message object (supports new images[] and legacy single image field)
function getMsgImages(msg) {
    if (Array.isArray(msg.images) && msg.images.length > 0) return msg.images;
    if (msg.image) return [msg.image];
    return [];
}

// Render image gallery HTML inside a user message bubble
function renderUserImagesHtml(dataUrls) {
    if (!dataUrls || dataUrls.length === 0) return "";
    if (dataUrls.length === 1) {
        return `<img src="${dataUrls[0]}" class="max-w-64 max-h-48 w-auto h-auto object-cover rounded-lg mb-2 shadow-xs border border-black/5 dark:border-white/5 cursor-pointer hover:opacity-90 active:scale-[0.98] transition-all">`;
    }
    const items = dataUrls
        .map(
            (src) =>
                `<img src="${src}" class="w-36 h-36 object-cover rounded-lg shadow-xs border border-black/5 dark:border-white/5 cursor-pointer hover:opacity-90 active:scale-[0.98] transition-all">`
        )
        .join("");
    return `<div class="flex flex-wrap gap-2 mb-2">${items}</div>`;
}

// Re-render thumbnail previews below the input box
function renderImagePreviews() {
    if (!imagePreviewWrapper) return;
    imagePreviewWrapper.innerHTML = "";

    if (currentImagesBase64.length === 0) {
        imagePreviewWrapper.classList.add("hidden");
        return;
    }

    currentImagesBase64.forEach((dataUrl, idx) => {
        const card = document.createElement("div");
        card.className = "relative group w-20 h-20 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden";
        card.innerHTML = `
            <img src="${dataUrl}" class="w-full h-full object-cover">
            <button type="button" data-remove-idx="${idx}"
                class="remove-image-item absolute top-1 right-1 bg-black/50 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                title="Remove image">
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3"
                        d="M6 18L18 6M6 6l12 12"></path>
                </svg>
            </button>
        `;
        card.querySelector(".remove-image-item").addEventListener("click", () => {
            currentImagesBase64.splice(idx, 1);
            renderImagePreviews();
        });
        imagePreviewWrapper.appendChild(card);
    });

    imagePreviewWrapper.classList.remove("hidden");
}

// Process and resize image
async function processImage(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (e) => {
            const img = new Image();
            img.src = e.target.result;
            img.onload = () => {
                const canvas = document.createElement("canvas");
                const ctx = canvas.getContext("2d");

                let width = img.width;
                let height = img.height;
                const maxSide = 2048; // Target max dimension

                // Compute aspect-ratio preserved dimensions
                if (width > height) {
                    if (width > maxSide) {
                        height = Math.round(height * (maxSide / width));
                        width = maxSide;
                    }
                } else {
                    if (height > maxSide) {
                        width = Math.round(width * (maxSide / height));
                        height = maxSide;
                    }
                }

                canvas.width = width;
                canvas.height = height;

                // Draw scaled image on canvas
                ctx.drawImage(img, 0, 0, width, height);

                // Export as JPEG
                const dataUrl = canvas.toDataURL("image/jpeg", 1.0);
                resolve(dataUrl);
            };
            img.onerror = reject;
        };
        reader.onerror = reject;
    });
}

// Listen for file selection (supports multi-select and incremental append up to MAX_IMAGES)
imageInput.addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = MAX_IMAGES - currentImagesBase64.length;
    if (remainingSlots <= 0) {
        alert(`You can attach up to ${MAX_IMAGES} images per message.`);
        imageInput.value = "";
        return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
        alert(`You can attach up to ${MAX_IMAGES} images per message. Extra image(s) were ignored.`);
    }

    try {
        for (const file of filesToProcess) {
            const resizedBase64 = await processImage(file);
            currentImagesBase64.push(resizedBase64);
        }
        renderImagePreviews();
        console.log(`Attached ${currentImagesBase64.length}/${MAX_IMAGES} image(s)`);
    } catch (err) {
        console.error("Failed to process image:", err);
        alert("Failed to process image");
    } finally {
        imageInput.value = ""; // Allow re-selecting the same file later
    }
});

function clearImage() {
    currentImagesBase64 = [];
    renderImagePreviews();
    imageInput.value = "";
}

// Download/Export chat (supports inline side-branch detours, discarded branches & merged archives)
async function downloadChat() {
    try {
        const res = await fetch("/api/history", { headers: getHeaders() });
        const currentBranch = res.headers.get("X-Current-Branch") || "main";
        const data = await res.json();

        if (!data || data.length === 0) {
            alert("No chat history available to export");
            return;
        }

        const now = new Date();
        const dateStr = now.toISOString().slice(0, 10);
        let content = `==================== Chat History (${dateStr}) ====================\n\n`;

        const isSideBranch = (branchName) => {
            if (!branchName) return false;
            return branchName.toLowerCase().startsWith("side");
        };

        const formatMessage = (m, defaultBranch) => {
            const branch = m.branch || defaultBranch;
            let branchLabel = isSideBranch(branch) ? "Side Branch" : "Main Branch";
            if (m.discarded) {
                branchLabel += " (Discarded)";
            }

            const modelSuffix = m.model ? ` / ${m.model}` : "";
            const roleLabel = m.role === "user"
                ? `[User [${branchLabel}]]`
                : `[AI [${branchLabel}]${modelSuffix}]`;

            let text = `${roleLabel}\n${(m.content || "").trim()}\n\n`;

            if (m.abstract && m.abstract.trim() !== "") {
                const summaryLabel = m.discarded ? "[Summary (Discarded)]" : "[Summary]";
                text += `${summaryLabel}\n${m.abstract.trim()}\n\n`;
            }
            return text;
        };

        let inDiscardedBlock = false;
        let discardedBlockCount = 0;
        let discardedBlockTitle = "Discarded Side Branch";

        data.forEach((m, index) => {
            const isDiscarded = Boolean(m.discarded);

            if (isDiscarded && !inDiscardedBlock) {
                discardedBlockCount++;
                discardedBlockTitle = isSideBranch(m.branch || currentBranch)
                    ? "Discarded Side Branch"
                    : "Discarded Branch";
                content += `>>> [${discardedBlockTitle} #${discardedBlockCount}] <<<\n\n`;
                inDiscardedBlock = true;
            } else if (!isDiscarded && inDiscardedBlock) {
                content += `>>> [End of ${discardedBlockTitle} #${discardedBlockCount}] <<<\n\n`;
                inDiscardedBlock = false;
            }

            content += formatMessage(m, currentBranch);

            if (m.archives && Array.isArray(m.archives) && m.archives.length > 0) {
                m.archives.forEach((branchMsgs, bIdx) => {
                    content += `>>> [Archived Merged Side Branch #${bIdx + 1} Under Message #${index + 1}] <<<\n\n`;
                    branchMsgs.forEach((archivedMsg) => {
                        const modelSuffix = archivedMsg.model ? ` / ${archivedMsg.model}` : "";
                        const role = archivedMsg.role === "user"
                            ? "[User [Side Branch (Merged)]]"
                            : `[AI [Side Branch (Merged)]${modelSuffix}]`;
                        content += `${role}\n${(archivedMsg.content || "").trim()}\n\n`;
                    });
                    content += `>>> [End of Merged Side Branch #${bIdx + 1}] <<<\n\n`;
                });
            }

            content += "--------------------------------------------------\n\n";
        });

        if (inDiscardedBlock) {
            content += `>>> [End of ${discardedBlockTitle} #${discardedBlockCount}] <<<\n\n`;
        }

        const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `chat-${dateStr}.txt`;

        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        URL.revokeObjectURL(url);
    } catch (e) {
        console.error("Failed to export chat history:", e);
        alert("Export failed, please try again.");
    }
}

async function newChat() {
    if (await showConfirm("Clear all conversations?")) {
        // Abort in-flight request if currently generating
        if (chatAbortController) {
            chatAbortController.abort();
            chatAbortController = null;
        }

        // Reset button and loading states
        loading.classList.add("hidden");
        sendBtn.classList.remove("is-loading");
        sendBtn.innerHTML = SEND_ICON_HTML;

        try {
            const customUrl = localStorage.getItem("custom_api_url") || "";
            await fetch(`/api/new-chat?custom_url=${encodeURIComponent(customUrl)}`, { headers: getHeaders() });
            updateBranchIndicator("main");
            chatBox.innerHTML = `
                <div class="message-row flex justify-start items-start gap-3 mb-8">
                    ${getAiAvatarHtml()}
                    <div class="ai-bubble p-4 rounded-2xl max-w-[85%] markdown-body">
                        Hello!
                    </div>
                </div>`;
            get_ctx_usage(); // Reset context calculation
        } catch (e) {
            console.error("Failed to clear conversation:", e);
        }
    }
}

function toggleDarkMode() {
    document.documentElement.classList.toggle("dark-mode-active");
    const isDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("theme", isDark ? "dark" : "light");
    updateModeIcon(isDark);
}

function updateModeIcon(isDark) {
    document.getElementById("mode-icon").innerHTML = isDark
        ? `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707M12 8a4 4 0 100 8 4 4 0 000-8z"></path>`
        : `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"></path>`;
}

document.getElementById("download-btn").addEventListener("click", downloadChat);
document.getElementById("theme-btn").addEventListener("click", toggleDarkMode);
document.getElementById("new-chat-btn").addEventListener("click", newChat);


// ========================= SETTINGS PAGE =========================================
const modal = document.getElementById("settings-modal");
const customUrlInput = document.getElementById("custom-url");
const customEmbeddingUrlInput = document.getElementById("custom-embedding-url");
const customKeyInput = document.getElementById("custom-key");

const userAvatarInput = document.getElementById("upload-user-avatar");
const userPreview = document.getElementById("setting-user-preview");
const resetUserBtn = document.getElementById("reset-user-avatar");

let tempUserAvatar = null;

function normalizeApiEndpoint(rawUrl, leafPath) {
    let url = (rawUrl || "").trim();
    if (!url) return "";

    if (url.startsWith(":")) {
        url = "http://127.0.0.1" + url;
    } else if (!/^https?:\/\//i.test(url)) {
        url = "http://" + url;
    }

    url = url.replace(/\/+$/, "");

    if (url.toLowerCase().endsWith(leafPath.toLowerCase())) {
        return url;
    }
    if (url.toLowerCase().endsWith("/v1")) {
        return `${url}${leafPath}`;
    }
    return `${url}/v1${leafPath}`;
}


function refreshAvatarPreviews() {
    const curUser = tempUserAvatar !== null ? tempUserAvatar : (localStorage.getItem("custom_user_avatar") || "");
    const defaultUserSvg = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' fill='%23666' viewBox='0 0 24 24'><path d='M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'/></svg>";
    userPreview.src = curUser || defaultUserSvg;
}

document.getElementById("settings-btn").addEventListener("click", () => {
    loadSearchSettings();

    customUrlInput.value = (localStorage.getItem("custom_api_url") || "").replace(/\/v1\/chat\/completions$/i, "");
    if (customEmbeddingUrlInput) {
        customEmbeddingUrlInput.value = (localStorage.getItem("custom_embedding_url") || "").replace(/\/v1\/embeddings$/i, "");
    }
    customKeyInput.value = localStorage.getItem("custom_api_key") || "";

    tempUserAvatar = null;
    refreshAvatarPreviews();

    // Reset temporary wallpaper state and sync slider
    tempWallpaperData = null;

    modal.classList.remove("hidden");
});

userAvatarInput.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (file) {
        tempUserAvatar = await compressAvatar(file);
        refreshAvatarPreviews();
    }
});

resetUserBtn.onclick = () => {
    tempUserAvatar = "";
    refreshAvatarPreviews();
};

document.getElementById("save-settings").addEventListener("click", () => {
    saveSearchSettings();

    localStorage.setItem(
        "custom_api_url",
        normalizeApiEndpoint(customUrlInput.value, "/chat/completions")
    );
    if (customEmbeddingUrlInput) {
        localStorage.setItem(
            "custom_embedding_url",
            normalizeApiEndpoint(customEmbeddingUrlInput.value, "/embeddings")
        );
    }

    localStorage.setItem("custom_api_key", customKeyInput.value.trim());

    if (tempUserAvatar !== null) {
        if (tempUserAvatar === "") localStorage.removeItem("custom_user_avatar");
        else localStorage.setItem("custom_user_avatar", tempUserAvatar);
    }

    document.querySelectorAll(".user-avatar-node").forEach(el => {
        el.outerHTML = getUserAvatarHtml();
    });

    // Persist wallpaper data and scrim level
    if (tempWallpaperData !== null) {
        if (tempWallpaperData === "") {
            localStorage.removeItem("custom_wallpaper");
        } else {
            localStorage.setItem("custom_wallpaper", tempWallpaperData);
        }
    }

    modal.classList.add("hidden");
});

document.getElementById("close-settings").addEventListener("click", () => {
    // Revert to saved wallpaper if cancelled without saving
    const savedWallpaper = localStorage.getItem("custom_wallpaper") || "";
    applyWallpaper(savedWallpaper);
    tempWallpaperData = null;

    modal.classList.add("hidden");
});

// ==================== WALLPAPER ====================
const wallpaperContainer = document.getElementById("wallpaper-container");
const wallpaperImgEl = document.getElementById("wallpaper-img");
const wallpaperOverlayEl = document.getElementById("wallpaper-overlay");

const wallpaperInput = document.getElementById("upload-wallpaper-input");
const clearWallpaperBtn = document.getElementById("clear-wallpaper-btn");

let tempWallpaperData = null; // Stash new wallpaper data during settings modal session

/**
 * Compress uploaded image via Canvas to max 1920x1080 (JPEG ~250KB)
 * to prevent exceeding localStorage quota limit
 */
async function compressWallpaper(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (e) => {
            const img = new Image();
            img.src = e.target.result;
            img.onload = () => {
                const canvas = document.createElement("canvas");
                const maxW = 1920;
                const maxH = 1080;
                let width = img.width;
                let height = img.height;

                // Scale down while maintaining aspect ratio
                if (width > maxW || height > maxH) {
                    const ratio = Math.min(maxW / width, maxH / height);
                    width = Math.round(width * ratio);
                    height = Math.round(height * ratio);
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0, width, height);

                // Export as compressed JPEG
                resolve(canvas.toDataURL("image/jpeg", 0.8));
            };
            img.onerror = () => reject(new Error("Image decode failed"));
        };
        reader.onerror = () => reject(new Error("File read failed"));
    });
}

/**
 * Apply wallpaper image directly to DOM with clean zero-scrim
 */
function applyWallpaper(bgSource) {
    if (!wallpaperContainer || !wallpaperImgEl) return;

    if (!bgSource) {
        document.body.classList.remove("has-wallpaper");
        document.documentElement.classList.remove("has-wallpaper");
        wallpaperContainer.classList.add("hidden");
        wallpaperImgEl.style.backgroundImage = "";
        return;
    }

    wallpaperImgEl.style.backgroundImage = `url("${bgSource}")`;
    if (wallpaperOverlayEl) {
        wallpaperOverlayEl.style.opacity = "0"; // Permanently lock overlay to zero dim
    }
    wallpaperContainer.classList.remove("hidden");

    document.body.classList.add("has-wallpaper");
    document.documentElement.classList.add("has-wallpaper");
}

/**
 * Initialize wallpaper state and event listeners
 */
function initWallpaper() {
    const savedWallpaper = localStorage.getItem("custom_wallpaper") || "";
    applyWallpaper(savedWallpaper);

    // Handle local image file selection
    wallpaperInput?.addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            tempWallpaperData = await compressWallpaper(file);
            applyWallpaper(tempWallpaperData);
        } catch (err) {
            console.error("Failed to process wallpaper:", err);
            alert("Failed to process wallpaper: " + err.message);
        } finally {
            wallpaperInput.value = "";
        }
    });

    // Remove / clear wallpaper
    clearWallpaperBtn?.addEventListener("click", () => {
        tempWallpaperData = "";
        applyWallpaper("");
    });
}

// ================================= INDICATOR LIGHT ==========================================
const statusDot = document.getElementById("status-dot");

async function checkLlamaConnection() {
    const customUrl = localStorage.getItem("custom_api_url") || "";
    let healthUrl = "/health";

    if (customUrl) {
        try {
            const urlObj = new URL(customUrl);
            healthUrl = `${urlObj.protocol}//${urlObj.host}/health`;
        } catch (e) {
            console.error("Failed to parse custom URL:", e);
        }
    }

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3000);

        const res = await fetch(healthUrl, {
            method: "GET",
            signal: controller.signal,
            headers: getHeaders(),
        });

        clearTimeout(timeoutId);

        if (res.ok) {
            const data = await res.json();
            if (data.status === "ok") {
                statusDot.className = "w-2 h-2 rounded-full bg-[#66800B] dark:bg-[#879A39] transition-colors duration-300";
                statusDot.title = "Connected to llama.cpp successfully";
                return;
            }
        }
        throw new Error("Service status abnormal");
    } catch (err) {
        statusDot.className = "w-2 h-2 rounded-full bg-[#AF3029] dark:bg-[#D14D41] transition-colors duration-300 animate-pulse";
        statusDot.title = "Unable to connect to llama.cpp. Please check backend server status.";
    }
}

// Fetch and update context token usage for llama.cpp
async function get_ctx_usage() {
    const customUrl = localStorage.getItem("custom_api_url") || "";
    const tokenDisplay = document.getElementById("token-usage");
    if (!tokenDisplay) return;

    try {
        const propsUrl = `/api/llama-props?custom_url=${encodeURIComponent(customUrl)}`;
        const res = await fetch(propsUrl, {
            headers: getHeaders(),
        });

        if (res.ok) {
            const data = await res.json();
            const maxCtx = data.default_generation_settings?.n_ctx || 0;
            let currentCtx = 0;

            if (data.slots && data.slots.length > 0) {
                currentCtx = data.slots[0].n_past || 0;
            }

            // Fallback gracefully if maxCtx is invalid
            if (maxCtx <= 0) {
                tokenDisplay.innerText = `-- / -- (0%)`;
                tokenDisplay.classList.remove("text-rose-500");
                return;
            }

            const percentage = Math.min(
                100,
                Math.round((currentCtx / maxCtx) * 100),
            );
            tokenDisplay.innerText = `${currentCtx} tokens / ${maxCtx} tokens (${percentage}%)`;

            if (percentage > 85) {
                tokenDisplay.classList.add("text-[#AF3029]", "dark:text-[#D14D41]");
            } else {
                tokenDisplay.classList.remove("text-[#AF3029]", "dark:text-[#D14D41]", "text-rose-500");
            }
        }
    } catch (err) {
        console.error("Failed to fetch context usage:", err);
        tokenDisplay.innerText = `-- / -- (0%)`;
        tokenDisplay.classList.remove("text-rose-500");
    }
}

// ========================= IN-PAGE SEARCH =========================================
const searchToggleBtn = document.getElementById("search-toggle-btn");
const pageSearchPanel = document.getElementById("page-search-panel");
const pageSearchInput = document.getElementById("page-search-input");
const pageSearchList = document.getElementById("page-search-list");
const closePageSearchBtn = document.getElementById("close-page-search");

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Toggle search panel visibility
searchToggleBtn.addEventListener("click", () => {
    pageSearchPanel.classList.toggle("hidden");
    if (!pageSearchPanel.classList.contains("hidden")) {
        pageSearchInput.focus();
    }
});

// Close search panel
closePageSearchBtn.addEventListener("click", () => {
    pageSearchPanel.classList.add("hidden");
    pageSearchInput.value = '';
    pageSearchList.innerHTML = '';
});

// Listen to search input change
pageSearchInput.addEventListener("input", function () {
    const keyword = this.value.trim();
    pageSearchList.innerHTML = ''; // Clear results

    if (!keyword) return;

    let hasResult = false;
    // Get all user, AI, and summary bubbles in chat
    const chatBubbles = document.querySelectorAll("#chat-box .user-bubble, #chat-box .ai-bubble, #chat-box .summary-box");

    const lowerKeyword = keyword.toLowerCase();

    chatBubbles.forEach((bubble) => {
        // Use textContent for plain text matching only to avoid matching HTML tags
        const text = bubble.textContent;
        const lowerText = text.toLowerCase();

        let startIndex = 0;
        let index;

        // Loop to find all matches in the bubble
        while ((index = lowerText.indexOf(lowerKeyword, startIndex)) > -1) {
            hasResult = true;

            // Extract context snippet (15 characters before and after)
            const start = Math.max(0, index - 15);
            const end = Math.min(text.length, index + keyword.length + 15);
            let snippet = text.substring(start, end);

            if (start > 0) snippet = '...' + snippet;
            if (end < text.length) snippet = snippet + '...';

            // Highlight matching keyword (case-insensitive) safely before HTML escaping
            const regex = new RegExp(escapeRegExp(keyword), "gi");
            let highlighted = "";
            let pos = 0;

            snippet.replace(regex, (match, offset) => {
                highlighted += escapeHtml(snippet.slice(pos, offset));
                highlighted += `<span class="bg-[#FFF200] text-gray-900 dark:bg-[#FFE600]/25 dark:text-[#FFF200] font-bold px-0.5 rounded">${escapeHtml(match)}</span>`;
                pos = offset + match.length;
            });
            highlighted += escapeHtml(snippet.slice(pos));
            snippet = highlighted;

            // Create list item
            const li = document.createElement("li");
            li.className = "px-4 py-2 border-b border-gray-100 dark:border-gray-800 cursor-pointer hover:bg-gray-50 dark:hover:bg-white/5 transition-colors text-gray-700 dark:text-gray-300";

            // Label message source
            let icon = "✨";
            let label = "AI";
            if (bubble.classList.contains("user-bubble")) {
                icon = "👤";
                label = "User";
            } else if (bubble.classList.contains("summary-box")) {
                icon = "⚡";
                label = "Summary";
            }

            li.innerHTML = `<div class="text-[10px] text-gray-400 mb-0.5">${icon} ${label}</div><div>${snippet}</div>`;

            // Click to jump to message
            li.addEventListener("click", () => {
                // Smooth scroll to target bubble
                bubble.scrollIntoView({ behavior: "smooth", block: "center" });

                // Trigger highlight pulse animation
                bubble.classList.remove("target-flash");
                void bubble.offsetWidth; // Trigger reflow
                bubble.classList.add("target-flash");
                bubble.addEventListener(
                    "animationend",
                    () => bubble.classList.remove("target-flash"),
                    { once: true }
                );

                // Auto-collapse panel on mobile after selection
                if (window.innerWidth < 768) {
                    pageSearchPanel.classList.add("hidden");
                }
            });

            pageSearchList.appendChild(li);

            startIndex = index + keyword.length; // Continue searching remainder
        }
    });

    if (!hasResult) {
        pageSearchList.innerHTML = '<li class="p-4 text-center text-gray-400 dark:text-gray-500">No results found</li>';
    }
});

//=========================== UPLOAD FILE ===========================================
const docInput = document.getElementById("doc-input");
const uploadDocBtn = document.getElementById("upload-doc-btn");

if (docInput) {
    docInput.addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const formData = new FormData();
        formData.append("file", file);

        // Read configured API endpoints and append to payload
        const customUrl = localStorage.getItem("custom_api_url") || "";
        const customEmbeddingUrl = localStorage.getItem("custom_embedding_url") || "";

        formData.append("custom_url", customUrl);
        formData.append("custom_embedding_url", customEmbeddingUrl);

        if (uploadDocBtn) uploadDocBtn.style.pointerEvents = "none";

        try {
            const key = localStorage.getItem("custom_api_key") || "";
            const res = await fetch("/api/upload-doc", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${key}`
                },
                body: formData,
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));

                // Render interactive rejection card with clickable paragraph badges when length validation fails
                if (Array.isArray(errData.issues) && errData.issues.length > 0 && chatBox) {
                    const rawText = await file.text();
                    const normText = rawText.replace(/\r\n/g, "\n");
                    const maxChars = errData.max_chars || 2000;

                    const cardWrapper = document.createElement("div");
                    cardWrapper.className = "flex justify-center mb-4";

                    const issuesListHtml = errData.issues.map((issue) => {
                        const lineRange = issue.end_line > issue.start_line
                            ? `Lines ${issue.start_line}-${issue.end_line}`
                            : `Line ${issue.start_line}`;
                        const overCount = issue.char_count - maxChars;
                        return `
                            <li class="flex flex-wrap items-baseline gap-1.5">
                                <button type="button"
                                    class="oversize-jump-badge inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100/80 dark:bg-[#AF3029]/25 text-[#AF3029] dark:text-[#D14D41] border border-rose-300/80 dark:border-[#AF3029]/45 font-semibold hover:underline hover:scale-[1.02] active:scale-95 transition-all cursor-pointer"
                                    data-para-index="${issue.paragraph_index}">
                                    <span>[Paragraph #${issue.paragraph_index}]</span>
                                </button>
                                <span>(${lineRange}) · <strong>${issue.char_count}</strong> chars (+${overCount}): 「${escapeHtml(issue.preview)}...」</span>
                            </li>`;
                    }).join("");

                    cardWrapper.innerHTML = `
                        <div class="w-full max-w-2xl p-3.5 rounded-xl bg-[#FFFCF0] dark:bg-[#1C1B1A] border border-[#F2D6D3] dark:border-[#AF3029]/40 text-xs font-mono shadow-xs">
                            <div class="font-bold mb-1 flex items-center gap-1.5 text-[#AF3029] dark:text-[#D14D41]">
                                ${WARNING_ICON_HTML}
                                <span>Rejected "${escapeHtml(file.name)}" — ${errData.issues.length}/${errData.total_paragraphs} paragraph(s) exceed ${maxChars} chars</span>
                            </div>
                            <div class="text-[11px] text-[#6F6E69] dark:text-[#878580] mb-2">
                                Click any badge below to inspect the original text and jump to that paragraph. Split them in your editor and re-upload.
                            </div>
                            <ul class="space-y-1.5 text-[#6F6E69] dark:text-[#B7B5AC] leading-relaxed">
                                ${issuesListHtml}
                            </ul>
                        </div>`;

                    cardWrapper.addEventListener("click", (ev) => {
                        const badge = ev.target.closest(".oversize-jump-badge");
                        if (!badge) return;
                        const targetIdx = parseInt(badge.dataset.paraIndex || "0", 10);
                        openOversizedDocModal({
                            fileName: file.name,
                            fullText: normText,
                            totalParagraphs: errData.total_paragraphs,
                            maxChars,
                            issues: errData.issues,
                            targetParagraphIndex: targetIdx,
                        });
                    });

                    chatBox.appendChild(cardWrapper);
                    chatBox.scrollTop = chatBox.scrollHeight;
                    return;
                }

                throw new Error(errData.error || "Document parsing or indexing failed");
            }

            const okData = await res.json().catch(() => ({}));
            const oversizedScopes = Array.isArray(okData.oversized_scopes) ? okData.oversized_scopes : [];

            // Display indexing success notice in chat box
            if (chatBox) {
                const extraNoticeHtml = oversizedScopes.length > 0
                    ? `<div class="mt-2 pt-2 border-t border-blue-200/70 dark:border-blue-800/50 text-[11px] text-amber-700 dark:text-amber-300 space-y-1">
                        <div>⚠️ ${oversizedScopes.length} oversized block(s) exceed single-recall limit (4000 tokens / 12 chunks). Check the original source if querying full logic:</div>
                        <div class="flex flex-wrap gap-1.5 mt-1">
                            ${oversizedScopes.map((item) => `
                                <button type="button"
                                    class="rag-truncation-jump-btn px-2 py-0.5 rounded bg-amber-100/80 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 border border-amber-300/70 dark:border-amber-600/40 hover:underline cursor-pointer"
                                    data-rag-file="${escapeHtml(file.name)}"
                                    data-rag-chunk-index="${item.first_chunk_index}"
                                    data-rag-notice="Oversized block (~${item.tokens} tokens, ${item.chunks} chunks). Scroll down from this position to inspect the full implementation.">
                                    ${escapeHtml(item.scope)} (${item.chunks} chunks, ~${item.tokens} tokens) · View Original
                                </button>
                            `).join("")}
                        </div>
                       </div>`
                    : "";

                const noticeHtml = `
                    <div class="flex justify-center mb-4">
                        <div class="max-w-2xl px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800/50 text-xs font-mono">
                            <div>📚 Document "${escapeHtml(file.name)}" indexed successfully into knowledge base</div>
                            ${extraNoticeHtml}
                        </div>
                    </div>`;
                chatBox.insertAdjacentHTML("beforeend", noticeHtml);
                chatBox.scrollTop = chatBox.scrollHeight;
            }

        } catch (err) {
            console.error("Failed to upload document:", err);
            alert("Document indexing failed: " + err.message);
        } finally {
            // Restore button state and reset input to allow uploading file with same name again
            if (uploadDocBtn) uploadDocBtn.style.pointerEvents = "auto";
            docInput.value = "";
        }
    });
}

// open parser btn
// ==================== XTERM PARSER CONSOLE ====================
let term = null;
let fitAddon = null;
let termWs = null;

let currentLine = "";
let cmdHistory = [];
let historyIndex = -1;

const terminalModal = document.getElementById("terminal-modal");
const terminalContainer = document.getElementById("terminal-container");
const closeTerminalBtn = document.getElementById("close-terminal-btn");
const clearTermBtn = document.getElementById("clear-term-btn");

function initTerminal() {
    // Prevent re-initialization if terminal instance already exists
    if (term) return;

    // Initialize Terminal instance with custom styling
    term = new Terminal({
        fontFamily: "'JetBrains Mono', 'Menlo', 'Courier New', monospace",
        fontSize: 14,
        lineHeight: 1.2,
        cursorBlink: true,
        convertEol: true,
        theme: {
            background: "#100F0F",
            foreground: "#CECDC3",
            cursor: "#879A39",
            selectionBackground: "rgba(135, 154, 57, 0.35)",
            black: "#100F0F",
            red: "#AF3029",
            green: "#879A39",
            yellow: "#D0A215",
            blue: "#205EA6",
            magenta: "#CE5D97",
            cyan: "#24837B",
            white: "#CECDC3",
        },
    });

    fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(terminalContainer);

    // ========================================================
    // 1. Keyboard event interceptor
    // ========================================================
    term.attachCustomKeyEventHandler((e) => {
        // Ctrl+C / Cmd+C: Dedicated to copying selected text; never interrupts
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
            if (e.type === "keydown" && term.hasSelection()) {
                navigator.clipboard.writeText(term.getSelection());
            }
            return false;
        }

        // Ctrl+D / Cmd+D: Completely disabled (suppressed)
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
            return false;
        }

        // Ctrl+V / Cmd+V: Paste from clipboard
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && e.type === "keydown") {
            navigator.clipboard.readText().then((clipText) => {
                if (clipText) {
                    currentLine += clipText;
                    term.write(clipText);
                }
            }).catch(err => console.warn("Clipboard read error:", err));
            return false;
        }

        return true;
    });

    // ========================================================
    // 2. Data input stream handler
    // ========================================================
    term.onData((data) => {
        if (!termWs || termWs.readyState !== WebSocket.OPEN) return;

        // Enter: Submit command
        if (data === "\r") {
            term.write("\r\n");
            if (currentLine.trim().length > 0) {
                cmdHistory.push(currentLine);
                historyIndex = cmdHistory.length;
            }
            termWs.send(currentLine + "\n");
            currentLine = "";
            return;
        }

        // Backspace: Erase character
        if (data === "\x7f" || data === "\b") {
            if (currentLine.length > 0) {
                currentLine = currentLine.slice(0, -1);
                term.write("\b \b");
            }
            return;
        }

        // Drop any raw interrupt/EOF characters (\x03, \x04) if they slip through
        if (data === "\x03" || data === "\x04") {
            return;
        }

        // Up Arrow: Command history backward
        if (data === "\x1b[A") {
            if (cmdHistory.length > 0 && historyIndex > 0) {
                while (currentLine.length > 0) {
                    term.write("\b \b");
                    currentLine = currentLine.slice(0, -1);
                }
                historyIndex--;
                currentLine = cmdHistory[historyIndex];
                term.write(currentLine);
            }
            return;
        }

        // Down Arrow: Command history forward
        if (data === "\x1b[B") {
            if (historyIndex < cmdHistory.length) {
                while (currentLine.length > 0) {
                    term.write("\b \b");
                    currentLine = currentLine.slice(0, -1);
                }
                historyIndex++;
                if (historyIndex < cmdHistory.length) {
                    currentLine = cmdHistory[historyIndex];
                    term.write(currentLine);
                } else {
                    currentLine = "";
                }
            }
            return;
        }

        // Ignore unhandled escape sequences
        if (data.startsWith("\x1b")) {
            return;
        }

        // Standard character input
        currentLine += data;
        term.write(data);
    });

    window.addEventListener("resize", () => {
        if (terminalModal && !terminalModal.classList.contains("hidden") && fitAddon) {
            fitAddon.fit();
        }
    });
}

function openParserTerminal() {
    initTerminal();
    terminalModal.classList.remove("hidden");

    currentLine = "";

    setTimeout(() => {
        if (fitAddon) fitAddon.fit();
        if (term) term.focus();
    }, 60);

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws/parser`;

    term.writeln("\x1b[36mConnecting to memory injector console...\x1b[0m");

    termWs = new WebSocket(wsUrl);
    termWs.binaryType = "arraybuffer";

    termWs.onopen = () => {
        term.writeln("\x1b[32m[Connected to memory injector session]\x1b[0m\r\n");
    };

    termWs.onmessage = (event) => {
        const text =
            event.data instanceof ArrayBuffer
                ? new TextDecoder().decode(event.data)
                : event.data;
        term.write(text);
    };

    termWs.onerror = () => {
        term.writeln("\r\n\x1b[31m[WebSocket Connection Error]\x1b[0m");
    };

    termWs.onclose = () => {
        term.writeln("\r\n\x1b[90m[Session disconnected]\x1b[0m");
    };
}

function closeParserTerminal() {
    if (terminalModal) terminalModal.classList.add("hidden");
    if (termWs) {
        termWs.close();
        termWs = null;
    }
    currentLine = "";
}

if (openParserBtn) {
    openParserBtn.addEventListener("click", openParserTerminal);
}

if (closeTerminalBtn) {
    closeTerminalBtn.addEventListener("click", closeParserTerminal);
}

if (clearTermBtn) {
    clearTermBtn.addEventListener("click", () => {
        if (term) term.clear();
        currentLine = "";
    });
}

window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && terminalModal && !terminalModal.classList.contains("hidden")) {
        closeParserTerminal();
    }
});

// copy btn
const COPY_ICON_SVG = `<svg class="w-3.5 h-3.5 inline-block" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg>`;
const CHECK_ICON_SVG = `<svg class="w-3.5 h-3.5 inline-block text-emerald-500" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"></path></svg>`;

/**
 * copy buttons
 * @param {HTMLElement} container 
 */
function attachCodeCopyButtons(container = document) {
    container.querySelectorAll(".markdown-body pre").forEach((pre) => {

        if (pre.querySelector(".code-copy-btn")) return;

        const copyBtn = document.createElement("button");
        copyBtn.className = "code-copy-btn flex items-center gap-1 font-mono";
        copyBtn.innerHTML = `${COPY_ICON_SVG} <span>Copy</span>`;

        copyBtn.onclick = async () => {
            const codeEl = pre.querySelector("code");

            const textToCopy = codeEl ? codeEl.innerText : pre.innerText;

            try {
                await navigator.clipboard.writeText(textToCopy);
                copyBtn.innerHTML = `${CHECK_ICON_SVG} <span class="text-emerald-500">Copied!</span>`;
                setTimeout(() => {
                    copyBtn.innerHTML = `${COPY_ICON_SVG} <span>Copy</span>`;
                }, 1500);
            } catch (err) {
                console.error("copy error:", err);
            }
        };

        pre.appendChild(copyBtn);
    });
}

// ==================== default avator SVG ====================
const PERSON_SVG_PATH = `
<svg class="w-7 h-7" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
    <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z"/>
</svg>`;

const DEFAULT_AI_ICON = `
<div class="w-full h-full bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300 flex items-center justify-center">
    ${PERSON_SVG_PATH}
</div>`;

const DEFAULT_USER_ICON = `
<div class="w-full h-full bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300 flex items-center justify-center">
    ${PERSON_SVG_PATH}
</div>`;


function getUserAvatarHtml() {
    const custom = localStorage.getItem("custom_user_avatar");
    const inner = custom
        ? `<img src="${custom}" class="w-full h-full object-cover">`
        : DEFAULT_USER_ICON;
    return `<div class="user-avatar-node w-12 h-12 rounded-full border border-gray-200 dark:border-gray-700/80 flex items-center justify-center shrink-0 shadow-xs select-none overflow-hidden">${inner}</div>`;
}

function getAiAvatarHtml(specificPromptId = null) {
    const promptId = specificPromptId || document.getElementById("prompt-select-btn")?.dataset?.value || "";
    const promptAvatar = getPromptAvatar(promptId);

    const inner = promptAvatar
        ? `<img src="${promptAvatar}" class="w-full h-full object-cover">`
        : DEFAULT_AI_ICON;

    return `<div class="ai-avatar-node w-12 h-12 rounded-full border border-gray-200 dark:border-gray-700/80 flex items-center justify-center shrink-0 shadow-xs select-none overflow-hidden" data-prompt-id="${promptId}">${inner}</div>`;
}

// ==================== SIDE bubble track ====================
const SideTracker = {
    bubbles: [],

    isSide() {
        const indicator = document.getElementById("branch-indicator");
        return indicator && indicator.innerText.toLowerCase().includes("side");
    },

    track(bubbleEl) {
        if (bubbleEl && this.isSide()) {
            bubbleEl.classList.add("is-side-msg");
            this.bubbles.push(bubbleEl);
        }
    },

    discard() {
        this.bubbles.forEach((row) => {
            if (row && row.classList) {
                row.classList.remove("is-side-msg");
                row.classList.add("is-discarded");
                row.querySelectorAll(".notebook-bar").forEach(bar => bar.remove());
            }
        });
        this.bubbles = [];
    },

    commit() {
        this.bubbles.forEach((row) => {
            row?.classList?.remove("is-side-msg");
        });
        this.bubbles = [];
    }
};


// ==================== EDIT LATEST AI MESSAGE ====================
const editLatestAiBtn = document.getElementById("edit-latest-ai-btn");
const editAiModal = document.getElementById("edit-ai-modal");
const editAiTextarea = document.getElementById("edit-ai-textarea");
const cancelEditAiBtn = document.getElementById("cancel-edit-ai-btn");
const saveEditAiBtn = document.getElementById("save-edit-ai-btn");

let targetAiBubble = null;

if (editLatestAiBtn) {
    editLatestAiBtn.addEventListener("click", () => {

        const allAiBubbles = Array.from(document.querySelectorAll("#chat-box .ai-bubble")).filter(
            el => !el.closest(".message-row.is-discarded")
        );

        if (allAiBubbles.length === 0) {
            alert("No editable AI response found.");
            return;
        }

        targetAiBubble = allAiBubbles[allAiBubbles.length - 1];

        editAiTextarea.value = targetAiBubble.dataset.raw !== undefined ? targetAiBubble.dataset.raw : targetAiBubble.innerText.trim();
        editAiModal.classList.remove("hidden");
        editAiTextarea.focus();
    });
}

if (cancelEditAiBtn) {
    cancelEditAiBtn.addEventListener("click", () => {
        editAiModal.classList.add("hidden");
        targetAiBubble = null;
    });
}

if (saveEditAiBtn) {
    saveEditAiBtn.addEventListener("click", async () => {
        if (!targetAiBubble) return;

        const newContent = editAiTextarea.value.trim();
        const origBtnText = saveEditAiBtn.innerText;
        saveEditAiBtn.innerText = "Saving...";
        saveEditAiBtn.disabled = true;

        try {
            const res = await fetch("/api/edit-latest-ai", {
                method: "POST",
                headers: getHeaders(),
                body: JSON.stringify({ content: newContent }),
            });

            if (!res.ok) {
                let errorMsg = "";
                try {
                    const errData = await res.json();
                    errorMsg = errData.error || errData.message;
                } catch (_) {
                    errorMsg = await res.text();
                }
                throw new Error(errorMsg || "Unable to edit response: This message is locked or has been archived.");
            }

            targetAiBubble.dataset.raw = newContent;
            targetAiBubble.innerHTML = safeMarkdownParse(newContent);

            targetAiBubble.querySelectorAll("pre code").forEach((el) => hljs.highlightElement(el));
            attachCodeCopyButtons(targetAiBubble);
            twemoji.parse(targetAiBubble, { folder: "svg", ext: ".svg" });

            editAiModal.classList.add("hidden");
            targetAiBubble = null;
        } catch (err) {
            console.error(err);
            editAiModal.classList.add("hidden");
            targetAiBubble = null;

            alert("Cannot save edit:\n" + err.message.trim());
        } finally {
            saveEditAiBtn.innerText = origBtnText;
            saveEditAiBtn.disabled = false;
        }
    });
}

// ==================== image view ====================
const imageViewerModal = document.getElementById("image-viewer-modal");
const imageViewerImg = document.getElementById("image-viewer-img");

if (imageViewerModal && imageViewerImg) {
    chatBox.addEventListener("click", (e) => {
        if (e.target.tagName === "IMG" && !e.target.classList.contains("emoji")) {
            imageViewerImg.src = e.target.src;
            imageViewerModal.classList.remove("hidden");
        }
    });

    imageViewerModal.addEventListener("click", () => {
        imageViewerModal.classList.add("hidden");
        imageViewerImg.src = "";
    });

    window.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !imageViewerModal.classList.contains("hidden")) {
            imageViewerModal.classList.add("hidden");
            imageViewerImg.src = "";
        }
    });
}


// ==================== REALTIME SERVER LOGS ====================
let logTerm = null;
let logFitAddon = null;
let logWs = null;

const logsModal = document.getElementById("logs-modal");
const logsContainer = document.getElementById("logs-container");
const openLogsBtn = document.getElementById("open-logs-btn");
const closeLogsBtn = document.getElementById("close-logs-btn");
const clearLogsBtn = document.getElementById("clear-logs-btn");

function initLogTerminal() {
    if (logTerm) return;

    logTerm = new Terminal({
        fontFamily: "'JetBrains Mono', 'Xhei Intel', 'Menlo', 'Courier New', monospace",
        fontSize: 14,
        lineHeight: 1.25,
        cursorBlink: false,
        convertEol: true,
        disableStdin: true,
        scrollback: 10000,
        theme: {
            background: "#100F0F",
            foreground: "#CECDC3",
            black: "#100F0F",
            red: "#AF3029",
            green: "#879A39",
            yellow: "#D0A215",
            blue: "#205EA6",
            magenta: "#CE5D97",
            cyan: "#24837B",
            white: "#CECDC3",
        },
    });

    logFitAddon = new FitAddon();
    logTerm.loadAddon(logFitAddon);
    logTerm.open(logsContainer);


    logTerm.attachCustomKeyEventHandler((e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
            if (e.type === "keydown" && logTerm.hasSelection()) {
                navigator.clipboard.writeText(logTerm.getSelection());
            }
            return false;
        }
        return true;
    });

    logsContainer.addEventListener("contextmenu", (e) => {
        if (logTerm.hasSelection()) {
            e.preventDefault();
            navigator.clipboard.writeText(logTerm.getSelection());
            logTerm.clearSelection();
        }
    });
}

function openLogsTerminal() {
    initLogTerminal();
    logsModal.classList.remove("hidden");

    setTimeout(() => {
        if (logFitAddon) logFitAddon.fit();
        if (logTerm) logTerm.scrollToBottom();
    }, 60);

    if (logWs && logWs.readyState === WebSocket.OPEN) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws/logs`;

    logWs = new WebSocket(wsUrl);
    logWs.binaryType = "arraybuffer";

    const decoder = new TextDecoder("utf-8");

    logWs.onmessage = (event) => {
        if (!logTerm) return;
        const text = event.data instanceof ArrayBuffer
            ? decoder.decode(event.data, { stream: true })
            : event.data;
        logTerm.write(text);
    };

    logWs.onerror = () => {
        logTerm?.writeln("\r\n\x1b[31m[Logs WebSocket Error]\x1b[0m");
    };

    logWs.onclose = () => {
        logTerm?.writeln("\r\n\x1b[90m[Disconnected from log stream]\x1b[0m");
    };
}

function closeLogsTerminal() {
    if (logsModal) logsModal.classList.add("hidden");
    if (logWs) {
        logWs.close();
        logWs = null;
    }
}

if (openLogsBtn) openLogsBtn.addEventListener("click", openLogsTerminal);
if (closeLogsBtn) closeLogsBtn.addEventListener("click", closeLogsTerminal);
if (clearLogsBtn) clearLogsBtn.addEventListener("click", () => logTerm?.clear());

window.addEventListener("resize", () => {
    if (logsModal && !logsModal.classList.contains("hidden") && logFitAddon) {
        logFitAddon.fit();
    }
});

document.getElementById("copy-url-btn")?.addEventListener("click", () => {
    navigator.clipboard.writeText(window.location.href).then(() => {
        const btn = document.getElementById("copy-url-btn");
        const oldText = btn.innerText;
        btn.innerText = "Copied!";
        setTimeout(() => btn.innerText = oldText, 1500);
    });
});

// ==================== SESSION DRAWER & CRUD PIPELINE ====================
const openSessionsBtn = document.getElementById("open-sessions-btn");
const sessionsDrawer = document.getElementById("sessions-drawer");
const sessionsBackdrop = document.getElementById("sessions-backdrop");
const closeSessionsBtn = document.getElementById("close-sessions-btn");
const sessionsList = document.getElementById("sessions-list");
const createSessionBtn = document.getElementById("create-session-btn");
const sessionsCountBadge = document.getElementById("sessions-count-badge");

// Format date timestamp to readable format, e.g. "12/12 15:30"
function formatSessionDate(timestamp) {
    if (!timestamp) return "";
    const d = new Date(timestamp);
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hours = String(d.getHours()).padStart(2, "0");
    const minutes = String(d.getMinutes()).padStart(2, "0");
    return `${month}/${day} ${hours}:${minutes}`;
}

// Fetch all sessions from backend and render the drawer list
async function loadSessionsList() {
    if (!sessionsList) return;

    try {
        const res = await fetch("/api/sessions", { headers: getHeaders() });
        if (!res.ok) throw new Error("Failed to load sessions");

        const list = await res.json();
        sessionsList.innerHTML = "";

        if (sessionsCountBadge) {
            sessionsCountBadge.innerText = String(list.length);
        }

        if (!list || list.length === 0) {
            sessionsList.innerHTML = `
                <div class="p-6 text-center text-xs text-gray-400 font-mono">
                    No saved sessions
                </div>`;
            return;
        }

        list.forEach((item) => {
            const isCurrent = Boolean(item.is_current);

            const row = document.createElement("div");
            row.className = `group relative flex items-center justify-between p-3 rounded-xl cursor-pointer text-xs transition-all border ${isCurrent
                ? "bg-[#879A39]/12 border-[#879A39]/30 text-[#879A39] dark:bg-[#879A39]/15 dark:border-[#879A39]/40"
                : "bg-black/[0.02] dark:bg-white/[0.02] border-transparent hover:border-black/10 dark:hover:border-white/10 text-gray-700 dark:text-[#CECDC3] hover:bg-black/5 dark:hover:bg-white/5"
                }`;

            row.innerHTML = `
                <div class="flex flex-col min-w-0 flex-1 pr-2">
                    <div class="flex items-center gap-1.5 mb-0.5">
                        <span class="w-1.5 h-1.5 rounded-full shrink-0 ${isCurrent ? "bg-[#879A39]" : "bg-transparent"}"></span>
                        <span class="truncate font-medium session-title-text">${item.title}</span>
                    </div>
                    <span class="text-[10px] text-gray-400 dark:text-[#878580] font-mono pl-3">
                        ${formatSessionDate(item.updated_at)}
                    </span>
                </div>
                <div class="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    <button class="rename-session-btn p-1.5 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg text-gray-500 hover:text-amber-600 dark:hover:text-[#D0A215] transition-colors" title="Rename">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z"/>
                        </svg>
                    </button>
                    <button class="delete-session-btn p-1.5 hover:bg-rose-50 dark:hover:bg-[#AF3029]/20 rounded-lg text-gray-500 hover:text-rose-600 dark:hover:text-[#D14D41] transition-colors" title="Delete">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                        </svg>
                    </button>
                </div>
            `;

            // Switch session on row click
            row.addEventListener("click", async (e) => {
                if (e.target.closest("button")) return;
                if (isCurrent) {
                    closeSessionsDrawer();
                    return;
                }

                try {
                    const switchRes = await fetch("/api/sessions/switch", {
                        method: "POST",
                        headers: getHeaders(),
                        body: JSON.stringify({ file: item.file }),
                    });
                    if (!switchRes.ok) throw new Error("Failed to switch session");

                    closeSessionsDrawer();
                    await loadHistory();
                    get_ctx_usage();
                } catch (err) {
                    alert("Error switching session: " + err.message);
                }
            });

            // Rename session action
            row.querySelector(".rename-session-btn").addEventListener("click", async (e) => {
                e.stopPropagation();
                const newTitle = prompt("Enter new session title:", item.title);
                if (!newTitle || newTitle.trim() === "" || newTitle.trim() === item.title) return;

                try {
                    const renameRes = await fetch("/api/sessions/rename", {
                        method: "POST",
                        headers: getHeaders(),
                        body: JSON.stringify({ file: item.file, title: newTitle.trim() }),
                    });
                    if (!renameRes.ok) throw new Error("Failed to rename session");
                    await loadSessionsList();
                } catch (err) {
                    alert("Rename failed: " + err.message);
                }
            });

            // Delete session action
            row.querySelector(".delete-session-btn").addEventListener("click", async (e) => {
                e.stopPropagation();
                const confirmed = await showConfirm(`Delete dialogue "${item.title}"?`);
                if (!confirmed) return;

                try {
                    const delRes = await fetch("/api/sessions/delete", {
                        method: "POST",
                        headers: getHeaders(),
                        body: JSON.stringify({ file: item.file }),
                    });
                    if (!delRes.ok) throw new Error("Failed to delete session");

                    if (isCurrent) {
                        await loadHistory();
                        get_ctx_usage();
                    }
                    await loadSessionsList();
                } catch (err) {
                    alert("Delete failed: " + err.message);
                }
            });

            sessionsList.appendChild(row);
        });
    } catch (err) {
        console.error("Failed to load sessions:", err);
    }
}

function openSessionsDrawer() {
    if (!sessionsDrawer) return;
    sessionsDrawer.classList.remove("hidden");
    loadSessionsList();
}

function closeSessionsDrawer() {
    if (!sessionsDrawer) return;
    sessionsDrawer.classList.add("hidden");
}

if (openSessionsBtn) openSessionsBtn.addEventListener("click", openSessionsDrawer);
if (closeSessionsBtn) closeSessionsBtn.addEventListener("click", closeSessionsDrawer);
if (sessionsBackdrop) sessionsBackdrop.addEventListener("click", closeSessionsDrawer);

// Handle + Create Chat button
if (createSessionBtn) {
    createSessionBtn.addEventListener("click", async () => {
        try {
            createSessionBtn.disabled = true;
            createSessionBtn.classList.add("opacity-60");

            const customUrl = localStorage.getItem("custom_api_url") || "";
            const res = await fetch(`/api/sessions/create?custom_url=${encodeURIComponent(customUrl)}`, {
                method: "POST",
                headers: getHeaders(),
                body: JSON.stringify({ title: "New Chat" }),
            });

            if (!res.ok) throw new Error("Failed to create new session");

            closeSessionsDrawer();
            await loadHistory();
            chatBox.innerHTML = `
                <div class="message-row flex justify-start items-start gap-3 mb-8">
                    ${getAiAvatarHtml()}
                    <div class="ai-bubble p-4 rounded-2xl max-w-[85%] markdown-body">Hello!</div>
                </div>`;
            get_ctx_usage();
        } catch (err) {
            alert("Create session error: " + err.message);
        } finally {
            createSessionBtn.disabled = false;
            createSessionBtn.classList.remove("opacity-60");
        }
    });
}

// ==================== BROWSER LIFELINE ====================
function initLifeline() {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);

    ws.onclose = () => {
        setTimeout(initLifeline, 2000);
    };
}

initLifeline();

// ==================== REUSABLE MINIMAP ENGINE ====================

// Fixed readable scale (similar to VS Code minimap density)
const MINIMAP_SCALE = 0.18;
const MIN_SLIDER_HEIGHT = 28;
const MINIMAP_THROTTLE_MS = 120;

/**
 * Deterministic pseudo-random generator [0, 1) to prevent line flicker on re-render
 */
function minimapPseudoRandom(seed) {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
}

/**
 * Compute consistent slider height for the minimap viewport
 */
function getMinimapSliderHeight(totalHeight, clientHeight, viewportHeight) {
    if (totalHeight <= clientHeight) {
        return Math.min(viewportHeight, Math.max(MIN_SLIDER_HEIGHT, clientHeight * MINIMAP_SCALE));
    }
    return Math.max(MIN_SLIDER_HEIGHT, Math.min(viewportHeight * 0.8, clientHeight * MINIMAP_SCALE));
}

/**
 * Pure Drawing: Render side-branch backdrop, bubble silhouettes, code blocks, pseudo-text lines, and summary boxes
 */
function drawMinimap(ctx, canvasWidth, isDark, items) {
    const palette = {
        discarded: {
            bg: isDark ? "rgba(255, 255, 255, 0.025)" : "rgba(0, 0, 0, 0.02)",
            stroke: "#6F6E69",
        },
        user: {
            bg: isDark ? "rgba(32, 94, 166, 0.28)" : "rgba(32, 94, 166, 0.12)",
            stroke: "#205EA6",
        },
        merge: {
            bg: isDark ? "rgba(206, 93, 151, 0.28)" : "rgba(206, 93, 151, 0.12)",
            stroke: "#CE5D97",
        },
        ai: {
            bg: isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(0, 0, 0, 0.04)",
            stroke: isDark ? "#CECDC3" : "#282726",
        },
    };

    const drawRoundedBox = (x, y, w, h, r) => {
        if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, r);
            ctx.fill();
        } else {
            ctx.fillRect(x, y, w, h);
        }
    };

    const strokeRoundedBox = (x, y, w, h, r) => {
        if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, r);
            ctx.stroke();
        } else {
            ctx.strokeRect(x, y, w, h);
        }
    };

    // Draw a soft light-green backdrop behind contiguous side-branch messages (separated by branchGroup)
    ctx.fillStyle = isDark ? "rgba(74, 222, 128, 0.14)" : "rgba(134, 239, 172, 0.32)";
    let sideSpanTop = null;
    let sideSpanBottom = 0;
    let activeBranchGroup = null;

    const flushSideSpan = () => {
        if (sideSpanTop !== null) {
            const top = Math.max(0, sideSpanTop - 3);
            const height = sideSpanBottom - top + 3;
            drawRoundedBox(2, top, canvasWidth - 4, height, 4);
            sideSpanTop = null;
        }
    };

    items.forEach((item) => {
        if (item.isSide) {
            const groupKey = item.branchGroup ?? "";
            if (sideSpanTop !== null && groupKey !== activeBranchGroup) {
                flushSideSpan();
            }
            const itemBottom = item.summary
                ? Math.max(item.top + item.height, item.summary.top + item.summary.height)
                : item.top + item.height;
            if (sideSpanTop === null) {
                sideSpanTop = item.top;
                activeBranchGroup = groupKey;
            }
            sideSpanBottom = Math.max(sideSpanBottom, itemBottom);
        } else {
            flushSideSpan();
            activeBranchGroup = null;
        }
    });
    flushSideSpan();

    items.forEach((item) => {
        const colors = palette[item.type];

        // 1. Draw bubble background silhouette
        ctx.fillStyle = colors.bg;
        drawRoundedBox(4, item.top, canvasWidth - 8, item.height, 3);

        // 2. Draw regular text regions, code blocks, and tables
        ctx.fillStyle = colors.stroke;

        // Draw regular text regions
        item.textRegions.forEach((region, regIndex) => {
            const regHeight = region.bottom - region.top;
            const maxLineW = canvasWidth - 16;

            if (regHeight < 5.5) {
                const lineWidth = Math.max(8, Math.min(maxLineW, region.width || maxLineW * 0.5));
                ctx.fillRect(8, region.top + regHeight / 2 - 0.75, lineWidth, 1.5);
            } else {
                let lineIdx = 0;
                for (let y = region.top + 1.5; y < region.bottom - 1; y += 3.5) {
                    const isLast = y + 3.5 >= region.bottom - 1;
                    const rand = minimapPseudoRandom(item.rowIndex * 89 + regIndex * 29 + lineIdx++);
                    const widthFactor = isLast ? 0.3 + rand * 0.3 : 0.5 + rand * 0.45;
                    ctx.fillRect(8, y, maxLineW * widthFactor, 1.5);
                }
            }
        });

        // Draw code blocks
        item.preBlocks.forEach((pre, preIndex) => {
            ctx.fillStyle = isDark ? "#1e1f22" : "#e5e7eb";
            drawRoundedBox(6, pre.top, canvasWidth - 12, pre.height, 2);

            ctx.fillStyle = colors.stroke;
            let lineIdx = 0;
            for (let y = pre.top + 2; y < pre.top + pre.height - 1.5; y += 3.2) {
                const rand = minimapPseudoRandom(item.rowIndex * 100 + preIndex * 31 + lineIdx++);
                const lineWidth = (canvasWidth - 16) * (0.35 + rand * 0.55);
                ctx.fillRect(8, y, lineWidth, 1.5);
            }
        });

        // Draw tables with border, header divider, and segmented cell dashes
        item.tableBlocks.forEach((table, tableIndex) => {
            const isDiscarded = item.type === "discarded";
            const borderColor = isDiscarded
                ? (isDark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.08)")
                : (isDark ? "rgba(255, 255, 255, 0.16)" : "rgba(0, 0, 0, 0.14)");

            ctx.fillStyle = isDiscarded
                ? palette.discarded.bg
                : (isDark ? "rgba(255, 255, 255, 0.035)" : "rgba(0, 0, 0, 0.025)");
            drawRoundedBox(6, table.top, canvasWidth - 12, table.height, 2);

            ctx.strokeStyle = borderColor;
            ctx.lineWidth = 0.8;
            strokeRoundedBox(6, table.top, canvasWidth - 12, table.height, 2);

            const colGap = 2;
            const usableWidth = canvasWidth - 16;

            table.rows.forEach((row, rIdx) => {
                const cols = row.cols;
                const cellWidth = (usableWidth - colGap * (cols - 1)) / cols;

                ctx.fillStyle = colors.stroke;
                if (row.height < 9.5) {
                    const y = row.top + row.height / 2 - 0.75;
                    for (let c = 0; c < cols; c++) {
                        const rand = minimapPseudoRandom(item.rowIndex * 113 + tableIndex * 37 + rIdx * 19 + c * 7);
                        const dashWidth = Math.max(3, cellWidth * (row.isHeader ? 0.6 + rand * 0.3 : 0.45 + rand * 0.45));
                        ctx.fillRect(8 + c * (cellWidth + colGap), y, dashWidth, row.isHeader ? 1.8 : 1.4);
                    }
                } else {
                    let lineIdx = 0;
                    for (let y = row.top + 2.2; y < row.top + row.height - 2; y += 3.2) {
                        for (let c = 0; c < cols; c++) {
                            const rand = minimapPseudoRandom(item.rowIndex * 113 + tableIndex * 37 + rIdx * 19 + lineIdx * 11 + c * 7);
                            const dashWidth = Math.max(3, cellWidth * (0.45 + rand * 0.45));
                            ctx.fillRect(8 + c * (cellWidth + colGap), y, dashWidth, row.isHeader ? 1.8 : 1.4);
                        }
                        lineIdx++;
                    }
                }

                // Draw thin divider under the table header row
                if (row.isHeader && rIdx < table.rows.length - 1) {
                    ctx.fillStyle = borderColor;
                    ctx.fillRect(6, row.top + row.height, canvasWidth - 12, 0.8);
                }
            });
        });

        // 3. Draw summary box if present
        if (item.summary) {
            const isDiscarded = item.type === "discarded";
            ctx.fillStyle = isDiscarded
                ? palette.discarded.bg
                : (isDark ? "rgba(208, 162, 21, 0.24)" : "rgba(208, 162, 21, 0.14)");
            drawRoundedBox(4, item.summary.top, canvasWidth - 8, item.summary.height, 3);

            ctx.fillStyle = isDiscarded ? palette.discarded.stroke : "#D0A215";
            let sIdx = 0;
            for (let y = item.summary.top + 2.5; y < item.summary.top + item.summary.height - 2; y += 3.5) {
                const rand = minimapPseudoRandom(item.rowIndex * 131 + sIdx++);
                const lineWidth = (canvasWidth - 16) * (0.4 + rand * 0.5);
                ctx.fillRect(8, y, lineWidth, 1.5);
            }
        }
    });
}

/**
 * Create an independent minimap controller bound to a scrollable message container
 */
function createMinimapController({ container, viewport, canvas, slider, scrollEl }) {
    if (!container || !viewport || !canvas || !scrollEl) return null;

    let isDragging = false;
    let justDragged = false;
    let dragStartY = 0;
    let scrollStartTop = 0;
    let currentCanvasOffset = 0;
    let rafId = null;
    let throttleTimer = null;
    let lastRenderTime = 0;

    /**
     * Synchronize viewport lens slider and background canvas with normalized scroll progress
     */
    function syncMinimapSlider() {
        if (!slider) return;

        const totalHeight = scrollEl.scrollHeight;
        const clientHeight = scrollEl.clientHeight;
        const viewportHeight = viewport.clientHeight;
        if (totalHeight <= 0 || viewportHeight <= 0) return;

        const sliderHeight = getMinimapSliderHeight(totalHeight, clientHeight, viewportHeight);
        slider.style.top = "0px";
        slider.style.height = `${sliderHeight}px`;

        const maxChatScroll = totalHeight - clientHeight;
        if (maxChatScroll <= 0) {
            currentCanvasOffset = 0;
            canvas.style.transform = "translateY(0px)";
            slider.style.transform = "translateY(0px)";
            return;
        }

        // Normalized scroll progress [0, 1]
        const scrollProgress = Math.max(0, Math.min(1, scrollEl.scrollTop / maxChatScroll));
        const contentMinimapHeight = totalHeight * MINIMAP_SCALE;

        // Parallax canvas scrolling when total scaled height exceeds viewport
        const canvasMaxScroll = Math.max(0, contentMinimapHeight - viewportHeight);
        currentCanvasOffset = scrollProgress * canvasMaxScroll;
        canvas.style.transform = `translateY(-${currentCanvasOffset}px)`;

        // Slider glides 1:1 like a native scrollbar thumb within the visible track
        const effectiveTrackHeight = Math.min(viewportHeight, contentMinimapHeight);
        const sliderMaxTravel = Math.max(0, effectiveTrackHeight - sliderHeight);
        const sliderTopInViewport = scrollProgress * sliderMaxTravel;

        slider.style.transform = `translateY(${sliderTopInViewport}px)`;
    }

    /**
     * Prepare & Measure: Initialize high-DPI canvas, collect DOM layout metrics, and sync slider
     */
    function renderMinimap() {
        if (window.getComputedStyle(container).display === "none") return;

        const viewportRect = viewport.getBoundingClientRect();
        if (viewportRect.height <= 0 || viewportRect.width <= 0) return;

        const totalHeight = scrollEl.scrollHeight;
        container.style.opacity = "1";
        container.style.pointerEvents = "auto";

        // Compute logical canvas dimensions and adapt for high-DPI displays
        const contentMinimapHeight = totalHeight * MINIMAP_SCALE;
        const canvasLogicalHeight = Math.max(viewportRect.height, contentMinimapHeight);
        const canvasLogicalWidth = viewportRect.width;
        const dpr = window.devicePixelRatio || 1;

        canvas.width = Math.round(canvasLogicalWidth * dpr);
        canvas.height = Math.round(canvasLogicalHeight * dpr);
        canvas.style.width = `${canvasLogicalWidth}px`;
        canvas.style.height = `${canvasLogicalHeight}px`;
        canvas.style.willChange = "transform";

        if (slider) {
            slider.style.top = "0px";
            slider.style.zIndex = "10";
            slider.style.willChange = "transform";
        }

        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, canvasLogicalWidth, canvasLogicalHeight);

        // Scan DOM to extract pure geometry and semantic type for each message row
        const scrollRect = scrollEl.getBoundingClientRect();
        const scrollTop = scrollEl.scrollTop;
        const items = [];

        scrollEl.querySelectorAll(".message-row").forEach((row, rowIndex) => {
            const bubble = row.querySelector(".user-bubble, .ai-bubble");
            if (!bubble) return;

            const bubbleRect = bubble.getBoundingClientRect();
            if (bubbleRect.height <= 0) return;

            const top = (bubbleRect.top - scrollRect.top + scrollTop) * MINIMAP_SCALE;
            const height = Math.max(7, bubbleRect.height * MINIMAP_SCALE);

            let type = "ai";
            if (row.classList.contains("is-discarded")) type = "discarded";
            else if (row.querySelector(".user-bubble")) type = "user";
            else if (row.querySelector(".merge-context-card")) type = "merge";
            const isSide = row.classList.contains("is-side-msg") && type !== "discarded";
            const branchGroup = row.dataset.branchGroup || "";

            const preBlocks = [];
            bubble.querySelectorAll("pre").forEach((pre) => {
                const preRect = pre.getBoundingClientRect();
                preBlocks.push({
                    top: (preRect.top - scrollRect.top + scrollTop) * MINIMAP_SCALE,
                    height: Math.max(5, preRect.height * MINIMAP_SCALE),
                });
            });

            const tableBlocks = [];
            bubble.querySelectorAll("table").forEach((table) => {
                const containerRect = (table.closest(".table-wrapper") || table).getBoundingClientRect();
                if (containerRect.height <= 0) return;

                const rows = [];
                table.querySelectorAll("tr").forEach((tr, trIndex) => {
                    const trRect = tr.getBoundingClientRect();
                    if (trRect.height <= 0) return;
                    rows.push({
                        top: (trRect.top - scrollRect.top + scrollTop) * MINIMAP_SCALE,
                        height: trRect.height * MINIMAP_SCALE,
                        cols: Math.max(1, Math.min(4, tr.children.length)),
                        isHeader: tr.parentElement?.tagName === "THEAD" || trIndex === 0,
                    });
                });

                tableBlocks.push({
                    top: (containerRect.top - scrollRect.top + scrollTop) * MINIMAP_SCALE,
                    height: Math.max(6, containerRect.height * MINIMAP_SCALE),
                    rows,
                });
            });

            const textRegions = [];
            const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT, {
                acceptNode(node) {
                    if (!node.nodeValue || !node.nodeValue.trim()) {
                        return NodeFilter.FILTER_REJECT;
                    }
                    const parent = node.parentElement;
                    if (!parent || parent.closest("pre, table, .code-copy-btn, .katex-mathml, script, style")) {
                        return NodeFilter.FILTER_REJECT;
                    }
                    return NodeFilter.FILTER_ACCEPT;
                },
            });

            const rawRects = [];
            const range = document.createRange();
            let textNode;
            while ((textNode = walker.nextNode())) {
                range.selectNodeContents(textNode);
                const r = range.getBoundingClientRect();
                if (r.height > 0 && r.width > 0) {
                    rawRects.push({
                        top: (r.top - scrollRect.top + scrollTop) * MINIMAP_SCALE,
                        bottom: (r.bottom - scrollRect.top + scrollTop) * MINIMAP_SCALE,
                        width: r.width * MINIMAP_SCALE,
                    });
                }
            }

            // Merge overlapping or adjacent inline text rects into paragraph regions
            rawRects.sort((a, b) => a.top - b.top);
            rawRects.forEach((r) => {
                const last = textRegions[textRegions.length - 1];
                if (last && r.top <= last.bottom + 1.5) {
                    last.bottom = Math.max(last.bottom, r.bottom);
                    last.width = Math.min(canvasLogicalWidth - 16, (last.width || 0) + r.width);
                } else {
                    textRegions.push({ top: r.top, bottom: r.bottom, width: r.width });
                }
            });

            let summary = null;
            const summaryBox = row.querySelector(".summary-box");
            if (summaryBox && !summaryBox.classList.contains("hidden")) {
                const sumRect = summaryBox.getBoundingClientRect();
                if (sumRect.height > 0) {
                    summary = {
                        top: (sumRect.top - scrollRect.top + scrollTop) * MINIMAP_SCALE,
                        height: Math.max(6, sumRect.height * MINIMAP_SCALE),
                    };
                }
            }

            items.push({ rowIndex, type, isSide, branchGroup, top, height, preBlocks, tableBlocks, textRegions, summary });
        });

        const isDark = document.documentElement.classList.contains("dark");
        drawMinimap(ctx, canvasLogicalWidth, isDark, items);
        syncMinimapSlider();
    }

    function scheduleMinimapRender() {
        const now = performance.now();
        const remaining = MINIMAP_THROTTLE_MS - (now - lastRenderTime);

        const queueRaf = () => {
            if (rafId !== null) return;
            rafId = requestAnimationFrame(() => {
                rafId = null;
                lastRenderTime = performance.now();
                renderMinimap();
            });
        };

        if (remaining <= 0) {
            if (throttleTimer !== null) {
                clearTimeout(throttleTimer);
                throttleTimer = null;
            }
            queueRaf();
        } else if (throttleTimer === null) {
            throttleTimer = setTimeout(() => {
                throttleTimer = null;
                queueRaf();
            }, remaining);
        }
    }

    // Click on minimap canvas to jump to that exact spot
    viewport.addEventListener("click", (e) => {
        if (e.target === slider || justDragged) return;

        const viewportRect = viewport.getBoundingClientRect();
        const clickYInViewport = e.clientY - viewportRect.top;
        const clickYOnCanvas = clickYInViewport + currentCanvasOffset;
        const targetScrollTop = clickYOnCanvas / MINIMAP_SCALE - scrollEl.clientHeight / 2;

        scrollEl.scrollTo({
            top: Math.max(0, targetScrollTop),
            behavior: "smooth",
        });
    });

    // Dragging lens slider (1:1 locked scrollbar behavior with parallax canvas)
    slider?.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        isDragging = true;
        justDragged = false;
        dragStartY = e.clientY;
        scrollStartTop = scrollEl.scrollTop;
        document.body.style.userSelect = "none";
    });

    window.addEventListener("mousemove", (e) => {
        if (!isDragging) return;

        const totalHeight = scrollEl.scrollHeight;
        const clientHeight = scrollEl.clientHeight;
        const viewportHeight = viewport.clientHeight;
        const maxChatScroll = totalHeight - clientHeight;
        if (maxChatScroll <= 0 || viewportHeight <= 0) return;

        const deltaY = e.clientY - dragStartY;
        if (Math.abs(deltaY) > 2) {
            justDragged = true;
        }

        const contentMinimapHeight = totalHeight * MINIMAP_SCALE;
        const sliderHeight = getMinimapSliderHeight(totalHeight, clientHeight, viewportHeight);
        const effectiveTrackHeight = Math.min(viewportHeight, contentMinimapHeight);
        const sliderMaxTravel = Math.max(1, effectiveTrackHeight - sliderHeight);

        // Map viewport drag distance directly to scroll progress
        const deltaScroll = (deltaY / sliderMaxTravel) * maxChatScroll;
        scrollEl.scrollTop = Math.max(0, Math.min(maxChatScroll, scrollStartTop + deltaScroll));
        syncMinimapSlider();
    });

    window.addEventListener("mouseup", () => {
        if (isDragging) {
            isDragging = false;
            document.body.style.userSelect = "";
            setTimeout(() => {
                justDragged = false;
            }, 0);
        }
    });

    scrollEl.addEventListener("scroll", syncMinimapSlider, { passive: true });
    scrollEl.addEventListener(
        "load",
        (e) => {
            if (e.target.tagName === "IMG") scheduleMinimapRender();
        },
        true
    );
    window.addEventListener("resize", scheduleMinimapRender);
    document.fonts?.ready?.then(() => scheduleMinimapRender());

    // Re-render minimap on message insertion, edit, stream update, summary toggle, or reset
    new MutationObserver(() => {
        scheduleMinimapRender();
    }).observe(scrollEl, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["class", "style"],
    });

    // Re-render minimap when container or viewport size changes
    if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => scheduleMinimapRender());
        ro.observe(scrollEl);
        ro.observe(viewport);
    }

    // Re-render minimap colors when dark/light mode or wallpaper class changes
    new MutationObserver(() => {
        scheduleMinimapRender();
    }).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
    });

    return { renderMinimap, scheduleMinimapRender, syncMinimapSlider };
}

// Initialize main chat minimap
createMinimapController({
    container: document.getElementById("chat-minimap"),
    viewport: document.getElementById("minimap-viewport"),
    canvas: document.getElementById("minimap-canvas"),
    slider: document.getElementById("minimap-slider"),
    scrollEl: chatBox,
});

const archiveMinimap = createMinimapController({
    container: document.getElementById("archive-minimap"),
    viewport: document.getElementById("archive-minimap-viewport"),
    canvas: document.getElementById("archive-minimap-canvas"),
    slider: document.getElementById("archive-minimap-slider"),
    scrollEl: document.getElementById("archive-content"),
});
