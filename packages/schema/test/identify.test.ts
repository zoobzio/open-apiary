import { describe, expect, it } from "vitest";

import { z } from "zod";

import { DEFINITION } from "../src/constant";
import { apiary } from "../src/endpoint";
import { identify, operationId, pascal } from "../src/identify";

describe("identify", () => {
  it("joins the lower-case method and the PascalCase segments", () => {
    expect(identify("GET", "/users")).toBe("getUsers");
  });

  it("turns a parameter segment into By and the name", () => {
    expect(identify("GET", "/users/{id}")).toBe("getUsersById");
  });

  it("keeps the segments in route order", () => {
    expect(identify("POST", "/users/{id}/posts")).toBe("postUsersByIdPosts");
  });

  it("names the root route Root", () => {
    expect(identify("GET", "/")).toBe("getRoot");
  });

  it("turns a kebab-case segment into PascalCase", () => {
    expect(identify("DELETE", "/user-posts/{id}")).toBe("deleteUserPostsById");
  });

  it("turns a parameter name with dashes into PascalCase", () => {
    expect(identify("PATCH", "/teams/{team-id}/members/{member-id}")).toBe(
      "patchTeamsByTeamIdMembersByMemberId",
    );
  });

  it("ignores empty segments", () => {
    expect(identify("PUT", "/users//{id}/")).toBe("putUsersById");
  });
});

describe("operationId", () => {
  const endpoint = apiary.GET("/users", {}, z.array(z.string()));

  it("derives the id when the spec sets none", () => {
    expect(operationId(endpoint[DEFINITION])).toBe("getUsers");
  });

  it("takes the operationId of the spec", () => {
    const named = endpoint.withSpec({ operationId: "listUsers" });
    expect(operationId(named[DEFINITION])).toBe("listUsers");
  });

  it("ignores an empty operationId", () => {
    const named = endpoint.withSpec({ operationId: "" });
    expect(operationId(named[DEFINITION])).toBe("getUsers");
  });
});

describe("pascal", () => {
  it("capitalizes a single word", () => {
    expect(pascal("users")).toBe("Users");
  });

  it("joins the parts of a separated word", () => {
    expect(pascal("user-posts")).toBe("UserPosts");
    expect(pascal("team_id.v2--x")).toBe("TeamIdV2X");
  });

  it("keeps the case after the first letter", () => {
    expect(pascal("userID")).toBe("UserID");
  });

  it("returns an empty string for separators only", () => {
    expect(pascal("---")).toBe("");
  });
});
