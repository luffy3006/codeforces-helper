import * as os from "os";

import { commands, ViewColumn } from "vscode";
import * as vscode from "vscode";
import _ from "lodash";
import hljs from "highlight.js";

import {
    Category,
    IDescription,
    IProblemHint,
    IProblem,
    IWebViewMessage,
} from "../shared";
import type { ProblemIdSearchResult } from "../commands/show";
import { codeforcesChannel } from "../codeforcesChannel";
import { globalState } from "../globalState";
import { getSolutions } from "../commands/solutions";
import { CodeforcesNode } from "../explorer/CodeforcesNode";
import { explorerNodeManager } from "../explorer/explorerNodeManager";
import {
    parseCodeforcesDescription,
    parseCsesDescription,
} from "../parsers/htmlParser";
import { solutionStore } from "../services/solutionStore";

import { markdownEngine } from "./markdownEngine";
import {
    ICodeforcesWebviewOption,
    CodeforcesWebview,
} from "./codeforcesWebview";

class CodeforcesPreviewProvider extends CodeforcesWebview {
    protected readonly viewType: string = "codeforces.preview";
    private node!: IProblem;
    private problemHtml!: string;
    private description!: IDescription;
    private sideMode: boolean = false;
    private hints: IProblemHint[] = [];

    public isSideMode(): boolean {
        return this.sideMode;
    }

    public show(
        descString: string,
        node: IProblem,
        isSideMode: boolean = false,
        hints: IProblemHint[] = [],
    ): void {
        this.problemHtml = descString;
        this.description = this.parseDescription(descString, node);
        this.node = node;
        this.sideMode = isSideMode;
        this.hints = hints;
        this.showWebviewInternal();
    }

    protected getWebviewOption(): ICodeforcesWebviewOption {
        if (!this.sideMode) {
            return {
                title: `${this.node.name}: Preview`,
                viewColumn: ViewColumn.One,
            };
        } else {
            return {
                title: "Description",
                viewColumn: ViewColumn.Two,
                preserveFocus: true,
            };
        }
    }

    protected getWebviewContent(): string {
        const webview = this.panel?.webview;
        if (!webview) {
            codeforcesChannel.appendLine("webview is undefined");
            return "";
        }
        const styles: string = [
            markdownEngine.getStyles(webview),
            this.getStyles(),
        ].join("\n");
        const scripts: string = this.getScripts();

        const button: { element: string; script: string; style: string } = {
            element: `<button id="solve">Code Now</button>`,
            script: `const button = document.getElementById('solve');
                    button.onclick = () => vscode.postMessage({
                        command: 'ShowProblem',
                    });`,
            style: `<style>
                #solve {
                    position: fixed;
                    bottom: 1rem;
                    right: 1rem;
                    border: 0;
                    margin: 1rem 0;
                    min-height: 48px;
                    padding: 0.75rem 1.5rem;
                    border-radius: 8px;
                    color: white;
                    background-color: var(--vscode-button-background);
                    font: inherit;
                    font-size: 1rem;
                    font-weight: 600;
                    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
                    cursor: pointer;
                    transition: background-color 120ms ease, transform 120ms ease;
                }
                #solve:hover {
                    background-color: var(--vscode-button-hoverBackground);
                    transform: translateY(-1px);
                }
                #solve:active {
                    border: 0;
                    transform: translateY(0);
                }
                #solve:focus-visible {
                    outline: 2px solid var(--vscode-focusBorder);
                    outline-offset: 3px;
                }
                </style>`,
        };
        const { title, url, rating, body, timeLimit, memoryLimit } =
            this.description;

        const head: string = `
            <h1 class="problem-title">
                <a href="${url}" target="_blank">${title}</a>
            </h1>
        `;

        const contest: string = `
            <p><strong>Contest:</strong> 
                <a href="https://codeforces.com/contest/${this.node.contestId}" target="_blank">
                    ${this.node.contestName}
                </a>
            </p>
        `;

        const info: string = `
            <p><strong>Rating:</strong> ${rating}</p>
        `;

        const time: string = `
            <p><strong>Time limit per test:</strong> ${timeLimit}</p>
        `;

        const memory: string = `
            <p><strong>Memory limit per test:</strong> ${memoryLimit}</p>
        `;

        const tags: string =
            this.description.tags.length > 0
                ? [
                      `<details>`,
                      `<summary><strong>Tags</strong></summary>`,
                      `<div style="display: flex; flex-wrap: wrap; gap: 0.5em; margin-top: 0.5em;">`,
                      this.description.tags
                          .map(
                              (t: string) =>
                                  `<span style="cursor: pointer"><a onclick="onTagClick('${_.startCase(t)}')"><code>${_.startCase(t)}</code></a></span>`,
                          )
                          .join("\n"),
                      `</div>`,
                      `</details>`,
                  ].join("\n")
                : "";

        const solutions = `
            <details id="solutions-panel">
                <summary><strong>Solutions</strong></summary>
                <div class="solution-viewer">
                    <div class="solution-toolbar">
                        ${this.getJianglySolutionLink()}
                        <span id="solution-source"></span>
                        <button id="solution-retry" type="button" hidden>Retry</button>
                    </div>
                    <p id="solution-status" role="status" aria-live="polite">
                        Open this section to load the solution from your CP-31 repository.
                    </p>
                    <pre id="solution-code-container" hidden><code id="solution-code" class="language-cpp"></code></pre>
                </div>
            </details>
        `;
        const hints: string =
            this.hints.length > 0
                ? [
                      `<section class="problem-hints">`,
                      `<h2>Hints</h2>`,
                      ...this.hints.map(
                          (hint, index) =>
                              `<details><summary>Hint ${hint.level || index + 1}</summary>${markdownEngine.render(hint.content)}</details>`,
                      ),
                      `</section>`,
                  ].join("\n")
                : "";
        const problemSearch = `
            <form id="problem-search" role="search">
                <input id="problem-search-id" type="search" placeholder="Search Codeforces ID (e.g. 1958B)" aria-label="Codeforces problem ID" autocomplete="off" />
                <button type="submit">Open Problem</button>
                <span id="problem-search-status" role="status" aria-live="polite"></span>
            </form>
            <style>
                #problem-search { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:0 0 1.25rem; }
                #problem-search input { min-width:180px; flex:1; padding:8px 10px; color:var(--vscode-input-foreground); background:var(--vscode-input-background); border:1px solid var(--vscode-input-border, transparent); border-radius:4px; font:inherit; }
                #problem-search button { padding:8px 12px; color:var(--vscode-button-foreground); background:var(--vscode-button-background); border:0; border-radius:4px; font:inherit; cursor:pointer; }
                #problem-search button:hover { background:var(--vscode-button-hoverBackground); }
                #problem-search-status { flex-basis:100%; color:var(--vscode-errorForeground); }
                .problem-hints { margin:1.5rem 0; }
                .problem-hints details { margin:0.5rem 0; padding:0.75rem; border:1px solid var(--vscode-panel-border); border-radius:6px; }
                .problem-hints summary { cursor:pointer; font-weight:600; }
                #solutions-panel { margin:1.25rem 0; }
                #solutions-panel > summary { cursor:pointer; font-size:1.1em; }
                .solution-viewer { margin-top:0.75rem; }
                .solution-toolbar { display:flex; align-items:center; justify-content:space-between; gap:12px; color:var(--vscode-descriptionForeground); font-size:0.9em; }
                #solution-retry { padding:5px 10px; color:var(--vscode-button-foreground); background:var(--vscode-button-background); border:0; border-radius:4px; cursor:pointer; }
                .jiangly-solution-link { margin-right:auto; }
                #solution-status { color:var(--vscode-descriptionForeground); }
                #solution-code-container { max-height:70vh; overflow:auto; padding:1rem; border:1px solid var(--vscode-panel-border); border-radius:6px; background:var(--vscode-textCodeBlock-background); }
                #solution-code { font-family:var(--vscode-editor-font-family, monospace); font-size:var(--vscode-editor-font-size, 13px); white-space:pre; }
                .hljs-keyword, .hljs-type, .hljs-built_in { color:var(--vscode-symbolIcon-classForeground, #569cd6); }
                .hljs-string, .hljs-char { color:var(--vscode-debugTokenExpression-string, #ce9178); }
                .hljs-number, .hljs-literal { color:var(--vscode-debugTokenExpression-number, #b5cea8); }
                .hljs-comment { color:var(--vscode-descriptionForeground); font-style:italic; }
                .hljs-title, .hljs-function { color:var(--vscode-symbolIcon-functionForeground, #dcdcaa); }
            </style>
        `;
        return `
            <!DOCTYPE html>
            <html>
            <head>
                <meta http-equiv="Content-Security-Policy" content="
                    default-src 'none'; 
                    img-src ${webview.cspSource} https: data:; 
                    script-src ${webview.cspSource} 'unsafe-inline' 'unsafe-eval'; 
                    style-src ${webview.cspSource} 'unsafe-inline' https://*.vscode-cdn.net https://cdnjs.cloudflare.com https://katex.org; 
                    font-src ${webview.cspSource} https://*.vscode-cdn.net https://cdnjs.cloudflare.com https://katex.org data:;
                ">
                ${styles}
                ${!this.sideMode ? button.style : ""}
                ${button.style}
                ${scripts}
            </head>
            <body>
                ${problemSearch}
                ${head}
                ${this.node.contestName ? contest : ""}
                ${rating.length > 0 ? info : ""}
                ${timeLimit === "" ? "" : time}
                ${memoryLimit === "" ? "" : memory}
                ${tags}
                ${solutions}
                ${hints}
                <div class="section-title">Description</div>
                ${body}
                ${!this.sideMode ? button.element : ""}
                <script>
                    const vscode = acquireVsCodeApi();
                    ${!this.sideMode ? button.script : ""}
                    const solutionsPanel = document.getElementById("solutions-panel");
                    const solutionStatus = document.getElementById("solution-status");
                    const solutionCodeContainer = document.getElementById("solution-code-container");
                    const solutionCode = document.getElementById("solution-code");
                    const solutionSource = document.getElementById("solution-source");
                    const solutionRetry = document.getElementById("solution-retry");
                    let solutionRequested = false;
                    const loadSolution = () => {
                        solutionRequested = true;
                        solutionStatus.textContent = "Loading local solution…";
                        solutionSource.textContent = "";
                        solutionCodeContainer.hidden = true;
                        solutionRetry.hidden = true;
                        vscode.postMessage({ command: "LoadLocalSolution" });
                    };
                    solutionsPanel.addEventListener("toggle", () => {
                        if (solutionsPanel.open && !solutionRequested) {
                            loadSolution();
                        }
                    });
                    solutionRetry.addEventListener("click", loadSolution);
                    window.addEventListener("message", (event) => {
                        if (event.data.command !== "LocalSolutionResult") {
                            return;
                        }
                        if (event.data.error) {
                            solutionStatus.textContent = event.data.error;
                            solutionRetry.hidden = false;
                            return;
                        }
                        if (!event.data.code) {
                            solutionStatus.textContent = "No solution found in my repository for this problem.";
                            solutionRetry.hidden = false;
                            return;
                        }
                        solutionCode.innerHTML = event.data.highlightedCode;
                        solutionSource.textContent = event.data.source || "CP-31 GitHub repository";
                        solutionStatus.textContent = "";
                        solutionRetry.hidden = true;
                        solutionCodeContainer.hidden = false;
                    });
                    const problemSearchForm = document.getElementById("problem-search");
                    const problemSearchInput = document.getElementById("problem-search-id");
                    const problemSearchStatus = document.getElementById("problem-search-status");
                    problemSearchForm.addEventListener("submit", (event) => {
                        event.preventDefault();
                        const problemId = problemSearchInput.value.trim();
                        if (!problemId) {
                            problemSearchStatus.textContent = "Enter a problem ID first.";
                            return;
                        }
                        problemSearchStatus.textContent = "Searching Codeforces…";
                        vscode.postMessage({ command: "SearchProblemById", problemId });
                    });
                    window.addEventListener("message", (event) => {
                        if (event.data.command === "SearchProblemByIdResult") {
                            problemSearchStatus.textContent = event.data.message;
                        }
                    });
                    document.addEventListener("DOMContentLoaded", function () {
                        const mathElements = document.getElementsByClassName("math");
                        const macros = {};
                        for (let element of mathElements) {
                            katex.render(element.textContent, element, {
                                displayMode: element.classList.contains("math-display"),
                                throwOnError: false,
                                globalGroup: true,
                                macros,
                            });
                        }
                        if (window.renderMathInElement) {
                            renderMathInElement(document.body, {
                                delimiters: [
                                    { left: "$$$$$$", right: "$$$$$$", display: true },
                                    { left: "$$$", right: "$$$", display: false },
                                    { left: "$$", right: "$$", display: true },
                                    { left: "$", right: "$", display: false }
                                ]
                            });
                        }
                        document.querySelectorAll(".input, .output").forEach((block, index) => {
                            const titleDiv = block.querySelector(".title");
                            const codeBlock = block.querySelector("pre code");

                            if (titleDiv && codeBlock) {
                                const copyButton = document.createElement("button");
                                copyButton.textContent = "Copy";
                                copyButton.classList.add("input-output-copier");
                                
                                const uniqueId = "copy-target-" + index;
                                codeBlock.setAttribute("id", uniqueId);
                                copyButton.setAttribute("data-clipboard-target", "#" + uniqueId);

                                titleDiv.appendChild(copyButton);
                            }
                        });
                        const clipboard = new ClipboardJS('.input-output-copier');
                        clipboard.on('success', function (e) {
                            e.clearSelection();
                        });
                        clipboard.on('error', function () {
                            console.error('Error copying text.');
                        });
                    });
                    function onTagClick(tag) {
                        vscode.postMessage({ command: 'TagClick', tag });
                    }
                </script>
            </body>
            </html>
        `;
    }

    protected onDidDisposeWebview(): void {
        super.onDidDisposeWebview();
        this.sideMode = false;
    }

    protected async onDidReceiveMessage(
        message: IWebViewMessage,
    ): Promise<void> {
        codeforcesChannel.appendLine("Message received");
        switch (message.command) {
            case "ShowProblem": {
                await commands.executeCommand(
                    "codeforces.showProblem",
                    this.node,
                    this.problemHtml,
                );
                break;
            }
            case "TagClick": {
                explorerNodeManager.revealNode(
                    `${Category.Tag}#${message.tag}`,
                );
                break;
            }
            case "LoadLocalSolution": {
                if (this.node.platform !== "codeforces") {
                    this.panel?.webview.postMessage({
                        command: "LocalSolutionResult",
                        error: "CP-31 solutions are available for Codeforces problems only.",
                    });
                    break;
                }
                try {
                    const solution =
                        await solutionStore.getRawCppSolution(
                            this.node.contestId,
                            this.node.index,
                            this.node.name,
                        );
                    this.panel?.webview.postMessage({
                        command: "LocalSolutionResult",
                        code: solution?.code ?? "",
                        highlightedCode: solution
                            ? hljs.highlight(solution.code, {
                                  language: "cpp",
                                  ignoreIllegals: true,
                              }).value
                            : "",
                        source: solution?.source,
                        status: solutionStore.isReady()
                              ? `Local archive ready (${solutionStore.getSolutionCount()} files)`
                              : "Local archive is unavailable",
                    });
                } catch (error) {
                    codeforcesChannel.appendLine(
                        `Failed to read local CP-31 solution for ${this.node.contestId}${this.node.index}: ${error}`,
                    );
                    this.panel?.webview.postMessage({
                        command: "LocalSolutionResult",
                        error: "Could not read the CP-31 solutions bundled with the extension. Reinstall the extension and try again.",
                    });
                }
                break;
            }
            case "SearchProblemById": {
                try {
                    const searchResult =
                        await commands.executeCommand<ProblemIdSearchResult>(
                            "codeforces.searchProblemById",
                            message.problemId ?? "",
                        );
                    if (searchResult?.problem) {
                        await commands.executeCommand(
                            "codeforces.previewProblem",
                            new CodeforcesNode(searchResult.problem),
                        );
                        break;
                    }

                    this.panel?.webview.postMessage({
                        command: "SearchProblemByIdResult",
                        message:
                            searchResult?.error ??
                            "Could not find that Codeforces problem.",
                    });
                } catch (error) {
                    codeforcesChannel.appendLine(
                        `Problem ID search failed: ${error}`,
                    );
                    this.panel?.webview.postMessage({
                        command: "SearchProblemByIdResult",
                        message:
                            "Problem search failed unexpectedly. See the Codeforces output channel for details.",
                    });
                }
                break;
            }
        }
    }

    private getJianglySolutionLink(): string {
        if (this.node.platform !== "codeforces") {
            return "";
        }
        const submission = getSolutions(
            `${this.node.contestId}:${this.node.index}`,
        ).find((solution) => solution.username.toLowerCase() === "jiangly");
        const url = submission
            ? `https://codeforces.com/contest/${submission.contestId}/submission/${submission.submissionId}`
            : `https://codeforces.com/contest/${this.node.contestId}/status/${encodeURIComponent(this.node.index)}/participant/jiangly`;
        return `<a class="jiangly-solution-link" href="${url}" target="_blank" rel="noopener noreferrer">Jiangly solution (Codeforces link)</a>`;
    }

    public getStyles(): string {
        let styles: vscode.Uri[] = [];
        try {
            const stylePaths: string[] = ["katex.min.css", "style.css"];
            styles = stylePaths.map((p: string) => {
                const onDiskPath = vscode.Uri.joinPath(
                    globalState.getExtensionUri(),
                    "public",
                    "styles",
                    p,
                );
                return this.panel
                    ? this.panel.webview.asWebviewUri(onDiskPath)
                    : onDiskPath;
            });
        } catch (error) {
            codeforcesChannel.appendLine(
                "[Error] Fail to load codeforces preview styles.",
            );
        }
        return styles
            .map(
                (style: vscode.Uri) =>
                    `<link rel="stylesheet" type="text/css" href="${style}">`,
            )
            .join(os.EOL);
    }

    public getScripts() {
        let scripts: vscode.Uri[] = [];
        try {
            const scriptPaths = [
                "katex.min.js",
                "auto-render.min.js",
                "clipboard.min.js",
            ];
            scripts = scriptPaths.map((p: string) => {
                const onDiskPath = vscode.Uri.joinPath(
                    globalState.getExtensionUri(),
                    "public",
                    "scripts",
                    p,
                );
                return this.panel
                    ? this.panel.webview.asWebviewUri(onDiskPath)
                    : onDiskPath;
            });
        } catch (error) {
            codeforcesChannel.appendLine(
                "[Error] Fail to load codeforces preview scripts.",
            );
        }
        return scripts
            .map(
                (script: vscode.Uri) =>
                    `<script src="${script.toString()}"></script>`,
            )
            .join(os.EOL);
    }

    // private async hideSideBar(): Promise<void> {
    //     await commands.executeCommand("workbench.action.focusSideBar");
    //     await commands.executeCommand("workbench.action.toggleSidebarVisibility");
    // }

    private parseDescription(html: string, problem: IProblem): IDescription {
        if (problem.platform === "cses") {
            return parseCsesDescription(html, problem);
        }
        return parseCodeforcesDescription(html, problem);
    }
}

export const codeforcesPreviewProvider: CodeforcesPreviewProvider =
    new CodeforcesPreviewProvider();
