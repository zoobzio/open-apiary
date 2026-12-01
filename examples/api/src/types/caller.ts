/**
 * What the API knows of a caller, beside the scopes. The declaration is
 * here once, and `ctx.caller.subject` is a string in every handler and
 * every provider of the package. The server builds a caller of this shape
 * from each request.
 */
declare module "open-apiary" {
  interface Caller {
    readonly subject: string;
  }

  /**
   * The scopes of the API. `withScopes` takes these and no other, so a
   * scope with a typo fails to compile. The `scopes` of `apiary.config.ts`
   * lists the same names for the build, which checks the endpoints of the
   * presets too.
   */
  interface Vocabulary {
    scope: "users:read" | "users:write" | "audit:read";
  }
}

export {};
