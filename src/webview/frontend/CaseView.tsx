import { useState, useRef, useEffect } from "react";
import TextareaAutosize from "react-textarea-autosize";
import React from "react";

import { Case, VSToWebViewMessage } from "../../cph/types";

type HoveredTestCase = {
    source: "input" | "output";
    index: number;
};

const getInputHeaderLine = (input: string, output: string): number => {
    const inputLines = input.split(/\r?\n/);
    const firstContentLine = inputLines.findIndex(
        (line) => line.trim() !== "",
    );
    if (
        firstContentLine < 0 ||
        !/^\d+$/.test(inputLines[firstContentLine].trim())
    ) {
        return -1;
    }

    const declaredTestCount = Number(inputLines[firstContentLine].trim());
    const outputLineCount = output
        .split(/\r?\n/)
        .filter((line) => line.trim()).length;
    return declaredTestCount <= outputLineCount ? firstContentLine : -1;
};

export default function CaseView(props: {
    num: number;
    case: Case;
    rerun: (id: number, input: string, output: string) => void;
    updateCase: (id: number, input: string, output: string) => void;
    remove: (num: number) => void;
    notify: (text: string) => void;
    doFocus?: boolean;
    forceRunning: boolean;
}) {
    const { id, result } = props.case;

    const [input, setInput] = useState<string>(props.case.testcase.input);
    const [output, setOutput] = useState<string>(props.case.testcase.output);
    const [running, setRunning] = useState<boolean>(false);
    const [editing, setEditing] = useState<boolean>(false);
    const [hoveredTestCase, setHoveredTestCase] =
        useState<HoveredTestCase | null>(null);
    const [minimized, setMinimized] = useState<boolean>(
        props.case.result?.pass === true,
    );
    const inputBox = useRef<HTMLTextAreaElement>(null);
    const outputBox = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        if (props.doFocus) {
            inputBox.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [props.doFocus]);

    useEffect(() => {
        props.updateCase(props.case.id, input, output);
    }, [input, output]);

    useEffect(() => {
        if (props.forceRunning) {
            setRunning(true);
        }
    }, [props.forceRunning]);

    const handleInputChange = (
        event: React.ChangeEvent<HTMLTextAreaElement>,
    ) => {
        setInput(event.target.value);
    };

    const handleOutputChange = (
        event: React.ChangeEvent<HTMLTextAreaElement>,
    ) => {
        setOutput(event.target.value);
    };

    const rerun = () => {
        setRunning(true);
        props.rerun(id, input, output);
    };

    const expand = () => {
        setMinimized(false);
    };

    const minimize = () => {
        setMinimized(true);
    };

    const toggle = () => (minimized ? expand() : minimize());

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
        props.notify("Copied to clipboard");
    };

    const trackHoveredLine = (
        event: React.MouseEvent<HTMLTextAreaElement>,
        field: "input" | "output",
    ) => {
        const textarea = event.currentTarget;
        const styles = window.getComputedStyle(textarea);
        const lineHeight = Number.parseFloat(styles.lineHeight) || 21;
        const borderTop = Number.parseFloat(styles.borderTopWidth) || 0;
        const paddingTop = Number.parseFloat(styles.paddingTop) || 0;
        const line = Math.floor(
            (event.clientY -
                textarea.getBoundingClientRect().top -
                borderTop -
                paddingTop +
                textarea.scrollTop) /
                lineHeight,
        );
        const headerLine = getInputHeaderLine(input, output);
        const index =
            field === "input"
                ? line - (headerLine >= 0 ? headerLine + 1 : 0)
                : line;

        setHoveredTestCase(index < 0 ? null : { source: field, index });
    };

    const pairedLineStyle = (
        textarea: HTMLTextAreaElement | null,
        lineIndex: number,
        field: "input" | "output",
    ): React.CSSProperties | undefined => {
        if (
            !textarea ||
            !hoveredTestCase ||
            hoveredTestCase.source === field ||
            hoveredTestCase.index !== lineIndex
        ) {
            return undefined;
        }

        const styles = window.getComputedStyle(textarea);
        const lineHeight = Number.parseFloat(styles.lineHeight) || 21;
        const borderTop = Number.parseFloat(styles.borderTopWidth) || 0;
        const paddingTop = Number.parseFloat(styles.paddingTop) || 0;
        const headerLine =
            field === "input" ? getInputHeaderLine(input, output) : -1;
        const targetLine =
            lineIndex + (field === "input" && headerLine >= 0 ? headerLine + 1 : 0);
        const lineCount = textarea.value.split(/\r?\n/).length;
        if (targetLine >= lineCount) {
            return undefined;
        }

        return {
            top: `${borderTop + paddingTop + targetLine * lineHeight - textarea.scrollTop}px`,
            height: `${lineHeight}px`,
        };
    };

    useEffect(() => {
        if (props.case.result !== null) {
            setRunning(false);
            props.case.result.pass ? setMinimized(true) : setMinimized(false);
        }
    }, [props.case.result]);

    useEffect(() => {
        if (running) {
            setMinimized(true);
        }
    }, [running]);

    useEffect(() => {
        window.addEventListener("message", function (event) {
            const data: VSToWebViewMessage = event.data;
            switch (data.command) {
                case "not-running": {
                    setRunning(false);
                    break;
                }
            }
        });
    }, [props.case]);

    let resultText = "";
    const stderror = result?.stderr;
    // Handle several cases for result text
    if (result?.signal) {
        resultText = result?.signal;
    } else if (result?.stdout) {
        resultText = result.stdout || " ";
    }
    if (!result) {
        resultText = "Run to show output";
    }
    if (running) {
        resultText = "...";
    }
    const passFailText = result ? (result.pass ? "passed" : "failed") : "";
    const caseClassName = "case " + (running ? "running" : passFailText);
    const timeText = result?.timeOut ? "Timed Out" : result?.time + "ms";

    return (
        <div className={caseClassName}>
            <div className="case-metadata">
                <div className="toggle-minimize" onClick={toggle}>
                    <span className="case-number case-title">
                        {minimized && (
                            <span onClick={expand} title="Expand">
                                <span className="icon">
                                    <i className="codicon codicon-chevron-down"></i>
                                </span>
                            </span>
                        )}
                        {!minimized && (
                            <span onClick={minimize} title="Minimize">
                                <span className="icon">
                                    <i className="codicon codicon-chevron-up"></i>
                                </span>
                            </span>
                        )}
                        &nbsp;TC {props.num}
                    </span>
                    {running && <span className="running-text">Running</span>}
                    {result && !running && (
                        <>
                            <span className="result-data">
                                <span
                                    className={
                                        result.pass
                                            ? "result-pass"
                                            : "result-fail"
                                    }
                                >
                                    &nbsp; &nbsp;
                                    {result.pass ? "Passed" : "Failed"}
                                </span>
                            </span>
                            <span className="exec-time">{timeText}</span>
                        </>
                    )}
                </div>
                <div className="time">
                    <button
                        className="btn"
                        title={editing ? "Finish editing testcase" : "Edit testcase input and output"}
                        onClick={() => setEditing(!editing)}
                        type="button"
                    >
                        <span className="icon">
                            <i
                                className={`codicon ${editing ? "codicon-check" : "codicon-edit"}`}
                            ></i>
                        </span>
                        <span className="action-text">
                            {editing ? "Done" : "Edit"}
                        </span>
                    </button>
                    <button
                        className="btn btn-green"
                        title="Run Again"
                        onClick={rerun}
                        disabled={running}
                    >
                        <span className="icon">
                            <i className="codicon codicon-play"></i>
                        </span>{" "}
                    </button>
                    <button
                        className="btn btn-red"
                        title="Delete Testcase"
                        onClick={() => {
                            props.remove(id);
                        }}
                    >
                        <span className="icon">
                            <i className="codicon codicon-trash"></i>
                        </span>{" "}
                    </button>
                </div>
            </div>
            {!minimized && (
                <>
                    <div className="testcase-grid">
                        <section className="testcase-field">
                            <div className="testcase-field-header">
                                <span>Input</span>
                                <button
                                    className="clipboard"
                                    onClick={() => copyToClipboard(input)}
                                    title="Copy input"
                                    type="button"
                                >
                                    Copy
                                </button>
                            </div>
                            <div className="testcase-editor">
                                <div
                                    className="paired-line-highlight"
                                    style={pairedLineStyle(
                                        inputBox.current,
                                        hoveredTestCase?.index ?? -1,
                                        "input",
                                    )}
                                />
                                <TextareaAutosize
                                    className="selectable input-textarea"
                                    readOnly={!editing}
                                    onChange={handleInputChange}
                                    onMouseMove={(event) =>
                                        trackHoveredLine(event, "input")
                                    }
                                    onMouseLeave={() =>
                                        setHoveredTestCase(null)
                                    }
                                    onScroll={() =>
                                        setHoveredTestCase(null)
                                    }
                                    value={input}
                                    ref={inputBox}
                                    autoFocus={props.doFocus}
                                />
                            </div>
                        </section>
                        <section className="testcase-field">
                            <div className="testcase-field-header">
                                <span>Expected Output</span>
                                <button
                                    className="clipboard"
                                    onClick={() => copyToClipboard(output)}
                                    title="Copy expected output"
                                    type="button"
                                >
                                    Copy
                                </button>
                            </div>
                            <div className="testcase-editor">
                                <div
                                    className="paired-line-highlight"
                                    style={pairedLineStyle(
                                        outputBox.current,
                                        hoveredTestCase?.index ?? -1,
                                        "output",
                                    )}
                                />
                                <TextareaAutosize
                                    className="selectable expected-textarea"
                                    readOnly={!editing}
                                    onChange={handleOutputChange}
                                    onMouseMove={(event) =>
                                        trackHoveredLine(event, "output")
                                    }
                                    onMouseLeave={() =>
                                        setHoveredTestCase(null)
                                    }
                                    onScroll={() =>
                                        setHoveredTestCase(null)
                                    }
                                    value={output}
                                    ref={outputBox}
                                />
                            </div>
                        </section>
                    {props.case.result !== null && (
                        <section className="testcase-field received-field">
                            <div className="testcase-field-header">
                                <span>Received Output</span>
                                <div className="testcase-field-actions">
                                    <button
                                        className="clipboard"
                                        onClick={() =>
                                            copyToClipboard(resultText)
                                        }
                                        title="Copy received output"
                                        type="button"
                                    >
                                        Copy
                                    </button>
                                    <button
                                        className="expectedoutput"
                                        onClick={() => {
                                            setOutput(
                                                trunctateStdout(resultText),
                                            );
                                            setEditing(true);
                                            props.notify(
                                                "Set As Expected Output",
                                            );
                                        }}
                                        title="Set as expected output"
                                        type="button"
                                    >
                                        Set
                                    </button>
                                </div>
                            </div>
                                <TextareaAutosize
                                    className="selectable received-textarea"
                                    value={trunctateStdout(resultText)}
                                    readOnly
                                />
                        </section>
                    )}
                    </div>
                    {stderror && stderror.length > 0 && (
                        <>
                            <section className="testcase-field stderr-field">
                                <div className="testcase-field-header">
                                    <span>Standard Error</span>
                                </div>
                                <TextareaAutosize
                                    className="selectable stderror-textarea"
                                    value={trunctateStdout(stderror)}
                                    readOnly
                                />
                            </section>
                        </>
                    )}
                </>
            )}
        </div>
    );
}

/** Limit string length to 100,000. */
const trunctateStdout = (stdout: string): string => {
    if (stdout.length > 100000) {
        stdout = "[Truncated]\n" + stdout.substr(0, 100000);
    }
    return stdout;
};
