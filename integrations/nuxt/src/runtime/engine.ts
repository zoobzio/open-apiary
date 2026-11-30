// The virtual module of the service imports this one. It lives in the
// package of the module, so `open-apiary` resolves from here and the app
// does not have to depend on it.
export { makeApiary } from "open-apiary";
