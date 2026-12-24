const COMPANION_URL = "http://127.0.0.1:27121";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "open-problem") {
        fetch(COMPANION_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(message.problem),
            cache: "no-store",
        })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`Local companion returned HTTP ${response.status}`);
                }
                sendResponse({ ok: true });
            })
            .catch((error) => sendResponse({ ok: false, error: error.message }));
        return true;
    }

    if (message.type === "poll-submit") {
        fetch(COMPANION_URL, {
            method: "GET",
            headers: {
                "cph-submit": "true",
                "cph-url": message.url,
            },
            cache: "no-store",
        })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`Local companion returned HTTP ${response.status}`);
                }
                return response.json();
            })
            .then((submission) => sendResponse({ ok: true, submission }))
            .catch((error) => sendResponse({ ok: false, error: error.message }));
        return true;
    }
});
