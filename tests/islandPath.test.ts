import { expect, it } from "vitest";
import { islandPath } from "../project.ts";

it("opens your island page when you search for yourself", () => {
  expect(islandPath("octocat", "octocat")).toBe("/island");
  expect(islandPath(" @OctoCat ", "octocat")).toBe("/island");
});

it("opens the public page for anyone else or when signed out", () => {
  expect(islandPath("@hubot", "octocat")).toBe("/@hubot");
  expect(islandPath("octocat")).toBe("/@octocat");
  expect(islandPath("octocat", "")).toBe("/@octocat");
});
