/**
 * What the API knows of a caller, beside the scopes. The declaration is
 * here once, and `ctx.caller.subject` is a string in every handler and
 * every service of the package. The server builds a caller of this shape
 * from each request.
 */
declare module "open-apiary" {
  interface Caller {
    readonly subject: string;
  }
}

export {};
