import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, afterEach, describe, it, expect } from "vitest";
import Landing from "../src/components/Landing.jsx";

afterEach(cleanup);

describe("Landing", () => {
  it("shows the big headline and sends Sign in / Sign up / Try to onEnter", async () => {
    const onEnter = vi.fn();
    render(<Landing onEnter={onEnter} theme="light" onToggleTheme={() => {}} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/read code\s*you didn’t\s*write/i);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await userEvent.click(screen.getByRole("button", { name: "Sign up" }));
    expect(onEnter.mock.calls).toEqual([["login"], ["signup"]]);
  });

  it("has a pause button for the language strip", async () => {
    render(<Landing onEnter={() => {}} theme="light" onToggleTheme={() => {}} />);
    const btn = screen.getByRole("button", { name: /pause the language strip/i });
    await userEvent.click(btn);
    expect(screen.getByRole("button", { name: /play the language strip/i }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the three steps and a Get started button that opens the app", async () => {
    const onEnter = vi.fn();
    render(<Landing onEnter={onEnter} theme="light" onToggleTheme={() => {}} />);
    expect(screen.getByRole("heading", { level: 3, name: "Paste a repo" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Get started/ }));
    expect(onEnter).toHaveBeenCalledWith("signup");
  });

  it("has the big letters for the end of the page", () => {
    render(<Landing onEnter={() => {}} theme="light" onToggleTheme={() => {}} />);
    expect(screen.getByRole("img", { name: /R E P O N Z A A I/ })).toBeTruthy();
  });

  it("turns the keycaps into a game you can start", async () => {
    render(<Landing onEnter={() => {}} theme="light" onToggleTheme={() => {}} />);
    expect(screen.getByRole("group", { name: /Reponza AI keys/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Start game" }));
    expect(screen.getByText(/Watch carefully/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restart" })).toBeTruthy();
  });
});
