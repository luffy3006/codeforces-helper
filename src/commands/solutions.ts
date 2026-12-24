import axios from "axios";

import { globalState } from "../globalState";
import { CodeforcesSolution } from "../shared";
import { sleep } from "../utils/osUtils";
import { getSolutionHandles } from "../utils/settingUtils";
import { codeforcesChannel } from "../codeforcesChannel";

const fallbackSolutionCache = new Map<
    string,
    { solution: CodeforcesSolution | undefined; cachedAt: number }
>();
const FALLBACK_CACHE_TTL = 30 * 60 * 1000;

async function getHandleSolutions(username: string) {
    try {
        const result: Record<string, CodeforcesSolution> = {};
        const { data: handleDetails }: any = await axios.get(
            `https://codeforces.com/api/user.status?handle=${username}`,
        );
        for (const submission of handleDetails.result) {
            if (submission.verdict !== "OK") {
                continue;
            }
            const { contestId, index } = submission.problem;
            const submissionId = submission.id;
            const timeSubmitted = submission.creationTimeSeconds;
            const problemId = `${contestId}:${index}`;
            if (
                !result[problemId] ||
                (result[problemId] &&
                    result[problemId].timeSubmitted < timeSubmitted)
            ) {
                result[problemId] = {
                    username,
                    contestId,
                    index,
                    submissionId,
                    timeSubmitted,
                };
            }
        }
        return result;
    } catch (error) {
        throw new Error(`Failed to get ${username} solutions: ${error}`);
    }
}

export async function saveSolutionDetails() {
    const handles = getSolutionHandles();
    const solutionDetails: Record<string, CodeforcesSolution[]> = {};
    try {
        for (const handle of handles) {
            const solutionMap = await getHandleSolutions(handle);
            for (const [id, solution] of Object.entries(solutionMap)) {
                if (!solutionDetails[id]) {
                    solutionDetails[id] = [];
                }
                solutionDetails[id].push(solution);
            }
            codeforcesChannel.appendLine(
                `Collected solution details of ${handle}`,
            );
            await sleep(1000);
        }
        await globalState.setSolutionDetails(solutionDetails);
    } catch (error) {
        codeforcesChannel.appendLine(`Failed to collect solutions: ${error}`);
    }
}

export function getSolutions(problemId: string): CodeforcesSolution[] {
    const solutionDetails = globalState.getSolutionDetails();
    if (!solutionDetails || !solutionDetails[problemId]) {
        return [];
    }
    const priority = (username: string) => {
        switch (username.toLowerCase()) {
            case "jiangly":
                return 0;
            case "dominator":
            case "dominater069":
                return 1;
            default:
                return 2;
        }
    };
    return [...solutionDetails[problemId]].sort(
        (left, right) =>
            priority(left.username) - priority(right.username) ||
            right.timeSubmitted - left.timeSubmitted,
    );
}

export async function getFallbackCppSolution(
    contestId: number,
    index: string,
): Promise<CodeforcesSolution | undefined> {
    const problemId = `${contestId}:${index}`;
    const cached = fallbackSolutionCache.get(problemId);
    if (cached && Date.now() - cached.cachedAt < FALLBACK_CACHE_TTL) {
        return cached.solution;
    }

    try {
        const { data } = await axios.get<{
            status: string;
            comment?: string;
            result?: Array<{
                id: number;
                contestId: number;
                creationTimeSeconds: number;
                problem: { contestId: number; index: string };
                programmingLanguage: string;
                verdict?: string;
                author: { members: Array<{ handle: string }> };
            }>;
        }>("https://codeforces.com/api/contest.status", {
            params: { contestId, from: 1, count: 1000 },
            timeout: 15000,
        });

        if (data.status !== "OK" || !data.result) {
            throw new Error(data.comment || "Codeforces API returned no submissions");
        }

        const submission = data.result.find(
            (candidate) =>
                candidate.problem.contestId === contestId &&
                candidate.problem.index.toUpperCase() === index.toUpperCase() &&
                candidate.verdict === "OK" &&
                /c\+\+|cpp/i.test(candidate.programmingLanguage),
        );
        const solution = submission
            ? {
                  username: submission.author.members[0]?.handle ?? "Codeforces user",
                  contestId,
                  index,
                  submissionId: submission.id,
                  timeSubmitted: submission.creationTimeSeconds,
              }
            : undefined;
        fallbackSolutionCache.set(problemId, {
            solution,
            cachedAt: Date.now(),
        });
        return solution;
    } catch (error) {
        codeforcesChannel.appendLine(
            `Failed to find fallback C++ submission for ${problemId}: ${error}`,
        );
        return undefined;
    }
}
