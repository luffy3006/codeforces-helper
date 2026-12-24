import http from "http";
import * as fs from "fs";
import path from "path";
import { writeFileSync, readFileSync, existsSync } from "fs";

import * as vscode from "vscode";

import { judgeViewProvider } from "../webview/judgeViewProvider";
import { CodeforcesNode } from "../explorer/CodeforcesNode";
import { IDescriptionConfiguration, IProblem } from "../shared";
import { codeforcesPreviewProvider } from "../webview/codeforcesPreviewProvider";
import { getDescriptionConfiguration } from "../utils/settingUtils";
import { codeforcesChannel } from "../codeforcesChannel";
import { globalState } from "../globalState";

import { words_in_text } from "./utilsPure";
import { getProblemName } from "./submit";
import {
    getDefaultLangPref,
    useShortCodeForcesName,
    getMenuChoices,
    getDefaultLanguageTemplateFileLocation,
    getCsesLanguageId,
} from "./preferences";
import { getLanguageId } from "./preferences";
import { isCodeforcesUrl, randomId } from "./utils";
import { saveProblem } from "./parser";
import { CphCsesSubmitResponse, CphEmptyResponse, CphSubmitResponse, Problem } from "./types";
import config from "./config";
import { codeforcesTreeDataProvider } from "../explorer/codeforcesTreeDataProvider";


const emptyResponse: CphEmptyResponse = { empty: true };
let savedResponse: CphEmptyResponse | CphSubmitResponse | CphCsesSubmitResponse = emptyResponse;

export const getProblemFileName = (problem: Problem, ext: string) => {
    if (isCodeforcesUrl(new URL(problem.url)) && useShortCodeForcesName()) {
        return `${getProblemName(problem.url)}.${ext}`;
    } else {
        const words = words_in_text(problem.name);
        if (words === null) {
            return `${problem.name.replace(/\W+/g, "_")}.${ext}`;
        } else {
            return `${words.join("_")}.${ext}`;
        }
    }
};

export const submitProblem = async (problem: Problem) => {
    const srcPath = problem.srcPath;
    const problemName = getProblemName(problem.url);
    const sourceCode = fs.readFileSync(srcPath).toString();
    const languageId = getLanguageId(problem.srcPath);
    judgeViewProvider.extensionToJudgeViewMessage({
        command: "waiting-for-submit",
    });
    savedResponse = {
        empty: false,
        url: problem.url,
        problemName,
        sourceCode,
        languageId,
    };
};

export const submitCsesProblem = async (problem: Problem) => {
    const srcPath = problem.srcPath;
    const languageId = getCsesLanguageId(srcPath);
    const sourceCode = fs.readFileSync(srcPath).toString();
    savedResponse = {
        empty: false,
        url: problem.url,
        languageId,
        sourceCode,
        fileName: path.basename(srcPath)
    };
};

const isAllowedCompanionOrigin = (origin: string): boolean => {
    if (
        origin === "https://codeforces.com" ||
        origin === "https://www.codeforces.com"
    ) {
        return true;
    }

    try {
        const url = new URL(origin);
        return (
            (url.protocol === "chrome-extension:" &&
                /^[a-p]{32}$/.test(url.hostname)) ||
            (url.protocol === "moz-extension:" &&
                /^[0-9a-f-]+$/i.test(url.hostname))
        );
    } catch {
        return false;
    }
};

export const setupCompanionServer = () => {
    try {
        const server = http.createServer((req, res) => {
            const origin = req.headers.origin;
            if (origin && !isAllowedCompanionOrigin(origin)) {
                res.writeHead(403);
                res.end();
                return;
            }
            if (origin) {
                res.setHeader("Access-Control-Allow-Origin", origin);
                res.setHeader("Vary", "Origin");
            }
            res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            res.setHeader(
                "Access-Control-Allow-Headers",
                "Content-Type, cph-submit, cph-url",
            );

            if (req.method === "OPTIONS") {
                res.writeHead(204);
                res.end();
                return;
            }

            const { headers } = req;
            const isSubmitRequest = headers["cph-submit"] === "true";
            let rawProblem = "";
            let csesData = "";

            req.on("data", (chunk) => {
                if (!isSubmitRequest) {
                    rawProblem += chunk;
                } else {
                    csesData += chunk;
                }
            });

            req.on("end", () => {
                try {
                    if (rawProblem !== "") {
                        const problem: Problem = JSON.parse(rawProblem);
                        handleNewProblem(problem);
                    }
                } catch (e) {
                    vscode.window.showErrorMessage(
                        `Error parsing problem from companion "${e}. Raw problem: '${rawProblem}'"`,
                    );
                }

                if (csesData !== "") {
                    handleCsesStatusData(csesData);
                }

                const requestedUrl = headers["cph-url"];
                const matchesRequestedUrl =
                    requestedUrl === undefined ||
                    (typeof requestedUrl === "string" &&
                        (savedResponse.empty ||
                            ("url" in savedResponse &&
                                sameProblemUrl(
                                    savedResponse.url,
                                    requestedUrl,
                                ))));
                const response =
                    isSubmitRequest && !matchesRequestedUrl
                        ? emptyResponse
                        : savedResponse;

                res.write(JSON.stringify(response));

                if (isSubmitRequest && matchesRequestedUrl) {
                    if (savedResponse.empty !== true) {
                        judgeViewProvider.extensionToJudgeViewMessage({
                            command: "submit-finished",
                        });
                    }
                    savedResponse = emptyResponse;
                }

                res.end();
            });
        });
        server.listen(config.port, "127.0.0.1");
        server.on("error", (err) => {
            vscode.window.showErrorMessage(
                `Are multiple VSCode windows open? CPH will work on the first opened window. CPH server encountered an error: "${err.message}" , companion may not work.`,
            );
        });
        return server;
    } catch (e) {
        codeforcesChannel.appendLine(`Companion server error: ${e}`);
    }
};

const sameProblemUrl = (left: string, right: string): boolean => {
    try {
        const leftUrl = new URL(left);
        const rightUrl = new URL(right);
        return (
            ["codeforces.com", "www.codeforces.com"].includes(
                leftUrl.hostname,
            ) &&
            ["codeforces.com", "www.codeforces.com"].includes(
                rightUrl.hostname,
            ) &&
            leftUrl.pathname.replace(/\/+$/, "") ===
                rightUrl.pathname.replace(/\/+$/, "")
        );
    } catch {
        return false;
    }
};

/** Handle the `problem` sent by Competitive Companion, such as showing the webview, opening an editor, managing layout etc. */
export const handleNewProblem = async (
    problem: Problem,
    node?: CodeforcesNode,
    html?: string,
): Promise<void> => {
    // If webview may be focused, close it, to prevent layout bug.
    if (vscode.window.activeTextEditor === undefined) {
        judgeViewProvider.extensionToJudgeViewMessage({
            command: "new-problem",
            problem: undefined,
        });
    }
    const folder = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
    if (folder === undefined) {
        vscode.window.showInformationMessage("Please open a folder first.");
        return;
    }
    const defaultLanguage = getDefaultLangPref();
    let extn: string;

    if (defaultLanguage === null) {
        const allChoices = new Set(Object.keys(config.extensions));
        const userChoices = getMenuChoices();
        const choices = userChoices.filter((x) => allChoices.has(x));
        const selected = await vscode.window.showQuickPick(choices);
        if (!selected) {
            vscode.window.showInformationMessage(
                "Aborted creation of new file",
            );
            return;
        }
        // @ts-ignore
        extn = config.extensions[selected];
    } else {
        //@ts-ignore
        extn = config.extensions[defaultLanguage];
    }
    const problemFileName = getProblemFileName(problem, extn);
    const srcPath = path.join(folder, problemFileName);

    // Add fields absent in competitive companion.
    problem.srcPath = srcPath;
    problem.tests = problem.tests.map((testcase) => ({
        ...testcase,
        id: randomId(),
    }));
    if (!existsSync(srcPath)) {
        writeFileSync(srcPath, "");
    }
    saveProblem(srcPath, problem);
    const doc = await vscode.workspace.openTextDocument(srcPath);

    if (defaultLanguage) {
        const templateLocation = getDefaultLanguageTemplateFileLocation();
        if (templateLocation !== null) {
            const templateExists = existsSync(templateLocation);
            if (!templateExists) {
                vscode.window.showErrorMessage(
                    `Template file does not exist: ${templateLocation}`,
                );
            } else {
                let templateContents =
                    readFileSync(templateLocation).toString();

                if (extn === "java") {
                    const className = path.basename(problemFileName, ".java");
                    templateContents = templateContents.replace(
                        "CLASS_NAME",
                        className,
                    );
                }
                writeFileSync(srcPath, templateContents);
            }
        }
    }

    await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    const descriptionConfig: IDescriptionConfiguration =
        getDescriptionConfiguration();
    if (descriptionConfig.showInWebview && html && node) {
        showDescriptionView(html, node.data);
    }
    judgeViewProvider.extensionToJudgeViewMessage({
        command: "new-problem",
        problem,
    });
};

export const handleCsesStatusData = async (data: string) => {
    try {
        const { csesStatus } = JSON.parse(data) as { csesStatus: Record<string, boolean> };
        if(!csesStatus) {
            return;
        }
        const updated = await globalState.setCsesStatus(csesStatus);
        if(updated) {
            await codeforcesTreeDataProvider.refresh();
        }
    } catch (error) {
        codeforcesChannel.appendLine(`Failed to save cses status data: ${error}`);
    }
};

async function showDescriptionView(
    html: string,
    problem: IProblem,
): Promise<void> {
    codeforcesPreviewProvider.show(html, problem, true);
}
