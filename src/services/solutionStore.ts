import * as fs from "fs/promises";
import path from "path";

import * as vscode from "vscode";

const SOLUTIONS_FOLDER = path.join("resources", "cp31-solutions");
const RATING_FOLDER = /^\d{3,4}$/;

export interface SolutionIndexEntry {
    normalizedTitle: string;
    relativePath: string;
    rating: number;
}

export interface LocalSolution {
    code: string;
    source: string;
}

export class SolutionStore {
    private solutionsPath?: string;
    private entries: SolutionIndexEntry[] = [];
    private entriesByTitle = new Map<string, SolutionIndexEntry[]>();
    private codeCache = new Map<string, string>();
    private initialized = false;
    private initializationTask?: Promise<void>;

    public initialize(
        context: vscode.ExtensionContext,
        progress?: vscode.Progress<{ message?: string; increment?: number }>,
    ): Promise<void> {
        this.solutionsPath = path.join(context.extensionPath, SOLUTIONS_FOLDER);
        if (this.initialized) {
            return Promise.resolve();
        }
        if (!this.initializationTask) {
            this.initializationTask = this.loadBundledSolutions(progress).finally(() => {
                this.initializationTask = undefined;
            });
        }
        return this.initializationTask;
    }

    public async getRawCppSolution(
        contestId: number,
        index: string,
        problemName: string,
    ): Promise<LocalSolution | null> {
        if (this.initializationTask) {
            await this.initializationTask;
        }
        if (!this.initialized || !this.solutionsPath) {
            throw new Error("The CP-31 local solution store is not initialized.");
        }

        const entry = findMatchingEntry(
            this.entries,
            this.entriesByTitle,
            contestId,
            index,
            problemName,
        );
        if (!entry) {
            return null;
        }

        const cached = this.codeCache.get(entry.relativePath);
        if (cached !== undefined) {
            return {
                code: cached,
                source: `CP-31 / ${entry.relativePath}`,
            };
        }

        const filePath = path.resolve(this.solutionsPath, entry.relativePath);
        if (!filePath.startsWith(`${path.resolve(this.solutionsPath)}${path.sep}`)) {
            throw new Error("Invalid path found in the CP-31 solution index.");
        }
        const code = (await fs.readFile(filePath, "utf8")).replace(/^\uFEFF/, "");
        this.codeCache.set(entry.relativePath, code);
        return {
            code,
            source: `CP-31 / ${entry.relativePath}`,
        };
    }

    public isReady(): boolean {
        return this.initialized;
    }

    public getSolutionCount(): number {
        return this.entries.length;
    }

    private async loadBundledSolutions(
        progress?: vscode.Progress<{ message?: string; increment?: number }>,
    ): Promise<void> {
        if (!this.solutionsPath) {
            throw new Error("Bundled CP-31 solution path has not been configured.");
        }
        progress?.report({ message: "Loading bundled CP-31 solutions…" });
        const stat = await fs.stat(this.solutionsPath);
        if (!stat.isDirectory()) {
            throw new Error("Bundled CP-31 solution path is not a directory.");
        }
        const files = await buildIndex(this.solutionsPath);
        if (files.length === 0) {
            throw new Error("No bundled CP-31 C++ solutions were found.");
        }
        this.setIndex(files);
        this.initialized = true;
    }

    private setIndex(files: SolutionIndexEntry[]): void {
        this.entries = files;
        this.entriesByTitle = new Map();
        for (const entry of files) {
            const entries = this.entriesByTitle.get(entry.normalizedTitle) ?? [];
            entries.push(entry);
            this.entriesByTitle.set(entry.normalizedTitle, entries);
        }
    }
}

const buildIndex = async (root: string): Promise<SolutionIndexEntry[]> => {
    const entries: SolutionIndexEntry[] = [];
    const folders = await fs.readdir(root, { withFileTypes: true });
    for (const folder of folders) {
        if (!folder.isDirectory() || !RATING_FOLDER.test(folder.name)) {
            continue;
        }
        const rating = Number(folder.name);
        await walkRatingFolder(
            path.join(root, folder.name),
            root,
            rating,
            entries,
        );
    }
    return entries.sort((left, right) =>
        left.relativePath.localeCompare(right.relativePath),
    );
};

const walkRatingFolder = async (
    directory: string,
    root: string,
    rating: number,
    entries: SolutionIndexEntry[],
): Promise<void> => {
    const children = await fs.readdir(directory, { withFileTypes: true });
    for (const child of children) {
        const childPath = path.join(directory, child.name);
        if (child.isDirectory()) {
            await walkRatingFolder(childPath, root, rating, entries);
            continue;
        }
        if (!child.isFile() || !child.name.toLowerCase().endsWith(".cpp")) {
            continue;
        }
        const normalizedTitle = normalizeTitle(
            child.name.replace(/\.cpp$/i, ""),
        );
        if (!normalizedTitle) {
            continue;
        }
        entries.push({
            normalizedTitle,
            relativePath: path.relative(root, childPath).split(path.sep).join("/"),
            rating,
        });
    }
};

const normalizeTitle = (value: string): string =>
    value
        .normalize("NFKD")
        .toLowerCase()
        .replace(/^\d+[-_.\s]+/, "")
        .replace(/[\s_-]+/g, "-")
        .replace(/[^a-z0-9-]/g, "")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");

const findMatchingEntry = (
    entries: SolutionIndexEntry[],
    entriesByTitle: Map<string, SolutionIndexEntry[]>,
    contestId: number,
    index: string,
    problemName: string,
): SolutionIndexEntry | undefined => {
    const normalizedName = normalizeTitle(problemName);
    const normalizedId = normalizeTitle(`${contestId}${index}`);
    const exactName = entriesByTitle.get(normalizedName);
    if (exactName?.length) {
        return exactName[0];
    }
    const exactId = entriesByTitle.get(normalizedId);
    if (exactId?.length) {
        return exactId[0];
    }

    const candidates = entries
        .map((entry) => ({
            entry,
            score:
                entry.normalizedTitle === normalizedId
                    ? 1
                    : similarity(normalizedName, entry.normalizedTitle),
        }))
        .filter(
            ({ entry, score }) =>
                score >= 0.82 ||
                (normalizedName.length >= 5 &&
                    (entry.normalizedTitle.includes(normalizedName) ||
                        normalizedName.includes(entry.normalizedTitle))),
        )
        .sort((left, right) => right.score - left.score);
    if (
        candidates.length > 1 &&
        candidates[0].score - candidates[1].score < 0.04
    ) {
        return undefined;
    }
    return candidates[0]?.entry;
};

const similarity = (left: string, right: string): number => {
    const previous = Array.from(
        { length: right.length + 1 },
        (_value, index) => index,
    );
    for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
        let diagonal = previous[0];
        previous[0] = leftIndex;
        for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
            const above = previous[rightIndex];
            previous[rightIndex] = Math.min(
                previous[rightIndex] + 1,
                previous[rightIndex - 1] + 1,
                diagonal +
                    (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
            );
            diagonal = above;
        }
    }
    return (
        1 -
        previous[right.length] / Math.max(left.length, right.length, 1)
    );
};

export const solutionStore = new SolutionStore();
