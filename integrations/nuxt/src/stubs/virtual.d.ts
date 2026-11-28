// Type stubs for the virtual modules that the Nuxt module writes.
declare module "#open-apiary/openapi" {
  const document: Record<string, unknown>;
  export default document;
}

declare module "#open-apiary/options" {
  export const base: string;
}
