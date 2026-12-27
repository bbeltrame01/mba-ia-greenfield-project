// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, it, expect } from "vitest";

import { useHydrated } from "../use-hydrated";

function Probe() {
  return <p>{useHydrated() ? "hydrated" : "server"}</p>;
}

describe("useHydrated", () => {
  it("is false in the server HTML and true once hydrated", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<Probe />);
    document.body.replaceChildren(container);
    expect(screen.getByText("server")).toBeInTheDocument();

    render(<Probe />, { container, hydrate: true });

    expect(screen.getByText("hydrated")).toBeInTheDocument();
  });

  it("is true from the first render when there is no server HTML", () => {
    render(<Probe />);

    expect(screen.getByText("hydrated")).toBeInTheDocument();
  });
});
