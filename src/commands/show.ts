import * as vscode from "vscode";
import axios from "axios";

import {
    Category,
    IProblemHint,
    IProblem,
    IQuickItemEx,
    ProblemState,
} from "../shared";
import { explorerNodeManager } from "../explorer/explorerNodeManager";
import { CodeforcesNode } from "../explorer/CodeforcesNode";
import { codeforcesExecutor } from "../codeforcesExecutor";
import { codeforcesPreviewProvider } from "../webview/codeforcesPreviewProvider";
import { csesExecutor } from "../csesExecutor";
import { Problem } from "../cph/types";
import { codeforcesProblemParser } from "../parsers/codeforcesProblemParser";
import { getCsesProblemUrl, getProblemUrl } from "../utils/urlUtils";
import { csesProblemParser } from "../parsers/csesProblemParser";
import { handleNewProblem } from "../cph/companion";
import { globalState } from "../globalState";
import { codeforcesChannel } from "../codeforcesChannel";

import { setCodeforcesHandle } from "./plugin";

interface CodeforcesProblemsetApiResponse {
    status: string;
    comment?: string;
    result?: {
        problems: Array<{
            contestId: number;
            index: string;
            name: string;
            rating?: number;
            tags: string[];
        }>;
        problemStatistics: Array<{
            contestId: number;
            index: string;
            solvedCount: number;
        }>;
    };
}

export interface ProblemIdSearchResult {
    problem?: IProblem;
    error?: string;
}

async function getProblemHints(
    contestId: number,
    index: string,
): Promise<IProblemHint[]> {
    try {
        const { data } = await axios.get<{
            hints?: IProblemHint[];
        }>(
            `https://leekcf-hinter-api.leekcf.workers.dev/v1/problems/${contestId}/${encodeURIComponent(index)}/hints`,
            {
                params: { client: "my-app/1.0" },
                timeout: 8000,
            },
        );
        return (data.hints ?? []).filter(
            (hint) =>
                typeof hint.content === "string" &&
                hint.content.trim().length > 0,
        );
    } catch (error) {
        codeforcesChannel.appendLine(
            `No hints available for ${contestId}${index}: ${error}`,
        );
        return [];
    }
}

export async function previewProblem(
    input: IProblem,
    isSideMode: boolean = false,
): Promise<void> {
    let html: string = "";
    if (input.platform === "cses") {
        const id = `cses:${input.contestId}`;
        html = globalState.getProblemHtml(id);
        if (html === null) {
            html = await csesExecutor.getProblem(input.contestId);
            globalState.setProblemHtml(id, html);
            codeforcesChannel.appendLine(
                `${input.name} CSES problem retrieved`,
            );
        }
        html = html.replaceAll(/src="\/file\/([^"]+)"/g, 'src="https://cses.fi/file/$1"');
    } else {
        const id = `${input.contestId}:${input.index}`;
        html = globalState.getProblemHtml(id);
        if (html === null) {
            html = await codeforcesExecutor.getProblem(
                input.contestId,
                input.index,
            );
            globalState.setProblemHtml(id, html);
            codeforcesChannel.appendLine(
                `${input.name} codeforces problem retrieved`,
            );
        }
    }
    if (html !== "") {
        let hints: IProblemHint[] = [];
        if (input.platform === "codeforces") {
            hints = await getProblemHints(input.contestId, input.index);
        }
        codeforcesPreviewProvider.show(html, input, isSideMode, hints);
    } else {
        vscode.env.openExternal(
            vscode.Uri.parse(
                `https://codeforces.com/contest/${input.contestId}/problem/${input.index}`,
            ),
        );
        codeforcesChannel.appendLine("Received empty html");
    }
}

export async function searchProblemById(
    rawProblemId: string,
): Promise<ProblemIdSearchResult> {
    const match = rawProblemId.trim().match(/^(\d+)([A-Za-z]+\d*)$/);
    if (!match) {
        return {
            error: "Enter a Codeforces problem ID such as 1958B or 1958A1.",
        };
    }

    const contestId = Number(match[1]);
    const index = match[2].toUpperCase();
    try {
        const { data } = await axios.get<CodeforcesProblemsetApiResponse>(
            "https://codeforces.com/api/problemset.problems",
            { timeout: 20000 },
        );
        if (data.status !== "OK" || !data.result) {
            throw new Error(data.comment || "Codeforces API returned no problems");
        }

        const problem = data.result.problems.find(
            (candidate) =>
                candidate.contestId === contestId &&
                candidate.index.toUpperCase() === index,
        );
        if (!problem) {
            return { error: `Codeforces problem ${contestId}${index} was not found.` };
        }

        const statistics = data.result.problemStatistics.find(
            (candidate) =>
                candidate.contestId === contestId &&
                candidate.index.toUpperCase() === index,
        );
        const id = `${contestId}:${problem.index}`;
        return {
            problem: {
                ...problem,
                id,
                isFavorite: Boolean(globalState.getFavorite()[id]),
                state: ProblemState.UNKNOWN,
                solvedCount: statistics?.solvedCount ?? 0,
                platform: "codeforces",
            },
        };
    } catch (error) {
        codeforcesChannel.appendLine(
            `Failed to search Codeforces problem ${contestId}${index}: ${error}`,
        );
        return {
            error: "Could not verify the problem with Codeforces. Check your connection and try again.",
        };
    }
}

export async function showJudge(node: CodeforcesNode, html: string) {
    let problem: Problem;
    if (node.platform === "cses") {
        problem = await csesProblemParser.parse(
            getCsesProblemUrl(node.contestId),
            html,
        );
    } else {
        problem = await codeforcesProblemParser.parse(
            getProblemUrl(node.contestId, node.index),
            html,
        );
    }
    if (problem) {
        handleNewProblem(problem, node, html);
    }
}

export async function addHandle(): Promise<void> {
    const handle = await vscode.window.showInputBox({
        placeHolder: "Enter your codeforces handle",
        prompt: "Enter your codeforces handle",
    });
    if (handle) {
        setCodeforcesHandle(handle);
        vscode.window.showInformationMessage(`Handle added: ${handle}`);
    }
}

export async function pickOne(): Promise<void> {
    const problems: CodeforcesNode[] = explorerNodeManager.getChildrenNodesById(
        Category.All,
    );
    const ratings = explorerNodeManager.getChildrenNodesById(Category.Rating);
    const ratingPick = vscode.window.createQuickPick<IQuickItemEx<string>>();
    ratingPick.placeholder = "Pick rating";
    ratingPick.items = [
        { label: "RANDOM", value: "RANDOM" },
        ...ratings.map((node: CodeforcesNode) => {
            return {
                label: node.name,
                value: node.name,
            };
        }),
    ];
    ratingPick.onDidAccept(() => {
        const choice = ratingPick.selectedItems[0];
        if (choice) {
            if (choice.value === "RANDOM") {
                const randomProblem: IProblem =
                    problems[Math.floor(Math.random() * problems.length)];
                previewProblem(randomProblem);
            } else {
                const filteredProblems = problems.filter(
                    (problem: IProblem) =>
                        problem.rating === parseInt(choice.value),
                );
                const randomProblem: IProblem =
                    filteredProblems[
                        Math.floor(Math.random() * filteredProblems.length)
                    ];
                previewProblem(randomProblem);
            }
        }
        ratingPick.hide();
    });
    ratingPick.show();
}

export async function searchProblem(): Promise<void> {
    const nodes = explorerNodeManager.getChildrenNodesById(Category.All);
    const allPicks = parseProblemsToPicks(nodes);

    const quickPick = vscode.window.createQuickPick<IQuickItemEx<IProblem>>();
    quickPick.placeholder = "Type to search problems...";
    quickPick.items = allPicks;

    quickPick.onDidChangeValue((searchText) => {
        quickPick.items = allPicks.filter(
            (item) =>
                item.label.toLowerCase().includes(searchText.toLowerCase()) ||
                (item.detail &&
                    item.detail
                        .toLowerCase()
                        .includes(searchText.toLowerCase())),
        );
    });

    quickPick.onDidAccept(() => {
        const choice = quickPick.selectedItems[0];
        if (choice) {
            previewProblem(choice.value);
        }
        quickPick.hide();
    });

    quickPick.show();
}

export async function searchContest(): Promise<void> {
    const contestNodes = explorerNodeManager.getChildrenNodesById(
        Category.PastContests,
    );
    const choice: IQuickItemEx<string> | undefined =
        await vscode.window.showQuickPick(parseContestsToPicks(contestNodes), {
            matchOnDetail: true,
            placeHolder: "Search for a contest",
        });
    if (!choice) {
        return;
    }
    explorerNodeManager.revealNode(`${Category.PastContests}#${choice.value}`);
}

function parseProblemsToPicks(
    p: CodeforcesNode[],
): Array<IQuickItemEx<IProblem>> {
    const picks: Array<IQuickItemEx<IProblem>> = p.map((problem: IProblem) =>
        Object.assign(
            {},
            {
                label: `${parseProblemDecorator(problem.state)}${problem.contestId}${problem.index} ${problem.name}`,
                description: "",
                detail: `Solved count: ${problem.solvedCount}, Rating : ${problem.rating ? problem.rating : "UNKNOWN"}`,
                value: problem,
            },
        ),
    );
    return picks;
}

function parseContestsToPicks(contests: CodeforcesNode[]) {
    const picks: Array<IQuickItemEx<string>> = contests.map((contest) => {
        const name = contest.id.split("#")[1];
        return Object.assign(
            {},
            {
                label: name,
                description: "",
                value: name,
            },
        );
    });
    return picks;
}

function parseProblemDecorator(state: ProblemState): string {
    switch (state) {
        case ProblemState.ACCEPTED:
            return "$(check) ";
        case ProblemState.WRONG_ANSWER:
        case ProblemState.PARTIAL:
            return "$(x) ";
        default:
            return "";
    }
}
