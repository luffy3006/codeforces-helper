(() => {
    const COMPANION_BUTTON_ID = "codeforces-helper-open-button";
    const COMPANION_STATUS_ID = "codeforces-helper-status";
    const POLL_INTERVAL_MS = 1800;

    const normalizeProblemUrl = (url) => {
        const parsed = new URL(url);
        return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
    };

    const problemRoute = (url) => {
        const parsed = new URL(url);
        const match = parsed.pathname.match(
            /^\/(contest|gym)\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$|^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)\/?$/,
        );
        if (!match) {
            return null;
        }

        if (match[1]) {
            return {
                type: match[1],
                contestId: match[2],
                index: match[3],
            };
        }
        return { type: "problemset", contestId: match[4], index: match[5] };
    };

    const sampleText = (element) =>
        (element?.textContent ?? "").replace(/\r\n/g, "\n").replace(/\n+$/, "");

    const parseLimit = (text, unit) => {
        const match = text.match(/([\d.]+)\s*(seconds?|milliseconds?|megabytes?|mb)/i);
        if (!match) {
            return unit === "time" ? 2000 : 256;
        }
        const amount = Number(match[1]);
        const suffix = match[2].toLowerCase();
        if (unit === "time") {
            return suffix.startsWith("millisecond")
                ? amount
                : amount * 1000;
        }
        return amount;
    };

    const readProblem = () => {
        const route = problemRoute(location.href);
        const statement = document.querySelector(".problem-statement");
        if (!route || !statement) {
            return null;
        }

        const title = statement.querySelector(".header .title, .title");
        const sampleInputs = Array.from(
            statement.querySelectorAll(".sample-test .input pre"),
        );
        const sampleOutputs = Array.from(
            statement.querySelectorAll(".sample-test .output pre"),
        );
        const timeLimit = sampleText(statement.querySelector(".time-limit"));
        const memoryLimit = sampleText(statement.querySelector(".memory-limit"));
        const contestName =
            sampleText(document.querySelector(".contest-name")) ||
            document.title.trim();

        return {
            name: sampleText(title) || `${route.index}. ${document.title.trim()}`,
            url: normalizeProblemUrl(location.href),
            group: contestName,
            interactive: false,
            memoryLimit: parseLimit(memoryLimit, "memory"),
            timeLimit: parseLimit(timeLimit, "time"),
            tests: sampleInputs.map((input, index) => ({
                input: sampleText(input),
                output: sampleText(sampleOutputs[index]),
            })),
        };
    };

    const showStatus = (text, isError = false) => {
        let status = document.getElementById(COMPANION_STATUS_ID);
        if (!status) {
            status = document.createElement("div");
            status.id = COMPANION_STATUS_ID;
            Object.assign(status.style, {
                position: "fixed",
                right: "20px",
                bottom: "20px",
                zIndex: "2147483647",
                maxWidth: "360px",
                padding: "12px 16px",
                borderRadius: "8px",
                color: "#fff",
                font: "14px/1.4 sans-serif",
                boxShadow: "0 4px 18px #0006",
            });
            document.body.append(status);
        }
        status.style.background = isError ? "#b42318" : "#16794b";
        status.textContent = text;
        clearTimeout(status.dismissTimer);
        status.dismissTimer = setTimeout(() => status.remove(), 5000);
    };

    const addOpenButton = () => {
        if (document.getElementById(COMPANION_BUTTON_ID) || !readProblem()) {
            return;
        }

        const title = document.querySelector(".problem-statement .header .title");
        if (!title) {
            return;
        }

        const button = document.createElement("button");
        button.id = COMPANION_BUTTON_ID;
        button.type = "button";
        button.title = "Open this problem in CF Problem Practice";
        button.textContent = "+";
        Object.assign(button.style, {
            float: "right",
            width: "38px",
            height: "38px",
            margin: "0 0 8px 12px",
            border: "0",
            borderRadius: "10px",
            background: "#00b887",
            color: "#fff",
            font: "bold 28px/1 sans-serif",
            cursor: "pointer",
        });
        button.addEventListener("click", () => {
            const problem = readProblem();
            if (!problem) {
                showStatus("Could not read the Codeforces problem statement.", true);
                return;
            }
            button.disabled = true;
            button.textContent = "…";
            chrome.runtime.sendMessage(
                { type: "open-problem", problem },
                (result) => {
                    button.disabled = false;
                    button.textContent = "+";
                    if (chrome.runtime.lastError || !result?.ok) {
                        showStatus(
                            result?.error ||
                                "Could not connect to CF Problem Practice. Is Code OSS running?",
                            true,
                        );
                        return;
                    }
                    showStatus("Problem sent to CF Problem Practice.");
                },
            );
        });
        title.prepend(button);
    };

    const submissionRoute = (url) => {
        const route = problemRoute(url);
        if (!route) {
            return null;
        }
        if (route.type === "contest" || route.type === "gym") {
            return `/${route.type}/${route.contestId}/submit?problemIndex=${encodeURIComponent(route.index)}`;
        }
        return `/problemset/submit?contestId=${encodeURIComponent(route.contestId)}&problemIndex=${encodeURIComponent(route.index)}`;
    };

    const pollForSubmission = () => {
        if (!problemRoute(location.href) || location.pathname.endsWith("/submit")) {
            return;
        }
        chrome.runtime.sendMessage(
            {
                type: "poll-submit",
                url: normalizeProblemUrl(location.href),
            },
            (result) => {
                if (chrome.runtime.lastError || !result?.ok) {
                    return;
                }
                const submission = result.submission;
                if (!submission || submission.empty) {
                    return;
                }

                const submitPath = submissionRoute(submission.url);
                if (!submitPath) {
                    showStatus("The queued submission has an unsupported problem URL.", true);
                    return;
                }
                chrome.storage.local.set(
                    {
                        codeforcesHelperPendingSubmission: {
                            ...submission,
                            submitPath,
                            origin: location.origin,
                        },
                    },
                    () => location.assign(`${location.origin}${submitPath}`),
                );
            },
        );
    };

    const fillSubmissionForm = () => {
        if (!location.pathname.endsWith("/submit")) {
            return;
        }
        chrome.storage.local.get("codeforcesHelperPendingSubmission", (storage) => {
            const pending = storage.codeforcesHelperPendingSubmission;
            if (
                !pending ||
                pending.origin !== location.origin ||
                pending.submitPath !== `${location.pathname}${location.search}`
            ) {
                return;
            }

            const sourceField =
                document.querySelector('textarea[name="source"]') ||
                document.querySelector("#sourceCodeTextarea");
            const languageField = document.querySelector(
                'select[name="programTypeId"]',
            );
            const submitButton =
                document.querySelector('input[type="submit"][name="提交"]') ||
                document.querySelector('input[type="submit"]') ||
                document.querySelector('button[type="submit"]');

            if (!sourceField || !languageField || !submitButton) {
                showStatus("Could not find the Codeforces submission form.", true);
                return;
            }

            const languageId = String(pending.languageId);
            const supportedLanguage = Array.from(languageField.options).some(
                (option) => option.value === languageId,
            );
            sourceField.value = pending.sourceCode;
            sourceField.dispatchEvent(new Event("input", { bubbles: true }));
            sourceField.dispatchEvent(new Event("change", { bubbles: true }));
            if (supportedLanguage) {
                languageField.value = languageId;
                languageField.dispatchEvent(
                    new Event("change", { bubbles: true }),
                );
            } else {
                showStatus(
                    "Source loaded. Select a language manually; its Codeforces language ID is not in this form.",
                    true,
                );
                return;
            }
            showStatus(`Submitting ${pending.problemName || "solution"}…`);

            setTimeout(() => {
                chrome.storage.local.remove("codeforcesHelperPendingSubmission", () => {
                    submitButton.click();
                });
            }, 500);
        });
    };

    addOpenButton();
    fillSubmissionForm();
    if (problemRoute(location.href) && !location.pathname.endsWith("/submit")) {
        setInterval(pollForSubmission, POLL_INTERVAL_MS);
    }
})();
