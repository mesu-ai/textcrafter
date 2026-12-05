import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import Dropdown, { VIEWPORT_MARGIN } from "../../components/Dropdown";

const PANEL_WIDTH = 300;

const renderAt = (triggerLeft: number) => {
  const utils = render(
    <Dropdown title="Menu" label="Menu">
      {() => <div>content</div>}
    </Dropdown>
  );
  const root = utils.container.querySelector(".tc-dropdown") as HTMLElement;
  root.getBoundingClientRect = () => ({ left: triggerLeft, top: 0, width: 30, height: 27 } as DOMRect);
  fireEvent.click(screen.getByRole("button", { name: "Menu" }));
  return utils.container.querySelector(".tc-dropdown-panel") as HTMLElement;
};

describe("Dropdown positioning (small screens)", () => {
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() {
        return (this as HTMLElement).classList.contains("tc-dropdown-panel") ? PANEL_WIDTH : 0;
      },
    });
  });

  afterAll(() => {
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetWidth;
  });

  it("keeps its natural position when it fits", () => {
    expect(renderAt(100).style.left).toBe("0px");
  });

  it("shifts left when it would overflow the right edge", () => {
    const panel = renderAt(window.innerWidth - 50);
    const expected = window.innerWidth - VIEWPORT_MARGIN - (window.innerWidth - 50) - PANEL_WIDTH;
    expect(panel.style.left).toBe(`${expected}px`);
  });

  it("never goes past the left edge", () => {
    expect(renderAt(2).style.left).toBe(`${VIEWPORT_MARGIN - 2}px`);
  });

  it("calls onOpen before opening and onClose after closing", () => {
    const events: string[] = [];
    render(
      <Dropdown title="Other" label="Other" onOpen={() => events.push("open")} onClose={() => events.push("close")}>
        {(close) => <button onClick={close}>done</button>}
      </Dropdown>
    );
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    fireEvent.click(screen.getByRole("button", { name: "done" }));
    expect(events).toEqual(["open", "close"]);
  });
});

describe("Dropdown accessibility", () => {
  const renderWithInput = () =>
    render(
      <>
        <input aria-label="outside" />
        <Dropdown title="Link" label="Link">
          {() => <input aria-label="url" data-autofocus />}
        </Dropdown>
      </>
    );

  it("is a disclosure button: aria-expanded, no menu popup", () => {
    renderWithInput();
    const trigger = screen.getByRole("button", { name: "Link" });
    expect(trigger).not.toHaveAttribute("aria-haspopup");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("group", { name: "Link" })).toBeInTheDocument();
  });

  it("Escape from inside the panel closes it and returns focus to the trigger", () => {
    renderWithInput();
    const trigger = screen.getByRole("button", { name: "Link" });
    fireEvent.click(trigger);
    const input = screen.getByRole("textbox", { name: "url" });
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "url" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("Escape does not move focus that is outside the dropdown", () => {
    renderWithInput();
    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    const outside = screen.getByRole("textbox", { name: "outside" });
    outside.focus();
    fireEvent.keyDown(outside, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "url" })).not.toBeInTheDocument();
    expect(outside).toHaveFocus();
  });
});
