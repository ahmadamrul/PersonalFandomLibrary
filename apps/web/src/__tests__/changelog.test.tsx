import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { CHANGELOG } from "../lib/changelog";
import { APP_VERSION } from "../lib/version";
import Changelog, { formatChangelogDate } from "../pages/Changelog";

describe("APP_VERSION", () => {
  it("berbentuk semver dan sama dengan entri changelog terbaru", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(CHANGELOG.length).toBeGreaterThan(0);
    const latest = CHANGELOG.at(0);
    expect(latest).toBeDefined();
    expect(APP_VERSION).toBe(latest?.version);
  });
});

describe("CHANGELOG", () => {
  it("terbaru dulu, versi unik, tiap entri punya isi", () => {
    const dates = CHANGELOG.map((entry) => entry.date);
    const sorted = [...dates].sort().reverse();
    expect(dates).toEqual(sorted);

    const versions = CHANGELOG.map((entry) => entry.version);
    expect(new Set(versions).size).toBe(versions.length);

    for (const entry of CHANGELOG) {
      expect(entry.changes.length).toBeGreaterThan(0);
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("format tanggal Indonesia", () => {
    expect(formatChangelogDate("2026-12-09")).toBe("9 Des 2026");
    expect(formatChangelogDate("2026-12-08")).toBe("8 Des 2026");
  });
});

describe("halaman Changelog", () => {
  it("menampilkan versi saat ini + entri terbaru", () => {
    render(
      <MemoryRouter>
        <Changelog />
      </MemoryRouter>,
    );
    expect(screen.getByText("Log Update")).toBeInTheDocument();
    expect(screen.getByText(`v${APP_VERSION}`)).toBeInTheDocument();
    expect(screen.getByText("Versi saat ini")).toBeInTheDocument();
    expect(
      screen.getByText(/Rilis berversi pertama/),
    ).toBeInTheDocument();
  });
});
