// The virtual module of each route imports this one. It lives in the
// package of the module, so `@open-apiary/h3` resolves from here and the
// app does not have to depend on it.
export { defineApiaryRoute } from "@open-apiary/h3";
