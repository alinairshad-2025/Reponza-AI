import { render, cleanup, act } from "@testing-library/react";
import { useEffect } from "react";
import { vi, afterEach, describe, it, expect } from "vitest";

// A stand-in for Monaco that behaves like the real one in the way that matters here:
// replacing the text removes every decoration, then the content-change listeners fire.
function makeFake(lineCount = 40) {
  const listeners = [];
  const shown = [];
  let lines = lineCount;
  const editor = {
    getModel: () => ({ getLineCount: () => lines }),
    createDecorationsCollection: (list) => {
      shown.push(...list);
      return { clear: () => list.forEach((d) => { const i = shown.indexOf(d); if (i >= 0) shown.splice(i, 1); }) };
    },
    revealLineInCenter: vi.fn(),
    onDidChangeModel: (fn) => listeners.push(fn),
    onDidChangeModelContent: (fn) => listeners.push(fn),
  };
  const replaceText = (n) => { shown.length = 0; lines = n; listeners.forEach((f) => f()); };
  return { editor, shown, replaceText };
}
const monaco = { Range: class { constructor(a, b, c, d) { this.start = a; this.end = c; } } };

vi.mock("@monaco-editor/react", () => ({
  default: (p) => {
    useEffect(() => { p.onMount(globalThis.__fake.editor, monaco); }, []); // eslint-disable-line
    return <pre data-testid="editor" />;
  },
}));

import CodeViewer from "../src/components/CodeViewer.jsx";

const file = { path: "app/books.py", content: "x", language: "Python" };
const mark = { path: "app/books.py", start: 20, end: 22, tone: "high" };
afterEach(cleanup);

describe("CodeViewer highlight", () => {
  it("marks the referenced lines with the confidence tone", () => {
    globalThis.__fake = makeFake();
    render(<CodeViewer file={file} loading={false} error="" highlight={mark} />);
    const d = globalThis.__fake.shown;
    expect(d).toHaveLength(1);
    expect(d[0].range.start).toBe(20);
    expect(d[0].range.end).toBe(22);
    expect(d[0].options.className).toBe("mark-high");
    expect(d[0].options.linesDecorationsClassName).toBe("gutter-high");
  });

  it("re-applies the highlight when Monaco replaces the file text afterwards (the reported bug)", () => {
    globalThis.__fake = makeFake(1);                     // editor starts with an empty model
    render(<CodeViewer file={file} loading={false} error="" highlight={mark} />);
    act(() => globalThis.__fake.replaceText(40));        // file content arrives -> decorations wiped
    const d = globalThis.__fake.shown;
    expect(d).toHaveLength(1);
    expect(d[0].range.start).toBe(20);
    expect(d[0].range.end).toBe(22);
  });

  it("keeps the range inside the file", () => {
    globalThis.__fake = makeFake(10);
    render(<CodeViewer file={file} loading={false} error="" highlight={{ ...mark, start: 1, end: 40 }} />);
    expect(globalThis.__fake.shown[0].range.end).toBe(10);
  });

  it("does not highlight when the reference belongs to another file", () => {
    globalThis.__fake = makeFake();
    render(<CodeViewer file={file} loading={false} error="" highlight={{ ...mark, path: "app/auth.py" }} />);
    expect(globalThis.__fake.shown).toHaveLength(0);
  });

  it("removes the old highlight when a new one is chosen", () => {
    globalThis.__fake = makeFake();
    const { rerender } = render(<CodeViewer file={file} loading={false} error="" highlight={mark} />);
    rerender(<CodeViewer file={file} loading={false} error="" highlight={{ ...mark, start: 5, end: 6, tone: "medium" }} />);
    const d = globalThis.__fake.shown;
    expect(d).toHaveLength(1);
    expect(d[0].range.start).toBe(5);
    expect(d[0].options.className).toBe("mark-medium");
  });
});
