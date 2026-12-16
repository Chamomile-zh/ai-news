declare module 'xml2js' {
  export function parseStringPromise(
    xml: string | Buffer,
    options?: Record<string, unknown>
  ): Promise<any>;
}
