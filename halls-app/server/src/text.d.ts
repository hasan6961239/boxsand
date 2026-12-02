// The dashboard's files are bundled as text (see "rules" in wrangler.jsonc).
declare module '*.html' {
  const text: string;
  export default text;
}
declare module '*.css' {
  const text: string;
  export default text;
}
declare module '*.js.txt' {
  const text: string;
  export default text;
}
