import axios from "axios";

import { codeforcesChannel } from "./codeforcesChannel";

class CodeforcesExecutor {
    async getProblem(contestId: number, index: string): Promise<string> {
        const urls = [
            `https://codewithsathya.github.io/codeforces-problems/content/${contestId}:${encodeURIComponent(index)}.html`,
            `https://codeforces.com/contest/${contestId}/problem/${encodeURIComponent(index)}`,
        ];
        for (const url of urls) {
            try {
                const { data: html } = await axios.get(url, {
                    timeout: 15000,
                    headers: {
                        "User-Agent":
                            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36",
                    },
                });
                if (typeof html === "string" && html.trim() !== "") {
                    return html;
                }
                codeforcesChannel.appendLine(
                    `Problem source returned empty HTML: ${url}`,
                );
            } catch (error) {
                codeforcesChannel.appendLine(
                    `Failed to get problem details from ${url}: ${error}`,
                );
            }
        }
        return "";
    }
}

export const codeforcesExecutor: CodeforcesExecutor = new CodeforcesExecutor();
